import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

test("edits the home instrument and renders its score in the studio", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/api/spotify", route => route.fulfill({ json: { configured: false, state: "idle", isPlaying: false } }));
  await page.goto("/");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.getByRole("button", { name: /^Step 2,/ }).click();
  const pad = page.locator("main .xy-tone-pad");
  await expect(page.locator("main .xy-display")).toHaveAttribute("data-dimension", "3d");
  await pad.press("ArrowLeft");
  await pad.press("Enter");
  await page.getByRole("link", { name: "Open studio" }).click();
  await expect(page.getByRole("slider", { name: "Harmonic", exact: true })).toHaveValue("734");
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
  await button("Stereo file").click();
  await page.getByLabel("Stereo recording").setInputFiles({ name: "scope.wav", mimeType: "audio/wav", buffer: bytes });
  await button("Play").click();
  await expect(button("Pause")).toBeVisible();
  await button("Stop").click();
  await button("Generator").click();
  await page.reload();
  await expect(button("Previous bar")).toBeEnabled();
  await expect(page.getByRole("button", { name: "Step 2, A2, Harmonics" })).toBeVisible();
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

test("a drag writes one bar and both animated modes work with spin at zero", async ({ page }) => {
  await page.goto("/renderer");
  const pad = page.locator("main .xy-tone-pad");
  await expect(page.locator("main .oscilloscope-grid")).not.toBeEmpty();
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Sweep bar").click();
  await pad.scrollIntoViewIfNeeded();
  const box = (await pad.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.16, box.y + box.height * 0.8);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.1, { steps: 9 });
  await page.mouse.up();
  await expect(button("Sweep bar")).toHaveAttribute("aria-pressed", "false");
  const pads = page.locator("main .xy-steps button span");
  const names = await pads.allTextContents();
  expect(new Set(names).size).toBeGreaterThan(1);
  await page.getByRole("slider", { name: "Spin", exact: true }).fill("0");
  const frame = () => page.locator("main .xy-display canvas").evaluate((c: HTMLCanvasElement) => c.toDataURL());
  for (const name of ["Glitch", "Particles"]) {
    await button(name).click();
    const before = await frame();
    await expect.poll(frame).not.toBe(before);
    await button("Pause animation").click();
    const frozen = await frame();
    await page.waitForTimeout(170);
    expect(await frame()).toBe(frozen);
    await button("Run animation").click();
  }
});
