import { readdirSync } from "node:fs";
import { expect, test } from "@playwright/test";

const caseStudyCount = readdirSync("src/content/projects").filter((name) => name.endsWith(".md")).length;

test.describe("projects", () => {
  test("index lists the case studies", async ({ page }) => {
    const response = await page.goto("/projects");

    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: "Projects" })).toBeVisible();

    const cards = page.locator('a.project-card-hit[href^="/projects/"]');
    await expect(cards.first()).toBeVisible();

    // every Markdown case study must surface on the index
    await expect(cards).toHaveCount(caseStudyCount);

    const hrefs = await cards.evaluateAll((links) => links.map((link) => link.getAttribute("href")));
    expect(new Set(hrefs).size).toBe(hrefs.length);
    expect(hrefs.every((href) => Boolean(href && /^\/projects\/[a-z0-9-]+$/.test(href)))).toBe(true);
  });

  test("a project detail opens from the index and renders its article", async ({ page }) => {
    await page.goto("/projects");
    const firstCard = page.locator('a.project-card-hit[href^="/projects/"]').first();
    const href = await firstCard.getAttribute("href");
    expect(href).toBeTruthy();

    await firstCard.click();

    await expect(page).toHaveURL(new RegExp(`${href}$`));
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).not.toHaveText("Projects");
    await expect(page.getByRole("link", { name: /All projects/ })).toBeVisible();

    const article = page.locator("article.article-body");
    await expect(article).toBeVisible();
    expect((await article.innerText()).trim().length).toBeGreaterThan(200);
  });

  test("a project detail deep link loads through the SPA fallback", async ({ page }) => {
    const response = await page.goto("/projects/hermes-agent");

    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: "Hermes Agent" })).toBeVisible();
    await expect(page.locator("article.article-body")).toContainText(/Hermes/i);
    await expect(page).toHaveTitle(/Hermes Agent/);
  });
});
