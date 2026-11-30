import { expect, test } from "@playwright/test";

test.describe("journal", () => {
  test("renders the journal index with its calendar and entries", async ({ page }) => {
    const response = await page.goto("/journal");

    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: "Journal" })).toBeVisible();
    await expect(page.locator(".journal-calendar, .journal-intro").first()).toBeVisible();

    const entries = page.locator(".writeup-row");
    await expect(entries.first()).toBeVisible();
    expect(await entries.count()).toBeGreaterThan(0);
  });

  test("opens a journal entry", async ({ page }) => {
    await page.goto("/journal");

    const firstEntry = page.locator(".writeup-row a.writeup-link").first();
    await expect(firstEntry).toBeVisible();
    const title = (await firstEntry.locator("h2").innerText()).trim();
    await firstEntry.click();

    await expect(page).toHaveURL(/\/journal\/[a-z0-9-]+$/);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect(page.getByRole("link", { name: /All journal entries/ })).toBeVisible();

    const article = page.locator("article.article-body");
    await expect(article).toBeVisible();
    expect((await article.innerText()).trim().length).toBeGreaterThan(100);
  });
});
