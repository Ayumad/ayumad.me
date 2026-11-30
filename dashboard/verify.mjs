// Local integration check for /status.
// Renders the live snapshot, its real public projection, and the sanitized fixture in Chromium.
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
const FIXTURE = fs.readFileSync(path.join(ROOT, "dashboard/fixtures/state.v2.json"), "utf8");
const LIVE_PATH = path.join(os.homedir(), ".hermes/state/dashboard_live.json");
const FULL = fs.existsSync(LIVE_PATH) ? fs.readFileSync(LIVE_PATH, "utf8") : FIXTURE;
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), "status-verify-"));
const PORT = 4174;

// Bundle public.ts with its snapshot reader swapped for the local payload.
async function loadProjection() {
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
          contents: "export const readSnapshot = async (env) => env.snapshot;",
          loader: "js",
        }));
      },
    }],
  });
  const file = path.join(OUT, "public.mjs");
  fs.writeFileSync(file, result.outputFiles[0].text);
  const { readPublicSnapshot } = await import(file);
  return (snapshot) => readPublicSnapshot({ snapshot });
}

const publicProjection = await loadProjection();
const PUBLIC = await publicProjection(FULL);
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

async function render(name, viewport, query = "") {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${PORT}/status${query}`, { waitUntil: "networkidle" });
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
  for (const id of ["mac", "p520", "guests", "containers", "pools", "protect", "disks", "svc", "net", "media"]) {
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
    ...(full.homelab?.containers?.stats ?? []).map((c) => c.name),
    ...(full.homelab?.prom?.down_targets ?? []),
    ...(full.fleet ?? []).map((p) => p.name),
  ].filter((s) => typeof s === "string" && s.length > 3);
  // Pool names are public, and "docker-vm" is fixed page copy, not payload data.
  const projected = JSON.parse(PUBLIC);
  const allowed = new Set(["docker-vm", ...(full.homelab?.pools ?? []).map((p) => p.name),
    ...(projected.homelab.containers?.stats ?? []).map((c) => c.name)]);
  if (projected.homelab.prom) allowed.add("Prometheus");
  const leaked = secrets.filter((s) => !allowed.has(s) && text.includes(s));
  check("public: no private service, guest, container, target or peer identifiers", leaked.length === 0, leaked.join(", "));
  await context.close();
}

const phone = { width: 390, height: 844 };
const panel = (page, id) => page.locator(`section[aria-labelledby="p-${id}"]`);
const finding = (page, title) => page.locator(".find[data-state=warn]").filter({ has: page.getByText(title, { exact: true }) });
const kvValue = (page, id, label) => panel(page, id).locator(".kv").filter({ has: page.getByText(label, { exact: true }) }).locator(".v");

{
  const { context, page } = await render("fixture-390", phone, "?fixture=1");
  check("fixture: pill says fixture", (await page.textContent(".pill")) === "fixture");
  const units = finding(page, "2 failed systemd units");
  check("fixture: failed systemd units name foo.service and bar.service", (await units.locator(".fdetail").allTextContents()).join() === "foo.service, bar.service");

  const top = panel(page, "containers");
  const rows = top.locator(".kv");
  check("fixture: Top containers panel", (await top.locator("h2").textContent()) === "Top containers");
  const topName = (await rows.first().locator(".ctr-name").textContent()).trim();
  const metrics = await rows.first().locator(".v span").allTextContents();
  check("fixture: hottest container first with CPU, RAM and traffic", topName === "ctr-01" && metrics.join(" | ") === "202% CPU · 5,900 MB RAM | RX 500 MB · TX 12 MB");
  check("fixture: missing container measurements render dashes", /— CPU · — RAM\s+RX — · TX —/.test(await rows.last().textContent()));
  check("fixture: one top-container warning", (await finding(page, "ctr-01 · 5.9 GB · 202% CPU").count()) === 1);

  const services = panel(page, "svc");
  const traffic = (name) => services.locator("li.srow").filter({ has: page.getByText(name, { exact: true }) }).locator(".service-traffic");
  check("fixture: zero service bytes are idle", (await traffic("svc-01").allTextContents()).join() === "idle");
  check("fixture: service traffic totals 12 MB and 1.2 GB", (await traffic("svc-02").allTextContents()).join() === "12 MB" && (await traffic("svc-03").allTextContents()).join() === "1.2 GB");
  check("fixture: missing service bytes have no tag", (await traffic("svc-04").count()) === 0);
  check("fixture: Prometheus 2/4 targets row", (await services.getByText("Prometheus 2/4 targets", { exact: true }).count()) === 1);
  check("fixture: one Prometheus warning", (await finding(page, "Prometheus: 2/4 node targets down").count()) === 1);
  await context.close();
}

{
  const fixture = JSON.parse(FIXTURE);
  Object.assign(fixture.homelab.host, { proxmox: "sample-version", cpu: "sample-model" });
  Object.assign(fixture.homelab.backups, { destination: "/sample/backup", offsite_detail: "sample site" });
  fixture.hermes.tokens = { month_calls: 2000, month_out_m: 0.5, cache_share: 90 };
  fixture.homelab.containers.stats[0].name = "sample-private-container";
  payload = JSON.stringify(fixture);
  const full = await render("full-fixture-390", phone);
  check("full fixture: private rows and values render", (await kvValue(full.page, "p520", "Proxmox").textContent()) === "sample-version"
    && (await kvValue(full.page, "p520", "CPU").textContent()) === "sample-model"
    && (await kvValue(full.page, "protect", "Target").textContent()) === "/sample/backup"
    && (await kvValue(full.page, "protect", "Off-machine copy").textContent()).startsWith("sample site · ")
    && (await kvValue(full.page, "mac", "LLM · month").textContent()) === "2.0k calls · 0.5M out · 90% cached");
  check("full fixture: top container warning uses its real name", (await finding(full.page, "sample-private-container · 5.9 GB · 202% CPU").count()) === 1);
  await full.context.close();

  payload = await publicProjection(JSON.stringify(fixture));
  const { context, page } = await render("public-fixture-390", phone);
  const privateRows = await page.locator(".kv .k").allTextContents();
  check("public fixture: Proxmox, CPU, backup target and LLM rows omitted", ["Proxmox", "CPU", "Target", "LLM · month"].every((label) => !privateRows.includes(label)));
  check("public fixture: off-machine copy shows yes, age and size", (await kvValue(page, "protect", "Off-machine copy").textContent()) === "yes · 5.0h ago · 42.00 GB");
  check("public fixture: failed-unit names reach the page", (await finding(page, "2 failed systemd units").locator(".fdetail").allTextContents()).join() === "foo.service, bar.service");
  check("public fixture: top container warning is anonymized", (await finding(page, "ctr-01 · 5.9 GB · 202% CPU").count()) === 1 && !(await page.innerText("#app")).includes("sample-private-container"));
  check("public fixture: service traffic omitted", (await page.locator(".service-traffic").count()) === 0);
  check("public fixture: Prometheus target counts without instances", (await page.getByText("Prometheus 2/4 targets", { exact: true }).count()) === 1 && !(await page.innerText("#app")).includes("192.0.2."));
  await context.close();

  fixture.homelab.prom = null;
  delete fixture.homelab.containers.stats;
  fixture.homelab.backups.offsite = false;
  payload = await publicProjection(JSON.stringify(fixture));
  const missing = await render("missing-fixture-390", phone);
  check("missing fixture: no stats renders a dash and no resource warning", (await panel(missing.page, "containers").locator(".empty").textContent()) === "—" && (await missing.page.locator(".find .area").filter({ hasText: /^docker-vm$/ }).count()) === 0);
  check("missing fixture: no Prometheus row or warning", (await missing.page.getByText(/Prometheus/).count()) === 0);
  check("missing fixture: off-machine copy shows no", (await kvValue(missing.page, "protect", "Off-machine copy").textContent()) === "no · 5.0h ago · 42.00 GB");
  await missing.context.close();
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
