// Portfolio: totals, split, tables, forms, comparison and backup. Values come from the fixed demo-mode data
// (DemoDataService).
import { test, expect, go } from "./base.js";

const section = (page, title) => page.locator("details.acc").filter({ has: page.locator("summary", { hasText: title }) });
const row = (page, text) => page.getByRole("row").filter({ hasText: text });
// the portfolio sections start closed
const open = (page, title) => section(page, title).locator("summary").click();

test.describe("app", () => {
  test("Portfolio: totals, split, tables and history", async ({ page }) => {
    await go(page, "/carteira");
    await expect(page).toHaveTitle("Carteira · Meus Investimentos");
    await expect(page.getByRole("heading", { name: "Minha carteira" })).toBeVisible();
    await expect(page.locator(".tile").filter({ has: page.locator(".k", { hasText: /^Patrimônio total$/ }) })).toContainText(/R\$ [\d.]+,\d\d/);
    await expect(page.locator(".pl-row")).toHaveCount(4); // equities, fixed income, crypto and currencies
    await expect(page.locator(".pie-box canvas")).toBeVisible();
    await expect(section(page, "Ações, FIIs e cripto")).toContainText("8 ativos");
    await expect(section(page, "Renda fixa")).toContainText("4 títulos");
    await open(page, "Renda fixa");
    await expect(row(page, "CDB Banco Exemplo")).toContainText("105% do CDI");
    await expect(row(page, "LCI Banco Fictício")).toContainText("isento");
    await expect(section(page, "Bens")).toContainText("fora dos investimentos");
    await expect(page.locator("header").getByText(/^Atualizado às \d\d:\d\d$/)).toBeVisible();
  });

  test("Portfolio: hovering a category shows its assets", async ({ page, isMobile }) => {
    test.skip(isMobile, "no mouse on mobile");
    await go(page, "/carteira");
    await page.locator(".pl-row").filter({ hasText: "Renda fixa" }).hover();
    const tip = page.locator("#bk-tip");
    await expect(tip).toBeVisible();
    await expect(tip).toContainText("valores líquidos de IR");
    await expect(tip).toContainText("Tesouro IPCA+ 2032");
    await page.getByRole("heading", { name: "Minha carteira" }).hover();
    await expect(tip).toBeHidden();
  });

  test("Portfolio: nothing is added by hand; the quantity opens the sale in Trades", async ({ page }) => {
    await go(page, "/carteira");
    await open(page, "Ações, FIIs e cripto");
    await expect(row(page, "ITSA4")).toBeVisible();
    await expect(page.getByPlaceholder(/^Ticker/)).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Adicionar" })).toHaveCount(0);
    await expect(row(page, "ITSA4").getByRole("button", { name: /Remover/ })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Lançar operação" })).toHaveAttribute("href", "/operacoes");

    await row(page, "ITSA4").getByRole("link", { name: "400" }).click();
    await expect(page).toHaveURL(/\/operacoes\?classe=rv&mov=saida&ativo=ITSA4/);
    const sale = page.getByRole("form", { name: /Venda de ações/ });
    await expect(sale.getByLabel("Ativo")).toHaveValue("ITSA4");
    await expect(sale).toContainText("você tem 400");
  });

  test("Portfolio: fixed income comes in and out through Trades (investment and redemption)", async ({ page }) => {
    await go(page, "/operacoes");
    await page.getByRole("group", { name: "Classe do ativo" }).getByRole("button", { name: "Renda fixa" }).click();
    const inv = page.getByRole("form", { name: "Aplicação em renda fixa" });
    await inv.getByPlaceholder("Ex.: CDB Banco Inter").fill("CDB Teste");
    await inv.getByLabel("Tipo do título").selectOption("LCA");
    await expect(inv.getByLabel("Isento de IR")).toBeChecked();
    await inv.getByPlaceholder("Ex.: 110").fill("95");
    await inv.getByLabel(/^Valor aplicado/).fill("1000");
    await inv.getByLabel("Data da aplicação").fill("2026-01-02");
    await inv.getByRole("button", { name: "Aplicar", exact: true }).click();
    await expect(page.getByRole("row").filter({ hasText: /Aplicação/ }).filter({ hasText: "CDB Teste" })).toContainText("R$ 1.000,00");

    await page.getByRole("navigation", { name: "Páginas" }).getByRole("link", { name: "Carteira" }).click();
    await expect(section(page, "Renda fixa")).toContainText("5 títulos");
    await open(page, "Renda fixa"); // stays open on later visits
    await expect(row(page, "CDB Teste")).toContainText("95% do CDI");
    await expect(row(page, "CDB Banco Exemplo").getByRole("button", { name: /Editar|Remover/ })).toHaveCount(0);

    // Redeem leads to Trades with the bond already picked
    await page.getByRole("link", { name: "Resgatar CDB Banco Exemplo" }).click();
    const redemption = page.getByRole("form", { name: "Resgate de renda fixa" });
    await expect(redemption.getByRole("combobox")).toHaveValue("demo-cdb");
    await expect(redemption.getByLabel(/^Valor presente/)).not.toHaveValue(""); // comes from the curve
    await redemption.getByLabel(/^Valor recebido/).fill("16000");
    await redemption.getByRole("button", { name: "Resgatar", exact: true }).click();
    await expect(page.getByRole("row").filter({ hasText: /Resgate/ }).filter({ hasText: "CDB Banco Exemplo" })).toContainText("R$ 16.000,00");

    await page.getByRole("navigation", { name: "Páginas" }).getByRole("link", { name: "Carteira" }).click();
    await expect(section(page, "Renda fixa")).toContainText("4 títulos");
    await expect(row(page, "CDB Banco Exemplo")).toHaveCount(0);
  });

  test("Portfolio: sections start closed, even with the old value saved, and remember what you opened", async ({ page }) => {
    await page.addInitScript(() => { for (const k of ["rv", "rf", "fx", "bens"]) localStorage.setItem("acc_" + k, "1"); });
    await go(page, "/carteira");
    for (const t of ["Ações, FIIs e cripto", "Renda fixa", "Moedas", "Bens"]) await expect(section(page, t)).not.toHaveAttribute("open");
    await open(page, "Renda fixa");
    await expect(row(page, "CDB Banco Exemplo")).toBeVisible();
    await page.reload();
    await expect(section(page, "Renda fixa")).toHaveAttribute("open", "");
    await expect(section(page, "Bens")).not.toHaveAttribute("open");
  });

  test("Portfolio: chart with every asset and the total-invested baseline", async ({ page }) => {
    await go(page, "/carteira");
    const g = page.locator(".panel").filter({ has: page.getByRole("heading", { name: "Desempenho dos seus ativos" }) });
    const legend = g.locator(".leg-ativos");
    await expect(legend.getByRole("button", { name: /^Total investido/ })).toBeVisible();
    for (const name of ["ITSA4", "HGLG11", "AAPL", "BTC", "CDB Banco Exemplo", "USD"]) await expect(legend.getByRole("button", { name })).toBeVisible();
    await expect(legend).not.toContainText("Carro de exemplo"); // belongings are left out
    await expect(g.locator("canvas")).toBeVisible();
    await expect(g.locator(".hint")).toContainText("últimos 30 dias");
    await expect(g.getByRole("group")).toHaveCount(0); // no period or class buttons
    await legend.getByRole("button", { name: "HGLG11" }).click();
    await expect(legend.getByRole("button", { name: "HGLG11" })).toHaveAttribute("aria-pressed", "false");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

  test("Portfolio: the map has one rectangle per asset, and the 30 days do not fetch the quotes again", async ({ page }) => {
    const requests = [];
    page.on("request", r => { if (r.url().includes("/api/data?")) requests.push(new URL(r.url()).search); });
    await go(page, "/carteira");
    const map = page.locator(".panel").filter({ has: page.getByRole("heading", { name: "Mapa da carteira" }) });
    await expect(map.locator(".mapa-item")).toHaveCount(14); // 6 stocks and FIIs, 2 cryptos, 4 bonds and 2 currencies; no belongings
    await map.getByRole("button", { name: /^CDB Banco Exemplo:/ }).click();
    await expect(map.getByRole("status")).toContainText("CDB Banco Exemplo (Renda fixa)");
    await expect(map.getByRole("status")).toContainText("em 30 dias");
    expect(requests).toHaveLength(1);
    expect(requests[0]).toContain("range=1mo");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

  test("Tools: portfolio vs market opens and switches the period", async ({ page }) => {
    await go(page, "/carteira");
    await expect(page.getByText("Carteira × CDI, Ibovespa e IFIX")).toHaveCount(0);
    await go(page, "/ferramentas#carteira-mercado");
    const tile = page.locator(".tile").filter({ hasText: "Sua carteira" });
    await expect(tile).toContainText("%");
    await page.getByRole("button", { name: "6 meses" }).click();
    await expect(page.getByRole("button", { name: "6 meses" })).toHaveAttribute("aria-pressed", "true");
    await expect(tile).toContainText("%");
  });

  test("Portfolio: backup import is unavailable in demo mode", async ({ page }) => {
    await go(page, "/carteira");
    page.once("dialog", d => d.accept());
    const notice = page.waitForEvent("dialog");
    await page.locator('input[type="file"]').setInputFiles({ name: "b.json", mimeType: "application/json", buffer: Buffer.from("{}") });
    expect((await notice).message()).toBe("Importar backup não está disponível no modo demonstração.");
  });
});

test.describe("Net worth evolution", () => {
  const panel = page => page.locator(".panel").filter({ has: page.getByRole("heading", { name: "Evolução do patrimônio" }) });

  test("shows only the investments (no belongings)", async ({ page }) => {
    await go(page, "/posicao");
    const p = panel(page);
    await expect(p.locator(".legend")).toContainText("Investimentos");
    await expect(p.locator(".legend")).not.toContainText("Patrimônio total");
    await expect(p.locator(".tile").first()).toContainText("investimentos");
    await expect(p).toContainText("nos dias de pregão da B3");
  });

  test("picking a day shows the positions, with PV, PPV and PnL", async ({ page }) => {
    await go(page, "/posicao");
    const p = panel(page);
    const list = p.getByRole("combobox", { name: "Posições do dia" });
    await expect(list.locator("option").nth(1)).toBeAttached();
    const day = await list.locator("option").nth(1).getAttribute("value"); // the most recent
    await list.selectOption(day);
    const [a, m, d] = day.split("-");
    await expect(p.getByRole("heading", { name: new RegExp(`^Posições em ${d}/${m}/${a}`) })).toContainText("comparadas com");
    for (const col of ["Ativo", "Quantidade", "Preço", "PV", "PPV", "PnL do dia"]) await expect(p.getByRole("columnheader", { name: col, exact: true })).toBeVisible();
    await expect(p.getByRole("row").filter({ hasText: "ITSA4" })).toContainText(/R\$ [\d.]+,\d\d/);
    for (const group of ["Renda fixa", "Ações", "FIIs", "Exterior", "Cripto", "Moedas"]) await expect(p.getByRole("rowheader", { name: group, exact: true })).toBeVisible();
    await expect(p.getByRole("cell", { name: "ETH", exact: true })).toBeVisible(); // only the name, without the type next to it
    await expect(p.getByRole("row").filter({ hasText: "CDB Banco Exemplo" })).toContainText(/R\$ [\d.]+,\d\d \(R\$ [\d.]+,\d\d\)/);
    await expect(p.getByRole("row").filter({ hasText: "Carro de exemplo" })).toHaveCount(0); // belongings are not positions
    await expect(p.getByRole("row").filter({ hasText: "Total" })).toContainText(/R\$ [\d.]+,\d\d/);
    await p.getByRole("button", { name: "Fechar" }).click();
    await expect(p.getByRole("heading", { name: /^Posições em/ })).toBeHidden();
  });

  test("clicking the chart opens that day's positions", async ({ page }) => {
    await go(page, "/posicao");
    const canvas = panel(page).locator(".proj-box canvas");
    await expect(canvas).toBeVisible();
    const box = await canvas.boundingBox();
    await canvas.click({ position: { x: box.width * 0.5, y: box.height / 2 } }); // middle of the plot area (the axis is on the right)
    await expect(panel(page).getByRole("heading", { name: /^Posições em \d\d\/\d\d\/\d{4}/ })).toBeVisible();
    await expect(panel(page).getByRole("row").filter({ hasText: "BTC" })).toBeVisible();
  });
});

test("Asset performance: hides all and turns on one asset at a time", async ({ page }) => {
  await go(page, "/carteira");
  const legend = page.locator(".leg-ativos");
  await expect(legend.first()).toBeVisible();
  const buttons = legend.first().getByRole("button");
  await page.getByRole("button", { name: "Esconder todos" }).click();
  for (const b of await buttons.all()) await expect(b).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("button", { name: "Mostrar todos" })).toBeVisible();
  // the second button is the first asset (the first is the total-invested baseline)
  await buttons.nth(1).click();
  await expect(buttons.nth(1)).toHaveAttribute("aria-pressed", "true");
  await expect(buttons.nth(0)).toHaveAttribute("aria-pressed", "false");
  await expect(buttons.nth(2)).toHaveAttribute("aria-pressed", "false");
});
