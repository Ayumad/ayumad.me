// Local integration check for /status.
// Serves server/dashboard/status.html with the live Hermes payload as /status/data,
// once as the signed-in snapshot and once through the real public projection
// (server/dashboard/public.ts, bundled on the fly), then renders both in Chromium.
// Usage: node scripts/build-dashboard.mjs && node dashboard/verify.mjs
// Screenshots go to $TMPDIR/status-verify/ so they never land in the repo.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { build } from "esbuild";
import { chromium } from "playwright";

const ROOT = process.cwd();
const PAGE = fs.readFileSync(path.join(ROOT, "server/dashboard/status.html"), "utf8");
const LIVE_PATH = path.join(os.homedir(), ".hermes/state/dashboard_live.json");
const FULL = fs.readFileSync(LIVE_PATH, "utf8");
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), "status-verify-"));
const PORT = 4174;

// Bundle public.ts with its snapshot reader swapped for the local payload.
async function publicProjection() {
  const result = await build({
    entryPoints: [path.join(ROOT, "server/dashboard/public.ts")],
    bundle: true,
    platform: "node",
    format: "esm",
    write: false,
    plugins: [{
      name: "local-snapshot",
      setup(b) {
        b.onResolve({ filter: /\/snapshot(\.js)?$/ }, () => ({ path: "snapshot", namespace: "local" }));
        b.onLoad({ filter: /.*/, namespace: "local" }, () => ({
          contents: `export const readSnapshot = async () => ${JSON.stringify(FULL)};`,
          loader: "js",
        }));
      },
    }],
  });
  const file = path.join(OUT, "public.mjs");
  fs.writeFileSync(file, result.outputFiles[0].text);
  const { readPublicSnapshot } = await import(file);
  return readPublicSnapshot({});
}

const PUBLIC = await publicProjection();
let payload = FULL;

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  if (url.pathname === "/status") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    return res.end(PAGE);
  }
  if (url.pathname === "/status/data") {
    if (payload === null) {
      res.writeHead(503, { "content-type": "application/json" });
      return res.end('{"error":"Snapshot unavailable."}');
    }
    res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
    return res.end(payload);
  }
  res.writeHead(404, { "content-type": "text/plain" });
  res.end("not found");
});

const results = [];
const check = (name, ok, extra = "") => {
  results.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? `  ·  ${extra}` : ""}`);
};

await new Promise((resolve) => server.listen(PORT, "127.0.0.1", resolve));
const browser = await chromium.launch();

async function render(name, viewport) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${PORT}/status`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => document.querySelector(".vword")?.textContent !== "—");
  const fits = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
  check(`${name}: zero JS errors`, errors.length === 0, errors.join(" | "));
  check(`${name}: no horizontal scroll`, fits);
  await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true });
  return { context, page };
}

// Signed-in snapshot
{
  payload = FULL;
  const { context, page } = await render("full-1920", { width: 1920, height: 1080 });
  const word = (await page.textContent(".vword")).trim();
  check("full: verdict word", ["NOMINAL", "DEGRADED", "FAULT"].includes(word), word);
  check("full: pill says signed in", /signed in/i.test(await page.textContent(".pill")));
  for (const id of ["mac", "p520", "guests", "pools", "protect", "disks", "svc", "net", "media"]) {
    check(`full: panel ${id}`, (await page.locator(`#p-${id}`).count()) === 1);
  }
  check("full: per-service rows render", (await page.locator(".sname").count()) > 0);
  await context.close();
}
await (await render("full-390", { width: 390, height: 844 })).context.close();

// Public projection: same page, no private names
{
  payload = PUBLIC;
  const { context, page } = await render("public-1920", { width: 1920, height: 1080 });
  check("public: pill says public", /public/i.test(await page.textContent(".pill")));
  check("public: sign-in link", (await page.locator('a[href^="/dashboard/login"]').count()) === 1);
  const text = await page.innerText("#app");
  const full = JSON.parse(FULL);
  const secrets = [
    ...(full.homelab?.services ?? []).map((s) => s.name),
    ...(full.homelab?.guests ?? []).map((g) => g.name),
    ...(full.homelab?.host?.failed_list ?? []),
    ...(full.fleet ?? []).map((p) => p.name),
  ].filter((s) => typeof s === "string" && s.length > 3);
  // Pool names are public, and "docker-vm" is fixed page copy, not payload data.
  const allowed = new Set(["docker-vm", ...(full.homelab?.pools ?? []).map((p) => p.name)]);
  secrets.splice(0, secrets.length, ...secrets.filter((s) => !allowed.has(s)));
  const leaked = secrets.filter((s) => text.includes(s));
  check("public: no service, guest, unit or peer names", leaked.length === 0, leaked.join(", "));
  await context.close();
}

// Snapshot unavailable: error state, never a blank page
{
  payload = null;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${PORT}/status`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => document.querySelector(".vword")?.textContent === "NO DATA");
  check("error: verdict says NO DATA", true);
  check("error: reason shown", /HTTP 503/.test(await page.textContent(".vsentence")));
  await context.close();
}

await browser.close();
server.close();
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} checks passed · screenshots in ${OUT}`);
process.exit(failed ? 1 : 0);
