// Budget: recurring entries, upcoming months (committed), spending warnings and spending paid with VR.
// Demo: three recurring rules from the current month on (Academia 119.90 · Seguro do carro 210.00 · Aluguel recebido 1,200.00)
// and, in future months, only the Notebook (389.90) and Geladeira (219.00) installments until they end.
import { test, expect, go } from "./base.js";

const panel = (page, title) => page.locator(".panel").filter({ has: page.getByRole("heading", { name: title, exact: true }) });
const row = (loc, text) => loc.getByRole("row").filter({ hasText: text });
const currentMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };

test("opening the month creates the recurring rules' entries, tagged", async ({ page }) => {
  await go(page, "/orcamento");
  const list = page.locator(".panel").filter({ has: page.getByRole("heading", { name: "Lançamentos", exact: true }) });
  await expect(row(list, "Academia")).toContainText("recorrente");
  await expect(row(list, "Academia")).toContainText("R$ 119,90");
  await expect(row(list, "Seguro do carro")).toContainText("R$ 210,00");
  await expect(row(list, "Aluguel recebido")).toContainText("+ R$ 1.200,00");
  // entries created by a rule do not offer "repeat every month"; ordinary ones do
  await expect(row(list, "Academia").getByRole("button", { name: /Repetir/ })).toHaveCount(0);
  await expect(row(list, "Supermercado").getByRole("button", { name: "Repetir Supermercado todo mês" })).toBeVisible();
});

test("the recurring list shows the rules and creates a new one from an entry (↻)", async ({ page }) => {
  await go(page, "/orcamento#2026-03");
  const rec = page.locator(".panel").filter({ has: page.locator("summary", { hasText: "Lançamentos recorrentes" }) });
  await expect(rec.locator("summary")).toContainText("3 regras");
  // ↻ opens the section already filled in; the rule starts the month after the entry's, which already exists
  await row(page, "Supermercado").getByRole("button", { name: "Repetir Supermercado todo mês" }).click();
  const form = rec.locator("form");
  await expect(form.locator("[name=description]")).toHaveValue("Supermercado");
  await expect(form.locator("[name=day]")).toHaveValue("8");
  await expect(form.locator("[name=start]")).toHaveValue("2026-04");
  await form.getByRole("button", { name: "Criar recorrente" }).click();
  await expect(rec.locator("summary")).toContainText("4 regras");
  await expect(row(rec, "Supermercado")).toContainText("desde 04/2026");
  // edit and remove
  await row(rec, "Supermercado").getByRole("button", { name: "Editar recorrente Supermercado" }).click();
  await form.locator("[name=amount]").fill("1300");
  await form.getByRole("button", { name: "Salvar recorrente" }).click();
  await expect(row(rec, "Supermercado")).toContainText("R$ 1.300,00");
  page.once("dialog", d => d.accept());
  await row(rec, "Supermercado").getByRole("button", { name: "Remover recorrente Supermercado" }).click();
  await expect(rec.locator("summary")).toContainText("3 regras");
});

test("upcoming months: card installments, expected recurring entries and income", async ({ page }) => {
  await go(page, "/orcamento");
  const p = panel(page, "Próximos meses");
  await expect(p.locator(".tile").filter({ hasText: "Comprometido em 6 meses" })).toBeVisible();
  const first = p.locator("tbody tr").first();
  await expect(first).toContainText("R$ 608,90");   // Notebook + Geladeira
  await expect(first).toContainText("R$ 329,90");   // Academia + Seguro, expected
  await expect(first).toContainText("R$ 938,80");   // committed
  await expect(first).toContainText("R$ 1.200,00"); // expected rent received
  await expect(first).toContainText("+R$ 261,20");  // expected surplus
  await expect(p.locator("tbody tr")).toHaveCount(6);
});

test("spending warnings: over the target and close to the target", async ({ page }) => {
  const month = currentMonth();
  await page.route(`**/api/budget/months/${month}`, route => route.request().method() !== "GET" ? route.fallback() : route.fulfill({
    contentType: "application/json",
    body: JSON.stringify({
      incomes: [{ id: "i1", date: `${month}-01`, description: "Salário", amount: 10000 }],
      expenses: [{ id: "e1", date: `${month}-02`, description: "Curso", amount: 700, area: "education" },
        { id: "e2", date: `${month}-03`, description: "Jogos", amount: 900, area: "pleasures" }],
    }),
  }));
  await go(page, "/orcamento");
  const warnings = panel(page, "Avisos do mês");
  // month income = 10,000 + 1,200 (rent received); targets: education 5% = 560, pleasures 10% = 1,120
  await expect(warnings).toContainText("Educação passou da meta: R$ 700,00 de R$ 560,00 (R$ 140,00 acima)");
  await expect(warnings).toContainText("Prazeres já usou 80% da meta");
  await expect(warnings.locator(".b-aviso.estourou")).toHaveCount(1);
  // another month: no warnings
  await page.getByRole("button", { name: "Mês anterior" }).click();
  await expect(page.getByRole("heading", { name: "Avisos do mês" })).toBeHidden();
});

test("spending paid with VR shows in the month, outside the targets", async ({ page }) => {
  await go(page, "/orcamento");
  const tile = page.locator(".tile").filter({ has: page.locator(".k", { hasText: "Pago com VR" }) });
  await expect(tile.locator(".v")).toHaveText(/^R\$ [\d.]+,\d\d$/);
  await expect(tile).toContainText("fora das metas");
  await tile.getByRole("link", { name: "ver VR" }).click();
  await expect(page).toHaveURL(/\/orcamento\/vr$/);
});
