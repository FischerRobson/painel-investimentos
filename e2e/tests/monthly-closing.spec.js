// Monthly closing (fake data from demo mode): lives inside the Budget, at /orcamento/YYYY-MM/fechamento
import { test, expect, go } from "./base.js";

const panel = (page, title) => page.locator(".panel").filter({ has: page.getByRole("heading", { name: title, exact: true }) });
const currentMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };

test("Closing: /fechamento leads to the month inside the Budget, splits contributions from returns and shows the budget", async ({ page }) => {
  await go(page, "/fechamento");
  await expect(page).toHaveURL(/\/orcamento\/\d{4}-\d{2}\/fechamento$/);
  const netWorth = panel(page, "Patrimônio investido");
  for (const t of ["Aportes líquidos", "Valorização", "Proventos"]) await expect(netWorth.getByText(t, { exact: true })).toBeVisible();
  await expect(netWorth.getByText("Rentabilidade sem aportes")).toBeVisible();
  await expect(panel(page, "Aportes, valorização e proventos").locator("canvas")).toBeVisible();
  await expect(panel(page, "Quem puxou o resultado").getByRole("heading", { name: "Maiores ganhos" })).toBeVisible();
  await expect(panel(page, "Renda e gastos").getByText("Gastos por área")).toBeVisible();
  await expect(panel(page, "Destaques")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("Closing: no month switching; warns when partial and when there are no snapshots", async ({ page }) => {
  await go(page, `/orcamento/${currentMonth()}/fechamento`);
  await expect(page.getByText("os números são parciais")).toBeVisible();
  await expect(page.getByRole("button", { name: "Próximo mês" })).toHaveCount(0);
  await go(page, "/orcamento/2020-01/fechamento");
  await expect(page.getByRole("heading", { name: "Fechamento de Janeiro de 2020" })).toBeVisible();
  await expect(page.getByText("Sem fotos suficientes para este mês")).toBeVisible();
});

test("Closing: an invalid or future month goes back to the Budget", async ({ page }) => {
  await go(page, "/orcamento/2020-13/fechamento");
  await expect(page).toHaveURL(/\/orcamento$/);
  await go(page, "/orcamento/2999-01/fechamento");
  await expect(page).toHaveURL(/\/orcamento$/);
});

test("Closing: the Budget links to the open month's closing", async ({ page }) => {
  await go(page, `/orcamento#2020-01`);
  await page.getByRole("link", { name: "Ver o fechamento do mês" }).click();
  await expect(page).toHaveURL(/\/orcamento\/2020-01\/fechamento$/);
});

test("Closing: reprocessing positions is disabled in the demo", async ({ page }) => {
  await go(page, `/orcamento/${currentMonth()}/fechamento`);
  await expect(page.getByRole("button", { name: "Reprocessar posições" })).toBeDisabled();
});
