import { expect, test } from "@playwright/test";

test.describe("routing", () => {
  test("unknown route renders the app shell and its not-found page", async ({ page, request }) => {
    const path = "/definitely-not-a-real-route-12345";

    const response = await request.get(path);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"] ?? "").toContain("text/html");
    const body = await response.text();
    expect(body).toContain('id="root"');

    await page.goto(path);
    await expect(page.locator("header.site-header")).toBeVisible();
    await expect(page.locator("footer.site-footer")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "Not found" })).toBeVisible();
    await expect(page).toHaveTitle(/not found.*Ayumad\.me/i);
  });

  test("nested unknown routes also fall back to the app shell", async ({ page }) => {
    const response = await page.goto("/projects/not-a-real-project/nested");

    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: "Not found" })).toBeVisible();
    await expect(page.locator("header.site-header")).toBeVisible();
  });
});
