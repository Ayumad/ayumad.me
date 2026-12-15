// Run after scripts/build-dashboard.mjs. All network calls stay inside Playwright.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

const html = await readFile(new URL("../../server/dashboard/overview.html", import.meta.url));
const now = new Date("2026-12-10T12:30:00-08:00");
const snapshot = {
  generated_at: now.toISOString(), public: true,
  now: { active_projects: 8 }, tasks: { open: 12, items: [] },
  calendar: { count: 0, week_count: 3, events: [] },
  school: { upcoming: 2, next: [] },
  hermes: { active_runs: 0, cron_failing_count: 0, host: { mem_pct: 60 } },
};
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const page = await browser.newPage({ reducedMotion: "reduce" });
  const errors = [];
  page.setDefaultTimeout(4000);
  page.on("pageerror", error => errors.push(error.message));
  await page.clock.setFixedTime(now);
  let payload = snapshot;
  await page.route("**/*", route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/dashboard" || path === "/overview.html") return route.fulfill({ body: html, contentType: "text/html" });
    if (path === "/machine-resources.json" && payload) return route.fulfill({ json: payload.machine_resources });
    if (["/dashboard/data", "/dashboard.json"].includes(path) && payload) return route.fulfill({ json: payload });
    if (path === "/api/spotify") return route.fulfill({ json: {
      configured: true, state: "playing", title: "Track", artists: ["Artist"], isPlaying: true,
    } });
    return route.abort();
  });

  async function load(source) {
    await page.goto("https://example.test/dashboard");
    await page.waitForFunction(value => document.querySelector("#source").textContent === value, source);
    for (const [width, height] of [[1920,1080], [1536,864], [1366,650], [1280,720], [768,1024], [390,844], [360,740]]) {
      await page.setViewportSize({ width, height });
      const overflow = await page.evaluate(() => {
        const footer = document.querySelector("footer").getBoundingClientRect();
        return [...document.querySelectorAll("main section, header, footer")].filter(el => {
          const box = el.getBoundingClientRect();
          return box.right > innerWidth + 1 || (el.closest("main") && box.bottom > footer.top + 1);
        }).map(el => el.id || el.tagName);
      });
      assert.deepEqual(overflow, [], source + " at " + width);
    }
  }

  await page.emulateMedia({ colorScheme: "light" });
  await load("Public");
  assert.equal(await page.locator("html").getAttribute("data-theme"), "light");
  assert.equal(await page.evaluate(() => [...document.fonts].every(face => face.status === "loaded") && document.fonts.size === 4), true);
  await page.evaluate(() => localStorage.setItem("ayumad-theme", "dark"));
  assert.equal(await page.locator("#taskmeta b").textContent(), "12");
  assert.equal(await page.getByText(/sign in/i).count(), 1);
  assert(await page.locator(".eq").isVisible());
  const frame = () => page.locator("canvas").evaluate(canvas => canvas.toDataURL());
  const before = await frame();
  await page.waitForTimeout(180);
  assert.equal(before === await frame(), true, "reduced motion must keep the field still");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.waitForTimeout(350);
  assert.equal(before === await frame(), false, "the field should move");

  const ago = minutes => new Date(+now - minutes * 60000).toISOString();
  const work = {
    ...snapshot, public: false,
    projects: [
      { name: "RetroPie CRT Setup", status: "active", updated: "2026-12-04" },
      { name: "Personal Website", status: "active", updated: "2026-12-01", open_actions: 2 },
    ],
    codex: { recent: [{ title: "Older thread", source: "t3", age_min: 180 }] },
    website_activity: [{ title: "Tune the waves", repo: "Ayumad/ayumad.me", source: "Commit", updated_at: ago(8) }],
  };
  async function checkProject(changes, name, source) {
    payload = { ...work, ...changes };
    await page.goto("https://example.test/dashboard");
    await page.waitForFunction(() => document.querySelector("#source").textContent === "Snapshot");
    assert.equal(await page.locator("#projectname").textContent(), name);
    assert.equal(await page.locator("#projectstatus").textContent(), source);
  }
  await checkProject({}, "Personal Website", "Commit");
  assert.equal(await page.locator("#projectage").textContent(), "8m ago");
  assert.equal(await page.locator("#projectnext").textContent(), "Tune the waves");
  assert.notEqual(await page.locator("#focustitle").textContent(), "Older thread");
  await checkProject({ recent: [{ label: "RetroPie CRT Setup", folder: "Projects", age_min: 3 }] },
    "RetroPie CRT Setup", "Note");
  await checkProject({ tasks: { completed: [{ project: "RetroPie CRT Setup", title: "Calibrate CRT", completed_at: ago(2) }] } },
    "RetroPie CRT Setup", "Completed");
  await checkProject({ codex: { tasks: [{ title: "Fix RetroPie CRT Setup", status: "running", updated_at: ago(1) }],
    recent: [{ title: "Personal Website", source: "t3", status: "running", age_min: 4 }] } },
    "RetroPie CRT Setup", "Codex Cloud");
  assert.equal(await page.locator("#focustitle").textContent(), "Fix RetroPie CRT Setup");
  await checkProject({ codex: { recent: [{ title: "RetroPie CRT Setup and Personal Website", age_min: 1 }] } },
    "Personal Website", "Commit");
  await checkProject({ claude: { recent: [{ title: "RetroPie CRT Setup", source: "claude",
    surface: "Claude Desktop", updated_at: ago(1), age_min: 1 }] } },
    "RetroPie CRT Setup", "Claude Desktop");
  assert.equal(await page.locator("#focuskicker").textContent(), "Claude");
  assert.equal(await page.locator("#focustitle").textContent(), "RetroPie CRT Setup");
  await checkProject({ website_activity: [] }, "RetroPie CRT Setup", "Project record");

  // Fill both rails and wrap the focus title to catch footer collisions.
  payload = {
    ...snapshot, public: false,
    calendar: { count: 4, events: [12, 14, 16, 18].map(hour => ({
      time: `${hour % 12 || 12}:00 PM`, end_time: `${hour % 12 + 1}:00 PM`,
      sort: `2026-12-10T${hour}:00:00-08:00`, cal: "Work",
      summary: "Visual design workshop and architecture review",
    })) },
    tasks: { open: 4, items: [1, 2, 3, 4].map(i => ({ title: `Review sprint ${i} documentation`, due: "2026-12-11" })) },
    projects: [{ name: "Portfolio", status: "active", updated: "2026-12-10", open_actions: 3, next_action: "Check layouts" }],
    school: { upcoming: 2, next: [1, 2].map(i => ({ title: `Assignment ${i}`, course: "Design", due: "2026-12-11" })) },
    machine_resources: { machines: [{ name: "Desktop", id: "desktop", samples: [{
      sampled_at: +now - 960000, cpu_pct: 100,
    }, {
      sampled_at: +now - 60000, cpu_pct: 60,
    }, {
      sampled_at: +now, last_input_at: +now, unlocked: true, cpu_pct: 20, gpu_pct: 40, memory_pct: 35,
    }] }] },
  };
  await load("Snapshot");
  assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
  await page.evaluate(() => localStorage.setItem("ayumad-theme", "light"));
  assert.equal(await page.locator("#focus-track i").evaluate(el => el.style.width), "50%");
  assert(await page.locator("#signin").isHidden());
  const full = structuredClone(payload);
  await page.setViewportSize({ width: 1920, height: 1080 });
  // Hold hardware load constant while changing only the last input, lock state and jobs.
  async function measureSwell(input, runs = 0, age = 0, host = null) {
    payload = structuredClone(full);
    payload.generated_at = new Date(+now - age).toISOString();
    payload.hermes.active_runs = runs;
    if (host) payload.homelab = { host };
    payload.machine_resources.machines[0].samples = [{
      sampled_at: +now - age, cpu_pct: 5, unlocked: true, ...input,
    }];
    await page.goto("https://example.test/dashboard");
    await page.locator('canvas[data-strips="1"]').waitFor();
    return Number(await page.locator("canvas").getAttribute("data-swell"));
  }
  const idle = await measureSwell({});
  const idleFrame = await frame();
  const handsOn = await measureSwell({ last_input_at: +now });
  assert(handsOn > idle && idleFrame !== await frame(), "recent input should lift the waves at fixed CPU load");
  const fading = await measureSwell({ last_input_at: +now - 45000 });
  assert(idle < fading && fading < handsOn);
  assert.equal(await measureSwell({ last_input_at: +now, unlocked: false }), idle);
  assert.equal(await measureSwell({ last_input_at: +now - 90000 }), idle);
  const medium = await measureSwell({ cpu_pct: 50 });
  const heavy = await measureSwell({ gpu_pct: 95 });
  assert(handsOn <= 10 && medium > 30 && medium < 55 && heavy > 75,
    "hardware pressure must outweigh recent input even on an unattended machine");
  const lightServer = await measureSwell({}, 0, 0, { load: [3], cores: 12 });
  const saturatedServer = await measureSwell({}, 0, 0, { load: [12], cores: 12 });
  assert(lightServer < 20 && saturatedServer > 80, "host load must scale with available threads");
  assert(await measureSwell({ last_input_at: +now }, 4) > handsOn);
  const recorded = await measureSwell({ last_input_at: +now }, 4);
  assert.equal(await measureSwell({ last_input_at: +now - 1200000 }, 4, 1200000), recorded,
    "a 20-minute-old snapshot retains its recorded workstation window");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const waves = () => page.locator("canvas").evaluate(canvas => {
    const band = document.createElement("canvas");
    band.width = canvas.width;
    band.height = Math.floor(canvas.height * .28);
    band.getContext("2d").drawImage(canvas, 0, band.height - canvas.height);
    return band.toDataURL();
  });
  const firstWave = await waves();
  await page.waitForTimeout(500);
  assert(firstWave !== await waves(), "the water must propagate between snapshots");
  full.now.services_up = 11;
  full.now.services_total = 12;
  full.tasks.items[0].due = "2026-12-10T13:15:00-08:00";
  full.hermes.active_runs = 2;
  payload = full;
  await page.goto("https://example.test/overview.html");
  await page.locator('canvas[data-state="working"]').waitFor();
  assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
  assert.equal(await page.locator("#source").textContent(), "Live");
  assert.equal(await page.locator("#brief-time").textContent(), "In 1h 30m");
  assert.equal(await page.locator("#urgency").textContent(), "Due in 45m");
  assert.equal(await page.locator("#service-count").getAttribute("data-tone"), "warn");
  const y = id => page.locator("#" + id).evaluate(el => el.getBoundingClientRect().top);
  assert.equal(await y("spotify"), await y("machine-panel"));
  assert.equal(await y("spotify"), await y("project-pulse"));
  assert(await y("spotify") > await y("school-panel"));
  assert(await page.evaluate(() => document.documentElement.scrollHeight === innerHeight));
  async function refresh(next, state) {
    payload = next;
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await page.locator('canvas[data-state="' + state + '"]').waitFor({ timeout: 3000 });
  }
  // The readout is visible over the trace and stays inside the field.
  const readout = await page.locator(".hermes-context").evaluate(el => {
    const box = el.getBoundingClientRect(), field = el.parentElement.getBoundingClientRect();
    return { width: box.width, inside: box.right <= field.right + 1 && box.bottom <= field.bottom + 1 };
  });
  assert(readout.width > 100 && readout.inside, "the Hermes readout should be visible inside the field");
  assert(await page.locator("#hermes-status").isVisible());
  assert.equal(await page.locator(".orbit-key").count(), 0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const degraded = await frame();
  payload = { ...full, now: { ...full.now, services_up: 12 } };
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await page.locator('#service-count[data-tone="cyan"]').waitFor();
  assert(degraded !== await frame(), "service recovery should change the field without a Hermes change");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  assert.equal(await page.locator("canvas").getAttribute("data-strips"), "2",
    "include recent machine samples, discard expired samples and deduplicate timestamps");
  const workingFrame = await frame();
  await refresh(null, "stale");
  const staleFrame = await frame();
  assert(staleFrame !== workingFrame, "lost telemetry must clear the live indicators");
  await page.waitForTimeout(200);
  assert(staleFrame === await frame(), "delayed telemetry should suspend animation");
  assert.equal(await page.locator("#brief-time").textContent(), "Delayed");
  await refresh({ ...full, hermes: { active_runs: 0, cron_failing_count: 1 } }, "attention");
  await page.emulateMedia({ reducedMotion: "reduce" });
  const warningFrame = await frame();
  assert(warningFrame !== staleFrame);
  await refresh({ ...full, hermes: { active_runs: 0, cron_failing_count: 0 },
    calendar: { events: [], week: [{ sort: "2026-12-11", time: "9:00 AM", summary: "Review" }] },
  }, "idle");
  assert(warningFrame !== await frame(), "state changes must repaint under reduced motion");
  assert.equal(await page.locator("#brief-time").textContent(), "Tomorrow 9:00 AM");
  await refresh({ ...snapshot, hermes: { active_runs: 1 } }, "working");
  assert.equal(await page.locator("canvas").getAttribute("data-strips"), "0",
    "switching to public clears private machine history");
  assert.equal(await page.locator("#brief-title").textContent(), "");
  assert(await page.locator("#urgency").isHidden());
  payload = { ...snapshot, generated_at: "2026-12-09T00:00:00Z" };
  await load("Stale");
  payload = null;
  await load("Offline");
  assert.deepEqual(errors, []);
  console.log("Life dashboard smoke checks passed");
} finally {
  await browser.close();
}
