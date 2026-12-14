// Position (fake data from demo mode; fixed quotes in base.js)
import { test, expect, go } from "./base.js";

test("Position: lists the assets, draws the timeline and shows the net worth evolution", async ({ page }) => {
  await go(page, "/posicao");
  const assets = page.getByRole("group", { name: "Ativos" });
  await expect(assets.getByRole("button").first()).toBeVisible();
  await assets.getByRole("button").first().click();
  await expect(page.locator("canvas[aria-label^='Posição de']")).toBeVisible();
  await expect(page.getByRole("button", { name: "Desde o início" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Evolução do patrimônio" })).toBeVisible();
});

test("Position: switches period and asset without reloading", async ({ page }) => {
  await go(page, "/posicao");
  const assets = page.getByRole("group", { name: "Ativos" });
  await assets.getByRole("button").first().click();
  await page.getByRole("button", { name: "3 meses" }).click();
  await expect(page.getByRole("button", { name: "3 meses" })).toHaveAttribute("aria-pressed", "true");
  await assets.getByRole("button").nth(1).click();
  await expect(assets.getByRole("button").nth(1)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("canvas[aria-label^='Posição de']")).toBeVisible();
});
