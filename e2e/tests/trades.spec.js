// Trades: average price, entries, income tax, dividends and the tax return. Fixed demo-mode data
// (DemoDataService: 2025 buys, a PETR4 day trade in March 2026, sales of ITSA4 and HGLG11 in 2026).
import { test, expect, go } from "./base.js";

const panel = (page, title) => page.locator(".panel").filter({ has: page.getByRole("heading", { name: title, exact: true }) });
const row = (loc, text) => loc.getByRole("row").filter({ hasText: text });

test("positions with average price, cost and realized profit", async ({ page }) => {
  await go(page, "/operacoes");
  await expect(page).toHaveTitle("Operações · Meus Investimentos");
  const pos = panel(page, "Posições e preço médio");
  // ITSA4: 300 at 9.20 (+1.50) and 200 at 10.10 (+1.00) → average price 9.565; sold 100 at 11.40 (−1.00)
  await expect(row(pos, "ITSA4")).toContainText("400");
  await expect(row(pos, "ITSA4")).toContainText("R$ 9,57");
  await expect(row(pos, "ITSA4")).toContainText("R$ 182,50"); // 1139 − 956.50
  await expect(row(pos, "AAPL")).toContainText("Exterior");
  // header + 14 equity + 4 fixed-income investments + 2 currency buys
  await expect(panel(page, "Histórico de operações").getByRole("row")).toHaveCount(21);
});

test("tax: a day trade generates a DARF and a small FII sale carries over", async ({ page }) => {
  await go(page, "/operacoes");
  const tax = panel(page, "Imposto de renda");
  await tax.getByLabel("Ano do imposto").selectOption("2026");
  // PETR4 on Mar 4: profit 98 → 20% = 19.60 − 0.98 withheld
  await expect(row(tax, "Março")).toContainText("R$ 18,62");
  await expect(row(tax, "Março")).toContainText("30/04/2026");
  await expect(row(tax, "Junho")).toContainText("isento");
  await expect(row(tax, "Agosto")).toContainText("acumula");
});

test("buy by typing the ticker; sell by picking from the portfolio, never more than held", async ({ page }) => {
  await go(page, "/operacoes");
  const buy = page.getByRole("form", { name: /Compra de ações/ });
  await buy.getByLabel("Ativo").fill("BBAS3");
  await buy.getByLabel("Quantidade").fill("10");
  await buy.getByLabel("Preço").fill("25");
  await buy.getByLabel("Taxas (R$)").fill("1");
  await buy.getByRole("button", { name: "Lançar" }).click();
  await expect(row(panel(page, "Posições e preço médio"), "BBAS3")).toContainText("R$ 25,10"); // (250 + 1) ÷ 10

  await page.getByRole("group", { name: "Operação" }).getByRole("button", { name: "Venda" }).click();
  const sell = page.getByRole("form", { name: /Venda de ações/ });
  await sell.getByLabel("Ativo").selectOption("BBAS3");
  await expect(sell).toContainText("você tem 10");
  await sell.getByLabel("Quantidade").fill("15");
  await expect(page.getByText(/você tinha 10 de BBAS3/)).toBeVisible();
  await expect(sell.getByRole("button", { name: "Lançar" })).toBeDisabled();
  await sell.getByRole("button", { name: "Tudo" }).click();
  await expect(sell.getByLabel("Quantidade")).toHaveValue("10");
  await sell.getByLabel("Preço").fill("26");
  await sell.getByRole("button", { name: "Lançar" }).click();
  await expect(row(panel(page, "Histórico de operações"), "BBAS3").filter({ hasText: /Venda/ })).toContainText("R$ 260,00");

  // crypto: selling only offers the coins you hold
  await page.getByRole("group", { name: "Classe do ativo" }).getByRole("button", { name: "Cripto" }).click();
  await page.getByRole("group", { name: "Operação" }).getByRole("button", { name: "Venda" }).click();
  const options = await page.getByRole("form", { name: /Venda de cripto/ }).getByLabel("Ativo").locator("option").allTextContents();
  expect(options.map(o => o.split(" ")[0]).sort()).toEqual(["BTC", "ETH"]);
});

test("reversal: the trade stays in the history, leaves the totals and comes back filled in to be fixed", async ({ page }) => {
  await go(page, "/operacoes");
  const history = panel(page, "Histórico de operações");
  // HGLG11: bought 40 and sold 10 on 2026-08-20
  await expect(row(panel(page, "Posições e preço médio"), "HGLG11")).toContainText("30");
  const sale = row(history, "HGLG11").filter({ hasText: /Venda/ });
  await expect(sale).toContainText("R$ 1.649,00"); // 10 × 165 − 1
  await expect(history.getByRole("button", { name: /Remover|Editar/ })).toHaveCount(0);
  page.once("dialog", d => d.accept("quantidade errada"));
  await sale.getByRole("button", { name: /^Estornar/ }).click();
  await expect(sale).toContainText("estornada");
  await expect(sale.getByRole("button", { name: /^Estornar/ })).toHaveCount(0);
  await expect(row(history, /Estorno/).filter({ hasText: "HGLG11" })).toContainText("quantidade errada");
  await expect(row(panel(page, "Posições e preço médio"), "HGLG11")).toContainText("40");
  await expect(page.getByRole("heading", { name: "Lançar de novo, corrigida" })).toBeVisible();
  const form = page.getByRole("form", { name: /Venda de ações/ });
  await expect(form.getByLabel("Ativo")).toHaveValue("HGLG11");
  await expect(form.getByLabel("Quantidade")).toHaveValue("10");
  await expect(page.getByRole("group", { name: "Operação" }).getByRole("button", { name: "Venda" })).toHaveAttribute("aria-pressed", "true");
});

test("dividends: yearly totals and a new entry", async ({ page }) => {
  await go(page, "/operacoes");
  const p = panel(page, "Proventos recebidos");
  await p.getByLabel("Ano dos proventos").selectOption("2026");
  await expect(p.locator(".tile").first()).toContainText("R$ 276,90"); // 48 + 96 + 44 + 30.40 + 25.50 + 33
  const form = p.locator("form");
  await form.getByLabel("Ativo").fill("WEGE3");
  await form.getByLabel("Valor recebido (R$)").fill("12.5");
  await form.getByRole("button", { name: "Lançar" }).click();
  await expect(p.locator(".tile").first()).toContainText("R$ 289,40");
});

test("tax return: assets at cost and income", async ({ page }) => {
  await go(page, "/operacoes");
  const d = panel(page, "Declaração do imposto de renda");
  await d.getByLabel("Ano-calendário").selectOption("2025");
  await expect(row(d, "ITSA4")).toContainText("R$ 4.782,50"); // cost on 2025-12-31
  await expect(row(d, "HGLG11").first()).toContainText("07 – Fundos");
  await expect(row(d, "BTC")).toContainText("01 – Bitcoin");
  await expect(d).toContainText("Lucros e dividendos recebidos");
});

test("Position shows the return excluding contributions", async ({ page }) => {
  await go(page, "/posicao");
  const evolution = panel(page, "Evolução do patrimônio");
  await expect(evolution.locator(".tile").filter({ hasText: "Rentabilidade sem aportes" })).toContainText(/[+−-]?[\d,]+%/);
});
