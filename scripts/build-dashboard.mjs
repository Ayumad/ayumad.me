// Inline the dashboard sources into self-contained deployable HTML files.
// Usage: node scripts/build-dashboard.mjs
//
//   dashboard/life/index.html  -> server/dashboard/overview.html  (life view)
//   dashboard/src/index.html   -> server/dashboard/status.html    (ops view)
//
// Markers <!--INLINE:name--> resolve relative to the entry's directory.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");

const builds = [
  {
    name: "life",
    srcDir: path.join(root, "dashboard", "life"),
    out: path.join(root, "server", "dashboard", "overview.html"),
  },
  {
    name: "status",
    srcDir: path.join(root, "dashboard", "src"),
    out: path.join(root, "server", "dashboard", "status.html"),
  },
];

// Reuse the main site's Plex files in the offline wall page as well as on the web.
// Binary FontFace sources keep the page self-contained without font URL requests.
function siteFonts() {
  const sans = "@fontsource-variable/ibm-plex-sans";
  const mono = "@fontsource/ibm-plex-mono";
  const read = (pkg, file) => fs.readFileSync(path.join(root, "node_modules", pkg, file));
  const licenses = [sans, mono].map(pkg => read(pkg, "LICENSE").toString().trim()).join("\n");
  const faces = [
    [sans, "IBM Plex Sans", "wght", "100 700"],
    ...["400", "600", "700"].map(weight => [mono, "IBM Plex Mono", weight, weight]),
  ].map(([pkg, family, variant, weight]) => {
    const file = `files/${path.basename(pkg)}-latin-${variant}-normal.woff2`;
    return [family, weight, read(pkg, file).toString("base64")];
  });
  return `/* ${licenses} */
if (window.FontFace && document.fonts) {
  for (const [family, weight, data] of ${JSON.stringify(faces)}) {
    const bytes = Uint8Array.from(atob(data), char => char.charCodeAt(0));
    document.fonts.add(new FontFace(family, bytes, { weight }));
  }
}`;
}

let failed = false;

for (const build of builds) {
  const entry = path.join(build.srcDir, "index.html");
  if (!fs.existsSync(entry)) {
    console.error(`missing entry: ${entry}`);
    failed = true;
    continue;
  }

  const missing = [];
  let html = fs.readFileSync(entry, "utf8");
  html = html.replace(/<!--INLINE:([^>]+?)-->/g, (_, name) => {
    const marker = name.trim();
    if (marker === "site-fonts") return siteFonts();
    const file = path.join(build.srcDir, marker);
    if (!fs.existsSync(file)) {
      missing.push(marker);
      return `/* missing: ${marker} */`;
    }
    return fs.readFileSync(file, "utf8");
  });

  // A literal </script inside inlined content would break the page.
  if (/<\/script/i.test(html.replace(/<\/script>\s*<\/body>/i, ""))) {
    console.error(`${build.name}: inlined content contains a literal </script sequence`);
    failed = true;
    continue;
  }

  fs.mkdirSync(path.dirname(build.out), { recursive: true });
  fs.writeFileSync(build.out, html);

  const raw = Buffer.byteLength(html);
  const gz = zlib.gzipSync(Buffer.from(html)).length;
  console.log(`built ${path.relative(root, build.out)} (${build.name})`);
  console.log(`  raw ${(raw / 1024).toFixed(1)} KB · gzip ${(gz / 1024).toFixed(1)} KB`);
  if (missing.length) console.warn(`  skipped: ${missing.join(", ")}`);
  if (gz > 150 * 1024) {
    console.error("  over the 150 KB gzip budget");
    failed = true;
  }
}

if (failed) process.exitCode = 1;
