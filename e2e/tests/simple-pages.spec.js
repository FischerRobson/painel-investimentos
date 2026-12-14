// Glossary, Currencies, Belongings and Costs. Expected values come from the fixed demo-mode data (DemoDataService).
import { test, expect, go } from "./base.js";

// The "Modelo" <label> wraps the filter and the select; the label only applies to the first control, so the select is found through the label
const modelSelect = page => page.locator("label").filter({ hasText: /^Modelo/ }).locator("select");

test.describe("app", () => {
  test("Glossary: search, category, link to the term and See also", async ({ page }) => {
    await go(page, "/glossario");
    await expect(page.getByText(/^\d+ termos para consultar/)).toBeVisible();
    await page.getByRole("searchbox", { name: "Buscar termo" }).fill("selic");
    await expect(page.getByText(/^\d+ termos? encontrados?$/)).toBeVisible();
    await expect(page.getByRole("heading", { name: "Selic", exact: true })).toBeVisible();
    await page.getByRole("searchbox", { name: "Buscar termo" }).fill("zzzz");
    await expect(page.getByText("Nenhum termo encontrado para “zzzz”.")).toBeVisible();
    await page.getByRole("searchbox", { name: "Buscar termo" }).fill("");
    await page.getByRole("group", { name: "Categorias" }).getByRole("button", { name: "Impostos" }).click();
    await expect(page.getByRole("heading", { name: "Impostos", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Juros e inflação", exact: true })).toBeHidden();
    // a term outside the chosen category: the link clears the filter and scrolls to it
    await go(page, "/glossario#selic");
    const selic = page.locator("#g-selic");
    await expect(selic).toBeVisible();
    await selic.getByRole("link", { name: "Copom" }).click();
    await expect(page).toHaveURL(/#copom$/);
    await expect(page.locator("#g-copom")).toHaveClass(/g-alvo/);
    await page.goBack();
    await expect(page).toHaveURL(/#selic$/);
  });

  for (const path of ["/moedas", "/bens", "/custos"]) {
    test(`the header shows the update time on ${path}`, async ({ page }) => {
      await go(page, path);
      await expect(page.locator("header").getByText(/^Atualizado às \d\d:\d\d$/)).toBeVisible();
    });
  }

  test("Glossary: the chosen category is remembered", async ({ page }) => {
    await go(page, "/glossario");
    await page.getByRole("group", { name: "Categorias" }).getByRole("button", { name: "Renda fixa" }).click();
    await page.reload();
    await expect(page.getByRole("group", { name: "Categorias" }).getByRole("button", { name: "Renda fixa" })).toHaveClass(/\bon\b/);
  });

  test("Currencies: total, cards, period and a buy entered as a trade", async ({ page }) => {
    await go(page, "/moedas");
    // demo: US$ 500 at 5.42 + € 200 at 5.95
    const tile = page.locator(".tile").filter({ hasText: "Você tem em moedas estrangeiras" });
    await expect(tile).toContainText("R$ 3.900,00");
    await expect(tile).toContainText("US$ 500,00 · € 200,00");
    await expect(page.locator(".card")).toHaveCount(5);
    await expect(page.locator(".card canvas")).toHaveCount(5);
    await page.getByRole("button", { name: "6 meses" }).click();
    await expect(page.getByRole("button", { name: "6 meses" })).toHaveClass(/\bon\b/);
    const gbp = page.getByRole("form", { name: "Operação em GBP" });
    await gbp.getByLabel("Quantidade de GBP").fill("10");
    await gbp.getByRole("button", { name: "Lançar" }).click();
    await expect(page.getByText("Salvo ✓")).toBeVisible();
    await expect(tile).toContainText("R$ 3.971,00");
    await expect(page.locator(".card").filter({ hasText: "GBP" })).toContainText("vale R$ 71,00");
  });

  test("Belongings: FIPE lookup, saves and removes a vehicle", async ({ page }) => {
    await go(page, "/bens");
    const mine = page.locator(".panel").filter({ has: page.getByRole("heading", { name: "Meus bens" }) });
    await expect(page.locator(".card")).toHaveCount(1);
    await expect(page.locator(".card")).toContainText("Carro de exemplo");
    await expect(mine).toContainText("1 veículo");

    await page.getByRole("combobox", { name: /^Marca/ }).selectOption({ label: "Montadora Demo" });
    await modelSelect(page).selectOption({ label: "Hatch Demo 1.0" });
    await page.getByRole("combobox", { name: /^Ano/ }).selectOption({ label: "2024 Gasolina" });
    await expect(page.locator(".fipe-result .price")).toHaveText(/^R\$ [\d.]+,\d\d$/);
    await page.getByPlaceholder("Apelido (opcional, ex.: Meu carro)").fill("Carro novo");
    await page.getByRole("button", { name: "Salvar nos meus bens" }).click();
    await expect(page.getByText("Já está nos seus bens.")).toBeVisible();
    await expect(page.locator(".card")).toHaveCount(2);
    await expect(mine).toContainText("2 veículos");
    await expect(page.getByText("Salvo ✓")).toBeVisible();

    page.once("dialog", d => d.accept());
    await page.locator(".card").filter({ hasText: "Carro novo" }).getByTitle("Remover").click();
    await expect(page.locator(".card")).toHaveCount(1);
  });

  test("Belongings: model filter", async ({ page }) => {
    await go(page, "/bens");
    await page.getByRole("combobox", { name: /^Marca/ }).selectOption({ label: "Montadora Demo" });
    const model = modelSelect(page);
    await expect(model.locator("option").first()).toHaveText("Escolha o modelo (3)");
    await page.getByPlaceholder("filtrar (ex.: onix 1.0)").fill("suv");
    await expect(model.locator("option").first()).toHaveText("Escolha o modelo (1)");
  });

  test("Costs: AWS per month and per service, and brapi usage", async ({ page }) => {
    await go(page, "/custos");
    await expect(page.locator(".tile").filter({ hasText: "Este mês (até agora)" })).toContainText("US$ 0,37");
    await expect(page.getByRole("cell", { name: "AWS Lambda" })).toBeVisible();
    await expect(page.locator(".proj-box canvas")).toHaveCount(2);
    const brapi = page.locator(".panel").filter({ has: page.getByRole("heading", { name: "Consultas da brapi.dev" }) });
    await expect(brapi.locator(".tile").filter({ hasText: "Usadas" })).toContainText("3.120");
    await expect(brapi).toContainText("O plano gratuito permite 15.000 consultas");
    await expect(page.getByRole("meter", { name: "Consultas usadas" })).toHaveAttribute("aria-valuenow", "3120");
  });
});
