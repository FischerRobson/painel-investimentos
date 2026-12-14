import { test, expect, go } from "./base.js";

const TOOLS = [
  ["carteira-mercado", "Carteira × CDI, Ibovespa e IFIX"],
  ["renda-fixa", "Projeção da renda fixa"],
  ["aportes", "Simulador de aportes"],
  ["ipca-pre", "IPCA+ × Prefixado"],
  ["termometro", "Termômetro econômico"],
  ["comparador", "Comparador de renda fixa"],
  ["marcacao", "Marcação a mercado"],
  ["analisador", "Analisador de ações e FIIs"],
  ["planejador", "Planejador de metas"],
  ["moradia", "Alugar × Financiar"],
  ["monte-carlo", "Monte Carlo"],
];

test.describe("app", () => {
  test("the hub lists the tools and each card opens its own", async ({ page }) => {
    await go(page, "/ferramentas");
    for (const [id, name] of TOOLS) {
      await page.getByRole("link").filter({ has: page.getByRole("heading", { name, exact: true }) }).click();
      await expect(page).toHaveURL(new RegExp(`#${id}$`));
      await expect(page).toHaveTitle(`${name} · Meus Investimentos`);
      await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
      await page.getByRole("link", { name: "← Ferramentas" }).click();
      await expect(page).toHaveTitle("Ferramentas · Meus Investimentos");
    }
  });

  test("IPCA+ × Prefixado: break-even inflation and tie", async ({ page }) => {
    await go(page, "/ferramentas#ipca-pre");
    await page.getByLabel("Valor investido (R$)").fill("10000");
    await page.getByLabel("Prazo até o vencimento (anos)").fill("5");
    await page.getByLabel("Prefixado (% a.a.)").fill("12");
    await page.getByLabel("IPCA+: juro real (% a.a.)").fill("6");
    // (1.12 / 1.06) − 1 = 5.66%
    await expect(page.getByText("5,66% a.a.")).toBeVisible();
    await page.getByRole("button", { name: "Inflação de equilíbrio" }).click();
    await expect(page.getByText("os dois rendem o mesmo")).toBeVisible();
  });

  // The forms recalculate on "change" (when leaving the field), hence the Tab after each fill.
  const fill = async (page, label, value) => {
    await page.getByLabel(label).fill(value);
    await page.getByLabel(label).press("Tab");
  };

  test("the contribution simulator recalculates when the contribution changes", async ({ page }) => {
    await go(page, "/ferramentas#aportes");
    await fill(page, "Valor inicial (R$)", "0");
    await fill(page, "Aporte mensal (R$)", "1000");
    await expect(page.getByText("aportado R$ 120.000,00", { exact: false }).first()).toBeVisible();
    await fill(page, "Aporte mensal (R$)", "2000");
    await expect(page.getByText("aportado R$ 240.000,00", { exact: false }).first()).toBeVisible();
  });

  test("the Thermometer shows the Central Bank numbers", async ({ page }) => {
    await go(page, "/ferramentas#termometro");
    await expect(page.getByText("IPCA em 12 meses").first()).toBeVisible();
    await expect(page.getByText("4,63%").first()).toBeVisible();
    await expect(page.getByText("13,75% a.a.").first()).toBeVisible();
  });

  test("the comparator lists the products with the Focus scenario", async ({ page }) => {
    await go(page, "/ferramentas#comparador");
    await expect(page.getByLabel("Cenário de juros e inflação")).toBeVisible();
    await expect(page.getByRole("table").first()).toBeVisible();
  });

  test("mark to market uses a bond from the portfolio", async ({ page }) => {
    await go(page, "/ferramentas#marcacao");
    await page.getByRole("button", { name: "Usar este título" }).click();
    await expect(page.getByLabel("Quantidade de títulos")).not.toHaveValue("");
    await expect(page.getByText(/Vender hoje/i).first()).toBeVisible();
  });

  // Tesouro Direto: fixed snapshot from 2026-11-19 (fixtures/treasury.json)
  test("mark to market uses the Tesouro redemption rate for a Tesouro bond", async ({ page }) => {
    await go(page, "/ferramentas#marcacao");
    await page.getByRole("button", { name: "Usar este título" }).click(); // demo: Tesouro IPCA+ 2032 (2032-08-15)
    await expect(page.getByText("resgate do Tesouro IPCA+ 2032 em 19/11/2026 (7,94%)")).toBeVisible();
    await expect(page.getByLabel("Taxa de mercado hoje (IPCA + % a.a.)")).toHaveValue("7.94");
    await page.getByRole("button", { name: "Taxa de mercado = contratada" }).click();
    await page.getByRole("button", { name: "Taxa do Tesouro hoje (7,94%)" }).click();
    await expect(page.getByLabel("Taxa de mercado hoje (IPCA + % a.a.)")).toHaveValue("7.94");
  });

  test("IPCA+ × Prefixado and the comparator pull the Tesouro rates", async ({ page }) => {
    await go(page, "/ferramentas#ipca-pre");
    await page.getByLabel("Prefixado (% a.a.)").fill("1");
    await page.getByLabel("IPCA+: juro real (% a.a.)").fill("1");
    await page.getByRole("button", { name: "Taxas do Tesouro hoje" }).click();
    await expect(page.getByText(/Taxas do Tesouro Direto em 19\/11\/2026: Tesouro Prefixado \d{4} e Tesouro IPCA\+ \d{4}/)).toBeVisible();
    await expect(page.getByLabel("Prefixado (% a.a.)")).toHaveValue(/^1[345]\.\d+$/);

    await go(page, "/ferramentas#comparador");
    await page.getByRole("button", { name: "Taxas do Tesouro (19/11/2026)" }).click();
    await expect(page.getByText(/Taxas de compra do Tesouro Direto em 19\/11\/2026/)).toBeVisible();
  });

  test("the analyzer scores the tickers", async ({ page }) => {
    await go(page, "/ferramentas#analisador");
    await page.getByLabel(/^Tickers/).fill("BBDC4, KNRI11");
    await page.getByRole("button", { name: "Analisar" }).click();
    const table = page.getByRole("table").first();
    await expect(table.getByRole("cell", { name: "BBDC4" })).toBeVisible();
    await expect(table.getByRole("cell", { name: "KNRI11" })).toBeVisible();
  });

  test("the goal planner compares with the budget", async ({ page }) => {
    await go(page, "/ferramentas#planejador");
    await fill(page, "Valor da meta (R$)", "30000");
    await fill(page, "Prazo (meses)", "24");
    const contribution = page.getByText("Aporte mensal necessário").locator("xpath=following-sibling::*[1]");
    await expect(contribution).toHaveText(/^R\$ [\d.]+,\d\d$/);
    const before = await contribution.innerText();
    await fill(page, "Prazo (meses)", "12");
    await expect(contribution).not.toHaveText(before);
    await expect(page.getByText("Sobra do orçamento", { exact: true })).toBeVisible();
  });
});
