// Posição (dados fictícios do modo demonstração; cotações fixas em base.js)
import { test, expect, ir } from "./base.js";

test("Posição: lista os ativos, desenha a linha do tempo e traz a evolução do patrimônio", async ({ page }) => {
  await ir(page, "/posicao");
  const ativos = page.getByRole("group", { name: "Ativos" });
  await expect(ativos.getByRole("button").first()).toBeVisible();
  await ativos.getByRole("button").first().click();
  await expect(page.locator("canvas[aria-label^='Posição de']")).toBeVisible();
  await expect(page.getByRole("button", { name: "Desde o início" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Evolução do patrimônio" })).toBeVisible();
});

test("Posição: troca de período e de ativo sem recarregar", async ({ page }) => {
  await ir(page, "/posicao");
  const ativos = page.getByRole("group", { name: "Ativos" });
  await ativos.getByRole("button").first().click();
  await page.getByRole("button", { name: "3 meses" }).click();
  await expect(page.getByRole("button", { name: "3 meses" })).toHaveAttribute("aria-pressed", "true");
  await ativos.getByRole("button").nth(1).click();
  await expect(ativos.getByRole("button").nth(1)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("canvas[aria-label^='Posição de']")).toBeVisible();
});
