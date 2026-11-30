import { expect, test } from "@playwright/test";

test.describe("home page", () => {
  test("loads and shows the name", async ({ page }) => {
    const response = await page.goto("/");

    expect(response?.status()).toBe(200);
    await expect(page).toHaveTitle(/Ayush Madhukar/);
    await expect(page.getByRole("heading", { level: 1, name: "Ayush Madhukar" })).toBeVisible();
    await expect(page.locator("#main-content")).toBeVisible();
    await expect(page.locator("header.site-header")).toBeVisible();
  });

  test("reports no console errors", async ({ page }) => {
    const consoleErrors: string[] = [];

    // /api/spotify is a Vercel function; the static preview used by the e2e
    // webServer has no such endpoint, so stub the documented response shape to
    // exercise the real home page without a preview-only 404 console error.
    await page.route("**/api/spotify", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ configured: false, state: "idle", isPlaying: false }),
      }),
    );

    page.on("console", (message) => {
      if (message.type() === "error") {
        consoleErrors.push(message.text());
      }
    });
    page.on("pageerror", (error) => {
      consoleErrors.push(`pageerror: ${error.message}`);
    });

    await page.goto("/", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { level: 1, name: "Ayush Madhukar" })).toBeVisible();

    // Give the playback poll and the oscilloscope a beat to surface any runtime errors.
    await page.waitForTimeout(1_000);

    expect(consoleErrors).toEqual([]);
  });
});
