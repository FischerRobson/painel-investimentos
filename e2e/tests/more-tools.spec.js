// Rent × Finance, Monte Carlo and rebalancing by selling (fake data from demo mode)
import { test, expect, go } from "./base.js";

const noHorizontalScroll = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test("Rent × Finance: the result changes with the rent", async ({ page }) => {
  await go(page, "/ferramentas#moradia");
  await expect(page.getByText("CET do financiamento")).toBeVisible();
  await expect(page.getByText("em reais de hoje")).toBeVisible();
  const rent = page.getByLabel("Aluguel de um imóvel igual (R$/mês)");
  await rent.fill("500");
  await rent.press("Tab");
  await expect(page.getByText("alugar e investir deixa você com")).toBeVisible();
  await expect(page.getByText("o aluguel está barato")).toBeVisible();
  await rent.fill("15000");
  await rent.press("Tab");
  await expect(page.getByText(/comprar deixa você com/)).toBeVisible();
  await page.getByLabel("Tabela").selectOption("price");
  expect(await noHorizontalScroll(page)).toBe(true);
});

test("Monte Carlo: three investments, assumptions and chart", async ({ page }) => {
  await go(page, "/ferramentas#monte-carlo");
  const table = page.getByRole("table");
  for (const name of ["Pós-fixado (CDI)", "IPCA+", "Prefixado"]) await expect(table.getByRole("cell", { name, exact: true })).toBeVisible();
  const before = await table.innerText();
  const rate = page.getByLabel("Prefixado (% a.a.)");
  await rate.fill("18");
  await rate.press("Tab");
  await expect.poll(() => table.innerText()).not.toBe(before);
  await page.getByText("Premissas de inflação e juros").click();
  await expect(page.getByLabel("Variação do juro real (p.p.)")).toBeVisible();
  await page.getByRole("group", { name: "Investimento no gráfico" }).getByRole("button", { name: "IPCA+" }).click();
  await expect(page.getByLabel("Faixa de resultados ao longo dos anos")).toBeVisible();
  expect(await noHorizontalScroll(page)).toBe(true);
});

test("Health: rebalancing proposes sales according to the tolerance", async ({ page }) => {
  await go(page, "/saude");
  const panel = page.locator(".panel").filter({ has: page.getByRole("heading", { name: "Rebalancear vendendo" }) });
  const tolerance = panel.getByLabel(/Tolerância/);
  await tolerance.fill("0");
  await expect(panel.getByRole("heading", { name: "1. Vender" })).toBeVisible();
  await expect(panel.getByText("IR a pagar (DARF ou declaração)")).toBeVisible();
  await tolerance.fill("50");
  await expect(panel.getByText(/Nada a vender/)).toBeVisible();
  expect(await noHorizontalScroll(page)).toBe(true);
});
