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
  page.on("pageerror", error => errors.push(error.message));
  await page.clock.setFixedTime(now);
  let payload = snapshot;
  await page.route("**/*", route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/dashboard") return route.fulfill({ body: html, contentType: "text/html" });
    if (path === "/dashboard/data" && payload) return route.fulfill({ json: payload });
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

  await load("Public");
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
      sampled_at: +now, last_input_at: +now, unlocked: true, cpu_pct: 20, gpu_pct: 40, memory_pct: 35,
    }] }] },
  };
  await load("Snapshot");
  assert.equal(await page.locator("#focus-track i").evaluate(el => el.style.width), "50%");
  assert(await page.locator("#signin").isHidden());
  payload = { ...snapshot, generated_at: "2026-12-09T00:00:00Z" };
  await load("Stale");
  payload = null;
  await load("Offline");
  assert.deepEqual(errors, []);
  console.log("Life dashboard smoke checks passed");
} finally {
  await browser.close();
}
