// Build first, then run with node dashboard/life/verify.mjs.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";
import ts from "typescript";

const root = fileURLToPath(new URL("../..", import.meta.url));
const html = await fs.readFile(path.join(root, "server/dashboard/overview.html"));
const fixture = process.env.LIFE_PAYLOAD_PATH || path.join(root, ".life-payload.json");
const liveSnapshot = JSON.parse(await fs.readFile(fixture, "utf8"));
const output = await fs.mkdtemp(path.join(os.tmpdir(), "life-verify-"));
// Exercise the live snapshot separately from scenarios that need fixed schedules.
const fixtureDay = "2026-12-17";
const schoolDay = fixtureDay;
const fixtureTime = new Date(`${fixtureDay}T22:30:00-08:00`);
const weekendTime = new Date("2026-12-18T18:00:00-08:00");
const checkIn = { sort: `${fixtureDay}T15:00:00-08:00`, time: "3:00 PM", end_time: "4:00 PM",
  summary: "Progress Check-in for Echosphere (IPMD)", cal: "EchoSphere Robot" };
const full = {
  ...liveSnapshot, generated_at: fixtureTime.toISOString(), errors: {}, agents: undefined, codex: {}, claude: {},
  recent: [], website_activity: [], machine_resources: null,
  calendar: { count: 1, events: [checkIn], week_count: 6, week: Array.from({ length: 6 }, (_, i) => ({
    sort: `2026-12-${19 + i}`, time: i === 0 ? "all-day" : "10:30 AM", cal: "Personal", summary: `Calendar example ${i + 1}`,
  })) },
  tasks: { open: 3, overdue: 0, items: [1, 2, 3].map(i => ({ title: `Review task ${i}`, due: "2026-12-20" })) },
  school: { upcoming: 3, next: [1, 2, 3].map(i => ({ title: `Assignment ${i}`, course: "Design", due: "2026-12-20" })) },
  projects: [1, 2, 3].map(i => ({ name: `Project example ${i}`, status: "active", updated: "2026-12-16" })),
};
const pacificDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Los_Angeles" });
const weatherAt = (now) => ({
  current: { temperature_2m: 51, is_day: 0, weather_code: 3 },
  daily: {
    time: Array.from({ length: 4 }, (_, i) =>
      new Date(Date.parse(pacificDate.format(now)) + i * 86400000).toISOString().slice(0, 10)),
    temperature_2m_max: [55, 55, 58, 55],
    temperature_2m_min: [50, 43, 41, 48],
    weather_code: [3, 0, 2, 61],
  },
});

async function publicProjection() {
  const scratch = await fs.mkdtemp(path.join(output, "projection-"));
  try {
    // Exercise the production projector, injecting only its snapshot reader.
    const source = await fs.readFile(path.join(root, "server/dashboard/public.ts"), "utf8");
    const { outputText } = ts.transpileModule(source, { compilerOptions: {
      module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022,
    } });
    await fs.writeFile(path.join(scratch, "package.json"), '{"type":"module"}');
    await fs.writeFile(path.join(scratch, "snapshot.js"),
      `import { readFile } from "node:fs/promises"; export const readSnapshot = () => readFile(${JSON.stringify(fixture)}, "utf8");`);
    await fs.writeFile(path.join(scratch, "public.js"), outputText);
    const { readPublicSnapshot } = await import(pathToFileURL(path.join(scratch, "public.js")));
    return JSON.parse(await readPublicSnapshot({}));
  } finally {
    await fs.rm(scratch, { recursive: true, force: true });
  }
}

const publicData = await publicProjection();
const privateStrings = [
  ...liveSnapshot.tasks.items.map(({ title }) => title),
  ...liveSnapshot.school.next.map(({ title }) => title),
  ...[...liveSnapshot.calendar.events, ...liveSnapshot.calendar.week].map(({ summary }) => summary),
  ...liveSnapshot.recent.map(({ label }) => label),
  ...(liveSnapshot.projects ?? []).map(({ name }) => name),
  ...(liveSnapshot.codex?.recent ?? []).map(({ title }) => title),
  ...(liveSnapshot.codex?.remote ?? []).map(({ title }) => title),
  ...(liveSnapshot.claude?.recent ?? []).map(({ title }) => title),
  ...(liveSnapshot.agents?.recent ?? []).flatMap(({ title, label }) => [title, label]),
  ...(liveSnapshot.hermes?.flow?.runs ?? []).map(({ job }) => job),
  liveSnapshot.brain.top_hub.label,
  ...liveSnapshot.brain.nodes.map(({ id }) => id),
].filter((value) => value && value.length > 8);

function verifyPrivacy(content) {
  // Bundled <script>/<style> text contains generic source literals (e.g. a
  // project name in projectPulse); strip it so only rendered markup is checked.
  const visible = String(content).replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ");
  for (const value of privateStrings) {
    assert(!visible.toLowerCase().includes(value.toLowerCase()), "Public response or rendered view contains a private title or note");
  }
  assert(!/CMPE[- ]148 Project 4 paper|Add the 3 teammates|Beta release test report/i.test(content));
}

verifyPrivacy(JSON.stringify(publicData));
assert(publicData.public);
assert.equal(publicData.agents, null);
for (const key of ["flow", "live_sessions", "cron_running"]) assert(!Object.hasOwn(publicData.hermes, key));
assert(publicData.calendar.events.every((event) => Object.keys(event).every((key) => ["time", "all_day"].includes(key))));
for (const name of ["recent", "projects"]) assert.equal(publicData[name]?.length ?? 0, 0);
// Journal dates are public by design; summaries must never be.
assert(publicData.journal.every((entry) => entry.summary === "" && entry.date));
assert.equal(publicData.brain.top_hub, undefined);
assert(publicData.brain.nodes.every((node) => !node.label && !node.folder));

const origin = "http://dashboard.test";
let browser;
let launchOptions = {};

async function launch() {
  return chromium.launch(launchOptions).catch((error) => {
    if (process.platform !== "darwin" || !String(error).includes("bootstrap_check_in")) throw error;
    launchOptions = { args: ["--single-process", "--in-process-gpu", "--disable-gpu"] };
    return chromium.launch(launchOptions);
  });
}

async function close() {
  await browser?.close();
  browser = undefined;
}

async function open(width, height, options = {}) {
  const { payload = full, wall = false, reducedMotion = "no-preference", now = fixtureTime,
    forecast = weatherAt(now), spotify = { configured: true, state: "idle" }, machines = { machines: [] } } = options;
  browser = await launch();
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion });
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  const answer = (route, body) => body === null
    ? route.fulfill({ contentType: "text/plain", body: "unavailable" })
    : route.fulfill({ json: body });
  await page.route(`${origin}/**`, (route) => route.fulfill({
    contentType: "text/html; charset=utf-8", body: html,
  }));
  await page.route("**/dashboard/data", (route) => answer(route, typeof payload === "function" ? payload() : payload));
  await page.route("**/dashboard.json", (route) => answer(route, typeof payload === "function" ? payload() : payload));
  await page.route("**/machine-resources.json", (route) => answer(route, typeof machines === "function" ? machines() : machines));
  await page.route("**/api/spotify", (route) => answer(route, typeof spotify === "function" ? spotify() : spotify));
  await page.route("**/spotify-playback.json", (route) => answer(route, {
    updatedAt: now.toISOString(), ...(typeof spotify === "function" ? spotify() : spotify),
  }));
  await page.route("https://api.open-meteo.com/**", (route) => {
    const { searchParams } = new URL(route.request().url());
    assert.equal(searchParams.get("latitude"), "37.5483");
    assert.equal(searchParams.get("longitude"), "-121.9886");
    assert.equal(searchParams.get("forecast_days"), "4");
    return answer(route, forecast);
  });
  await page.clock.install({ time: now });
  await page.goto(`${origin}/${wall ? "wall/dashboard.html" : "dashboard"}`, { waitUntil: "networkidle" });
  return { page, errors };
}

async function inspect(page) {
  return page.evaluate(() => {
    const find = (id) => document.getElementById(id);
    const entries = (id) => find(id).querySelectorAll(".rail-row").length;
    const box = (node) => {
      const { x, y, width, height } = node.getBoundingClientRect();
      return { x, y, width, height };
    };
    return {
      inner: [innerWidth, innerHeight],
      scroll: [document.documentElement.scrollWidth, document.documentElement.scrollHeight],
      source: find("source").innerText,
      todayLabel: find("todaylabel").innerText,
      trackHidden: document.querySelector(".daytrack")?.hidden ?? null,
      schoolLabel: find("schoollabel").innerText,
      schoolMode: find("school-panel").dataset.mode ?? null,
      focus: ["focuskicker", "focustitle", "focusdetail"].map((id) => find(id).innerText),
      health: ["mac-cpu", "mac-mem", "p520-load", "p520-mem", "p520-gpu"].map((id) => find(id).innerText),
      healthState: find("health").dataset.state ?? null,
      spotifyState: find("spotify").dataset.state ?? null,
      field: box(document.querySelector("#hermes-field canvas")),
      readout: box(document.querySelector(".hermes-context")),
      rows: [entries("events"), entries("tasks"), entries("school"), document.querySelectorAll(".forecast-day").length],
      panels: ["today", "project-pulse", "task-panel", "school-panel", "spotify", "machine-panel", "hermes-field", "ai-allowance", "health", "weather"]
        .map((id) => ({ ...box(find(id)), state: find(id).dataset.state, id })),
    };
  });
}

function verifyBounds(metrics) {
  assert.deepEqual(metrics.scroll, metrics.inner);
  const footer = metrics.panels.find(({ id }) => id === "health");
  for (const panel of metrics.panels) {
    const limit = panel === footer ? metrics.inner[1] : footer.y;
    assert(panel.y >= 0 && panel.y + panel.height <= limit + 0.25, `${panel.id} ends at ${panel.y + panel.height}, limit ${limit}`);
  }
  const panel = metrics.panels.find(({ id }) => id === "hermes-field");
  assert(Math.abs(metrics.field.width - (panel.width - 2)) < 1);
  assert(Math.abs(metrics.field.height - (panel.height - 2)) < 1);
  assert(metrics.readout.y >= panel.y && metrics.readout.y + metrics.readout.height <= panel.y + panel.height);
  assert(metrics.rows.every((rows, idx) => rows <= [3, 3, 2, 3][idx]));
}

const image = (page) => page.locator("#hermes-field canvas").evaluate((canvas) => canvas.toDataURL());

try {
  const withAllowance = {
    ...full,
    agents: { allowance: { provider: "claude", windows: {
      session: { remaining_pct: 17, sampled_at: fixtureTime.toISOString(),
        resets_at: "2026-12-18T08:15:00Z" },
      weekly: { remaining_pct: 51, sampled_at: fixtureTime.toISOString(),
        resets_at: "2026-12-22T22:30:00Z" },
    } } },
    hermes: { ...full.hermes, flow: {
      runs: [{ run_id: "example", job: "Review today’s project notes", kind: "chat", phase: "running",
        started_at: fixtureTime.toISOString(), surface: "Desktop" }],
      receipts: [{ run_id: "prior", job: "Summarize the work and prepare tomorrow’s project handoff",
        at: fixtureTime.toISOString(), outcome: "succeeded" }],
    } },
  };
  for (const [name, width, height, options] of [
    ["wall-1920", 1920, 1080, { wall: true, payload: withAllowance }],
    ["signed-in-390", 390, 844, { payload: withAllowance }],
    ["public-1920", 1920, 1080, { payload: publicData, now: new Date(`${schoolDay}T23:30:00-08:00`) }],
    ["public-390", 390, 844, { payload: publicData, now: new Date(`${schoolDay}T23:30:00-08:00`) }],
    ["weekend-1920", 1920, 1080, { wall: true, now: weekendTime,
      payload: { ...full, generated_at: weekendTime.toISOString() } }],
  ]) {
    const { page, errors } = await open(width, height, options);
    const screenshot = path.join(output, `${name}.png`);
    await page.screenshot({ path: screenshot });
    const result = await inspect(page);
    verifyBounds(result);
    const isPublic = options.payload?.public;
    const weekend = name.startsWith("weekend");
    assert.equal(await page.locator("#ai-allowance").isVisible(), options.payload === withAllowance);
    assert.equal(result.source, isPublic ? "PUBLIC" : options.wall ? "LIVE" : "SNAPSHOT");
    assert(result.focus.slice(0, isPublic ? 2 : 3).every(Boolean));
    assert(["WORKING ON", "DUE SOON", "CODEX", "T3 CODE", "LIKELY", "NOW", "NEXT"].includes(result.focus[0]));
    assert.equal(result.todayLabel, "NEXT UP");
    assert.equal(result.trackHidden, true);
    assert.equal(result.schoolLabel, weekend ? "PROJECTS" : "SCHOOL DEADLINES");
    assert.equal(result.schoolMode, weekend ? "projects" : "school");
    assert(result.health.every(Boolean));
    assert.match(result.health[0], /^(—|\d+%)$/);
    assert.match(result.health[2], /^(—|\d+\.\d)$/);
    assert.equal(result.healthState, "ready");
    const overdueSummary = Number(!publicData.errors?.tasks && publicData.tasks.overdue > 0);
    assert.deepEqual(result.rows, isPublic ? [0, overdueSummary, 0, 3] : [3, 3, 2, 3]);
    assert.equal(await page.locator("#weatherlabel").innerText(), "FREMONT WEATHER");
    assert.deepEqual(await page.locator(".forecast-day b").allTextContents(), ["55° / 43°", "58° / 41°", "55° / 48°"]);
    assert.equal(await page.locator("#spotify").isVisible(), true);
    assert.notEqual(result.spotifyState, null);
    assert((await page.locator("#hermes-status").innerText()).length > 0);
    assert.equal(await page.locator("#project-pulse").isVisible(), true);
    if (isPublic) {
      assert.equal(await page.locator("#focus").getAttribute("data-agent"), null);
      assert.equal(await page.getByText(/sign in/i).count(), 1);
      assert.equal(await page.locator("#signin").isVisible(), true);
      assert.equal(await page.locator("#project-message").isVisible(), false);
      assert.equal(await page.locator("#vm-activity").isVisible(), false);
    } else {
      assert((await page.locator("#projectname").innerText()).length > 0);
      assert((await page.locator("#projectnext").innerText()).length > 0);
      const eventTimes = await page.locator("#events .row-time").allTextContents();
      assert.equal(eventTimes.length, 6);
      assert.match(eventTimes[0], /^(Fri|Sat|Sun|Mon|Tue|Wed|Thu)/);
      assert.match(eventTimes[1], /^(All day|\d{1,2}:\d{2} (AM|PM))$/);
      assert.notEqual(await page.locator("#focus").getAttribute("data-tone"), null);
      assert.equal(await page.locator("#tasks .rail-row").first().getAttribute("data-tone"), "soft");
      if (await page.locator("#event-more-label").isVisible()) {
        await page.locator("#event-more-label").click();
        assert(await page.locator("#event-overflow").isVisible());
        await page.locator("#event-more-label").click();
      }
    }

    const frame = await image(page);
    const seconds = await page.locator("#secs").innerText();
    await page.clock.runFor(1100);
    assert.notEqual(await image(page), frame, "The particle field should drift");
    assert.notEqual(await page.locator("#secs").innerText(), seconds, "Clock seconds should tick");

    if (isPublic) {
      assert.equal(await page.locator("#hermes-receipt").isVisible(), false);
      verifyPrivacy(await page.locator("body").innerText());
      verifyPrivacy(await page.content());
    }

    assert.deepEqual(errors, []);
    console.log(name, JSON.stringify({
      viewport: result.inner, scroll: result.scroll, focus: result.focus, field: result.field, rows: result.rows,
      health: result.health, animated: true, errors: errors.length, screenshot,
    }));
    await close();
  }

  const publicWeekend = await open(390, 844, {
    now: weekendTime,
    payload: {
      ...publicData,
      generated_at: new Date(+weekendTime - 5 * 3600000).toISOString(),
      hermes: { active_runs: 0, cron_failing_count: 0 },
      now: { ...publicData.now, active_projects: 21 },
    },
  });
  assert.equal(await publicWeekend.page.locator("#school-panel").isVisible(), false);
  assert.equal(await publicWeekend.page.locator("#projectmeta").innerText(), "21 ACTIVE");
  assert.equal(await publicWeekend.page.locator("#hermes-status").innerText(), "Last seen idle");
  assert.equal(await publicWeekend.page.locator("#hermes-counts").innerText(), "0 active · 0 flagged");
  assert.equal(await publicWeekend.page.locator("#hermes-sample-time").innerText(), "5h ago");
  assert.equal(await publicWeekend.page.locator("#machine-panel").isVisible(), false);
  assert.deepEqual(publicWeekend.errors, []);
  await close();

  const liveTime = new Date(liveSnapshot.generated_at);
  const liveSnapshotView = await open(1920, 1080, { payload: liveSnapshot, now: liveTime, wall: true });
  verifyBounds(await inspect(liveSnapshotView.page));
  assert.deepEqual(liveSnapshotView.errors, []);
  await close();

  const mixed = await open(390, 844, { payload: { ...liveSnapshot, public: true }, now: liveTime });
  verifyPrivacy(await mixed.page.content());
  for (const attribute of ["data-agent", "data-engine", "data-agent-state"]) {
    assert.equal(await mixed.page.locator("#focus").getAttribute(attribute), null);
  }
  assert.deepEqual(mixed.errors, []);
  await close();

  let machineStamp = +weekendTime;
  let atMac = false;
  const machineView = await open(1920, 1080, {
    wall: true,
    now: weekendTime,
    payload: { ...full, generated_at: weekendTime.toISOString() },
    machines: () => ({ machines: [
      { id: "creekwood", name: "Creekwood", samples: [{
        sampled_at: +weekendTime, last_input_at: +weekendTime - 10000,
        unlocked: true, cpu_pct: 30, gpu_pct: 65, memory_pct: 55,
      }] },
      { id: "mac-mini", name: "Mac mini", samples: [{
        sampled_at: machineStamp, last_input_at: machineStamp - 1000,
        unlocked: atMac, cpu_pct: 42, gpu_pct: null, memory_pct: 60,
      }] },
    ] }),
  });
  assert.equal(await machineView.page.locator("#machine-name").innerText(), "Creekwood");
  assert.equal(await machineView.page.locator('[data-metric="gpu_pct"] b').innerText(), "65%");
  assert.equal(await machineView.page.locator("#machine-panel").evaluate((panel) => panel.previousElementSibling.id), "project-pulse");
  verifyBounds(await inspect(machineView.page));
  atMac = true;
  machineStamp += 10000;
  const handoffSample = machineView.page.waitForResponse("**/machine-resources.json");
  await machineView.page.clock.runFor(11000);
  await handoffSample;
  assert.equal(await machineView.page.locator("#machine-name").innerText(), "Creekwood");
  await machineView.page.clock.runFor(40000);
  assert.equal(await machineView.page.locator("#machine-name").innerText(), "Mac mini");
  assert.equal(await machineView.page.locator('[data-metric="gpu_pct"] b').innerText(), "—");
  await machineView.page.clock.fastForward(120000);
  assert.equal(await machineView.page.locator("#machine-panel").getAttribute("data-state"), "stale");
  assert.deepEqual(machineView.errors, []);
  await close();

  const vmAndPlayback = await open(1920, 1080, {
    wall: true,
    now: weekendTime,
    payload: { ...full, generated_at: weekendTime.toISOString(), homelab: {
      reachable: true,
      guests: [
        { id: 202, type: "qemu", status: "running", name: "Docker", activity: {
          source: "proxmox", checked_at: new Date(+weekendTime - 240000).toISOString(), cpu_pct: 8, mem_pct: 70,
        } },
        { id: 203, type: "qemu", status: "running", name: "kiosk-vm", activity: {
          source: "proxmox", checked_at: new Date(+weekendTime - 240000).toISOString(), cpu_pct: 15, mem_pct: 36,
        } },
      ],
    } },
    spotify: { configured: true, state: "unavailable" },
    machines: { machines: [], desktop_spotify: {
      source: "desktop", configured: true, state: "recent", isPlaying: false,
      title: "Desktop playback example", updatedAt: weekendTime.toISOString(),
    } },
  });
  assert.equal(await vmAndPlayback.page.locator("#vm-activity-detail").textContent(), "2 VMs running · Dashboard · CPU 15% · RAM 36%");
  assert.equal(await vmAndPlayback.page.locator("#spotifytitle").textContent(), "Desktop playback example");
  assert.equal(await vmAndPlayback.page.locator("#spotifystate").textContent(), "PAUSED ON CREEKWOOD");
  assert.deepEqual(vmAndPlayback.errors, []);
  await close();

  const deadlineDay = schoolDay;
  const paper = {
    title: "CMPE-148 Project 4 paper: add the 3 teammates' full names to the title page, then submit (due tonight, 11:59 PM)",
    due: deadlineDay, overdue: false,
  };
  const syntheticEvents = [
    { sort: `${deadlineDay}T09:00:00-08:00`, time: "9:00 AM", summary: "CMPE 131 — Software Engr I", cal: "Class" },
    { sort: `${deadlineDay}T10:30:00-08:00`, time: "10:30 AM", summary: "CMPE 142 — Operating Systems", cal: "Class" },
    { sort: `${deadlineDay}T18:00:00-08:00`, time: "6:00 PM", summary: "CMPE 148 — Computer Networks I", cal: "Class" },
    { sort: `${deadlineDay}T18:30:00-08:00`, time: "6:30 PM", summary: "Weekly Sprint Meeting", cal: "Class" },
  ];
  const deadline = await open(390, 844, {
    payload: { ...full, generated_at: `${deadlineDay}T16:30:00-08:00`, codex: {}, tasks: { open: 1, overdue: 0, items: [paper] },
      calendar: { ...full.calendar, events: syntheticEvents, week: [] } },
    now: new Date(`${deadlineDay}T08:00:00-08:00`),
  });
  assert.deepEqual(await deadline.page.locator("#events .row-time").allTextContents(), ["9:00 AM", "10:30 AM", "6:00 PM"]);
  const tickPositions = await deadline.page.locator("#dayticks i").evaluateAll((ticks) => ticks.map((tick) => parseFloat(tick.style.left)));
  assert.deepEqual(tickPositions.map((position) => Math.round(position * 14.4)), [540, 630, 1080, 1110]);
  const nowPosition = await deadline.page.locator("#daynow").evaluate((marker) => parseFloat(marker.style.left));
  assert(nowPosition < tickPositions[0]);
  assert.equal(await deadline.page.locator("#focuskicker").innerText(), "DUE TONIGHT");
  await deadline.page.clock.fastForward(16 * 60 * 60 * 1000);
  assert.equal(await deadline.page.locator("#focuskicker").innerText(), "OVERDUE");
  assert.equal(await deadline.page.locator("#focus").getAttribute("data-tone"), "bad");
  assert.equal(await deadline.page.locator("#tasks .rail-row").first().locator(".row-time").textContent(), "Overdue");
  assert.deepEqual(deadline.errors, []);
  await close();

  const dates = await open(390, 844, {
    now: new Date("2026-11-19T22:30:00-08:00"),
    payload: { ...full, generated_at: "2026-11-19T22:30:00-08:00", codex: {}, tasks: { open: 8, overdue: 2, items: [
      { title: "Future due date: Review draft", due: "2026-11-20", overdue: true },
      { title: "Passed due date: Submit draft", due: "2026-11-18", overdue: false },
    ] } },
  });
  assert.deepEqual((await inspect(dates.page)).focus, ["OVERDUE", "Passed due date", "Due Nov 18 · Task"]);
  assert.deepEqual(await dates.page.locator("#tasks .row-time").allTextContents(), ["Overdue", "Nov 20"]);
  assert.deepEqual(dates.errors, []);
  await close();

  const codexTime = new Date(`${fixtureDay}T15:10:00-08:00`);
  const codexPayload = { ...full,
    generated_at: codexTime.toISOString(),
    recent: [],
    tasks: { open: 0, overdue: 0, items: [] },
    school: { ...full.school, upcoming: 0, next: [] },
    calendar: { ...full.calendar, events: [], week: [] },
    codex: { tasks: [], recent: [], remote: [
      { title: "Older account thread", updated_at: new Date(+codexTime - 3600000).toISOString() },
      { title: "Recent account thread", age_min: 25, updated_at: new Date(+codexTime - 300000).toISOString() },
    ] },
  };
  const remoteFocus = await open(390, 844, { payload: codexPayload, now: codexTime });
  const remoteMetrics = await inspect(remoteFocus.page);
  assert.deepEqual(remoteMetrics.focus, ["CODEX", "Recent account thread", "Codex account · 5m ago"]);
  assert.deepEqual(remoteFocus.errors, []);
  await close();

  const claudeTime = new Date(+codexTime + 60000);
  const claudeFocus = await open(390, 844, {
    payload: { ...codexPayload,
      generated_at: claudeTime.toISOString(),
      codex: {},
      errors: { codex: "SectionTimeout: simulated" },
      claude: { recent: [
        { title: "Visual analysis", label: "Visual analysis", status: "session", source: "claude",
          surface: "Claude Desktop", host: "creekwood", age_min: 5,
          updated_at: new Date(+claudeTime - 300000).toISOString() },
      ] },
    },
    now: claudeTime,
  });
  assert.deepEqual((await inspect(claudeFocus.page)).focus, ["CLAUDE", "Visual analysis", "Claude Desktop · 5m ago"]);
  assert.deepEqual(claudeFocus.errors, []);
  await close();

  const localFocus = await open(390, 844, {
    payload: { ...codexPayload,
      codex: { ...codexPayload.codex, recent: [
        { title: "Older local session", age_min: 30 },
        { title: "Current local session", age_min: 1 },
      ] },
    },
    now: new Date(+codexTime + 120000),
  });
  assert.deepEqual((await inspect(localFocus.page)).focus, ["CODEX", "Current local session", "Codex session · 3m ago"]);
  await localFocus.page.clock.fastForward(12 * 3600000);
  // A 12-hour-old snapshot is stale by design (480-minute limit), so the page
  // must fall back to last-known readings rather than keep a dead session.
  await localFocus.page.waitForFunction(() => document.getElementById("source").innerText === "STALE");
  assert.equal(await localFocus.page.locator("#focuskicker").innerText(), "LAST KNOWN");
  assert.equal(await localFocus.page.locator("#focus").getAttribute("data-agent"), null);
  assert.deepEqual(localFocus.errors, []);
  await close();

  const agentRow = (agent, status, minutes, fields = {}) => ({
    agent, status, label: `${agent} display label`, title: `${agent} raw title`, age_min: 999,
    updated_at: new Date(+codexTime - minutes * 60000).toISOString(), ...fields,
  });
  const hermesWork = agentRow("hermes", "running", 0, { surface: "Desktop", model_label: "Opus 5.5" });
  const t3Work = agentRow("t3", "session", 10, { surface: "T3 Code", project: "ayumad", model_label: "Gemini Neon", engine: "agy" });
  const backlog = { title: "Review stale backlog", due: "2026-12-15" };
  const dueToday = { title: "Review today's commitment", due: `${fixtureDay}T22:00:00Z` };
  const cases = [
    { rows: [hermesWork], tasks: [backlog], expected: ["HERMES · LIVE", hermesWork.label, "Desktop · Opus 5.5 · running"], agent: "hermes", status: "running" },
    { rows: [t3Work], expected: ["T3 CODE AGY", t3Work.label, "ayumad · Gemini Neon · 10m ago"], agent: "t3", engine: "agy", status: "session" },
    { rows: [hermesWork], event: checkIn, expected: ["NOW", checkIn.summary, "Until 4:00 PM · EchoSphere Robot"] },
    { rows: [hermesWork], event: { ...checkIn, time: "3:25 PM" }, expected: ["NEXT", checkIn.summary, "In 15m · EchoSphere Robot"] },
    { rows: [t3Work], tasks: [dueToday, backlog], expected: ["OVERDUE", dueToday.title, "Due 2:00 PM · Task"] },
    { rows: [agentRow("t3", "session", 180)], expected: ["LIKELY", "Deep work", "No immediate commitments"] },
    { rows: [hermesWork, agentRow("codex", "waiting", 300)], expected: ["CODEX · NEEDS INPUT", "codex display label", "needs input · +1 live"], agent: "codex", status: "waiting" },
    { rows: [agentRow("hermes", "running", 120.01), agentRow("t3", "waiting", 720.01), agentRow("codex", "running", -1)],
      expected: ["LIKELY", "Deep work", "No immediate commitments"] },
    { rows: [agentRow("codex", "session", 55), agentRow("claude", "session", 46)], tasks: [backlog],
      expected: ["CLAUDE", "claude display label", "46m ago"], agent: "claude", status: "session" },
    { rows: [agentRow("codex", "session", 110)], tasks: [backlog], expected: ["OVERDUE", backlog.title, "Due Dec 15 · Task"] },
    { rows: [], expected: ["LIKELY", "Deep work", "No immediate commitments"] },
  ];
  let agentPayload = codexPayload;
  const agentView = await open(390, 844, { payload: () => agentPayload, now: codexTime });
  for (const { rows, tasks = [], event, expected, agent, engine, status } of cases) {
    agentPayload = { ...codexPayload, agents: { recent: rows }, tasks: { items: tasks }, calendar: { events: event ? [event] : [] } };
    await agentView.page.reload({ waitUntil: "networkidle" });
    assert.deepEqual((await inspect(agentView.page)).focus, expected);
    for (const [name, value] of [["agent", agent], ["engine", engine], ["agent-state", status]]) {
      assert.equal(await agentView.page.locator("#focus").getAttribute(`data-${name}`), value ?? null);
    }
  }
  assert.deepEqual(agentView.errors, []);
  await close();

  const reduced = await open(390, 844, { reducedMotion: "reduce" });
  const frame = await image(reduced.page);
  await reduced.page.clock.runFor(1100);
  assert.equal(await image(reduced.page), frame);
  const canvas = reduced.page.locator("#hermes-field canvas");
  assert.equal(await canvas.getAttribute("data-renderer"), "particles");
  await reduced.page.evaluate(() => {
    localStorage.setItem("ayumad-renderer", "dither");
    window.dispatchEvent(new StorageEvent("storage", { key: "ayumad-renderer", newValue: "dither" }));
  });
  await reduced.page.waitForFunction(() => document.querySelector("#hermes-field canvas").dataset.renderer === "dither");
  // Dither only changes the terrain layer, which is empty on a signed-out
  // phone view, so verify the preference takes effect and survives a reload.
  await reduced.page.reload({ waitUntil: "networkidle" });
  assert.equal(await reduced.page.locator("#hermes-field canvas").getAttribute("data-renderer"), "dither");
  assert.deepEqual(reduced.errors, []);
  await close();

  const longFocus = await open(390, 844, {
    payload: {
      ...full,
      codex: {},
      calendar: {
        ...full.calendar,
        events: [
          { sort: `${schoolDay}T15:00:00-08:00`, time: "3:00 PM", end_time: "4:00 PM",
            summary: "Software Engineering Capstone Design Review and Live Demonstration", cal: "Class" },
        ],
      },
    },
    now: new Date(`${schoolDay}T15:10:00-08:00`),
  });
  const longMetrics = await inspect(longFocus.page);
  assert.equal(longMetrics.focus[0], "NOW");
  verifyBounds(longMetrics);
  assert.deepEqual(longFocus.errors, []);
  await close();

  let payload = { ...full, generated_at: `${fixtureDay}T15:09:00-08:00`,
    hermes: { ...full.hermes, host: { ...full.hermes?.host, cpu_pct: 12 } } };
  const live = await open(1920, 1080, {
    payload: () => payload,
    now: new Date(`${fixtureDay}T15:10:00-08:00`),
  });
  assert.deepEqual((await inspect(live.page)).focus, ["NOW", "Progress Check-in for Echosphere (IPMD)", "Until 4:00 PM · EchoSphere Robot"]);
  const originalMac = await live.page.locator("#mac-cpu").innerText();
  payload = {
    ...full,
    generated_at: `${fixtureDay}T15:10:29-08:00`,
    hermes: { ...full.hermes, host: { ...(full.hermes?.host ?? {}), cpu_pct: 42 } },
    homelab: { ...full.homelab, host: { ...full.homelab?.host, load: [1.5] }, gpu: { owner_name: "kiosk-vm" } },
  };
  await live.page.clock.fastForward(30000);
  await live.page.waitForFunction(() => document.getElementById("mac-cpu").innerText === "42%");
  assert.notEqual(await live.page.locator("#mac-cpu").innerText(), originalMac);
  assert.equal(await live.page.locator("#p520-load").innerText(), "1.5");
  assert.equal(await live.page.locator("#p520-gpu").innerText(), "DISPLAY");
  payload = null;
  await live.page.clock.fastForward(30000);
  await live.page.waitForFunction(() => document.getElementById("source").innerText === "STALE");
  assert.equal((await inspect(live.page)).healthState, "stale");
  assert.deepEqual(live.errors, []);
  await close();

  let playback = { configured: true, state: "playing", isPlaying: true, title: "Track One",
    durationMs: 120000, progressMs: 30000, updatedAt: fixtureTime.toISOString() };
  const playbackView = await open(390, 844, {
    payload: { ...full, projects: [
      { name: "Older project", status: "active", updated: "2026-11-17", next_action: "Finish draft" },
      { name: "Latest project", status: "in-progress", updated: "2026-11-19", summary: "Testing the latest build", open_actions: 0 },
    ] },
    spotify: () => playback,
  });
  const { page: playbackPage } = playbackView;
  assert.equal(await playbackPage.locator("#projectname").innerText(), "Latest project");
  assert.equal(await playbackPage.locator("#spotifytitle").innerText(), "Track One");
  assert.equal(await playbackPage.locator("#spotifymeta").innerText(), "LIVE");
  const progress = async () => parseFloat(await playbackPage.locator("#spotifyfill").evaluate((node) => node.style.width));
  const initial = await progress();
  await playbackPage.clock.runFor(1100);
  assert(await progress() > initial);
  playback = { ...playback, title: "Track Two", progressMs: 1000 };
  await playbackPage.clock.fastForward(60000);
  await playbackPage.waitForFunction(() => document.getElementById("spotifytitle").textContent === "Track Two");
  playback = { configured: true, state: "unavailable" };
  await playbackPage.clock.fastForward(60000);
  await playbackPage.waitForFunction(() => document.getElementById("spotifymeta").textContent === "STALE");
  assert.equal(await playbackPage.locator("#spotifytitle").innerText(), "Track Two");
  assert.deepEqual(playbackView.errors, []);
  await close();

  for (const [payload, expected] of [[{}, "empty"], [null, "error"]]) {
    const scenario = await open(390, 844, { payload, forecast: payload });
    const metrics = await inspect(scenario.page);
    verifyBounds(metrics);
    const states = Object.fromEntries(metrics.panels.map((panel) => [panel.id, panel.state]));
    for (const id of ["today", "task-panel", "school-panel", "health", "weather"]) {
      assert.equal(states[id], expected, `${id} should be ${expected}`);
    }
    assert.deepEqual(scenario.errors, []);
    await close();
  }
  console.log("Privacy, agenda order and timeline, deadline rollover, event and agent focus, reduced motion, health updates, stale, empty, and offline views passed.");
} finally {
  await browser?.close();
}
