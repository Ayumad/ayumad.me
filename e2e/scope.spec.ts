import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

test("edits the home instrument and renders its score in the studio", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/api/spotify", route => route.fulfill({ json: { configured: false, state: "idle", isPlaying: false } }));
  await page.goto("/");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.getByRole("button", { name: /^Step 2,/ }).click();
  await page.getByLabel("Shape", { exact: true }).selectOption("lissajous");
  await page.getByRole("link", { name: "Open studio" }).click();
  await expect(page.getByLabel("Shape", { exact: true })).toHaveValue("lissajous");
  await page.getByLabel("Note", { exact: true }).selectOption("45");
  await button("Hear note").click();
  await button("Duplicate").click();
  await button("Rest").click();
  await button("Undo").click();
  await expect(button("Rest")).toHaveAttribute("aria-pressed", "false");
  await button("Play").click();
  await expect(button("Pause")).toBeVisible();
  await button("Pause").click();
  await button("Resume").click();
  await button("Stop").click();
  for (const mode of ["Dither", "Glitch", "Particles", "CRT+", "ASCII"]) {
    await button(mode).click();
    await expect(button(mode)).toHaveAttribute("aria-pressed", "true");
  }
  const file = page.waitForEvent("download");
  await button("Render WAV").click();
  const bytes = await readFile(await (await file).path());
  expect(bytes.toString("ascii", 0, 4)).toBe("RIFF");
  expect(bytes.readUInt16LE(22)).toBe(2);
  expect(bytes.readUInt32LE(24)).toBe(48_000);
  expect(bytes.length).toBe(44 + 48_000 * 5 * 4);
  expect(bytes.subarray(44).some(value => value !== 0)).toBe(true);
  await page.reload();
  await expect(button("Previous bar")).toBeEnabled();
  await expect(page.getByRole("button", { name: "Step 2, A2, Lissajous" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("keeps the initial markup stable with reduced motion", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/renderer");
  const grid = page.locator("main .oscilloscope-grid");
  await expect(grid).not.toBeEmpty();
  const frame = await grid.textContent();
  await expect(page.getByRole("button", { name: "Pause animation" })).toBeHidden();
  await page.waitForTimeout(150);
  expect(await grid.textContent()).toBe(frame);
  expect(errors).toEqual([]);
});
