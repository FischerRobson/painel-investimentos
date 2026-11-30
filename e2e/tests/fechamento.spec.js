// Fechamento do mês (dados fictícios do modo demonstração): fica dentro do Orçamento, em /orcamento/AAAA-MM/fechamento
import { test, expect, ir } from "./base.js";

const painel = (page, titulo) => page.locator(".panel").filter({ has: page.getByRole("heading", { name: titulo, exact: true }) });
const mesAtual = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };

test("Fechamento: /fechamento leva ao mês dentro do Orçamento, separa aporte de rendimento e mostra orçamento", async ({ page }) => {
  await ir(page, "/fechamento");
  await expect(page).toHaveURL(/\/orcamento\/\d{4}-\d{2}\/fechamento$/);
  const patrimonio = painel(page, "Patrimônio investido");
  for (const t of ["Aportes líquidos", "Valorização", "Proventos"]) await expect(patrimonio.getByText(t, { exact: true })).toBeVisible();
  await expect(patrimonio.getByText("Rentabilidade sem aportes")).toBeVisible();
  await expect(painel(page, "Aportes, valorização e proventos").locator("canvas")).toBeVisible();
  await expect(painel(page, "Quem puxou o resultado").getByRole("heading", { name: "Maiores ganhos" })).toBeVisible();
  await expect(painel(page, "Renda e gastos").getByText("Gastos por área")).toBeVisible();
  await expect(painel(page, "Destaques")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("Fechamento: sem troca de mês; avisa quando é parcial e quando não há fotos", async ({ page }) => {
  await ir(page, `/orcamento/${mesAtual()}/fechamento`);
  await expect(page.getByText("os números são parciais")).toBeVisible();
  await expect(page.getByRole("button", { name: "Próximo mês" })).toHaveCount(0);
  await ir(page, "/orcamento/2020-01/fechamento");
  await expect(page.getByRole("heading", { name: "Fechamento de Janeiro de 2020" })).toBeVisible();
  await expect(page.getByText("Sem fotos suficientes para este mês")).toBeVisible();
});

test("Fechamento: mês inválido ou futuro volta ao Orçamento", async ({ page }) => {
  await ir(page, "/orcamento/2020-13/fechamento");
  await expect(page).toHaveURL(/\/orcamento$/);
  await ir(page, "/orcamento/2999-01/fechamento");
  await expect(page).toHaveURL(/\/orcamento$/);
});

test("Fechamento: o Orçamento leva ao fechamento do mês aberto", async ({ page }) => {
  await ir(page, `/orcamento#2020-01`);
  await page.getByRole("link", { name: "Ver o fechamento do mês" }).click();
  await expect(page).toHaveURL(/\/orcamento\/2020-01\/fechamento$/);
});

test("Fechamento: reprocessar posições fica desligado na demonstração", async ({ page }) => {
  await ir(page, `/orcamento/${mesAtual()}/fechamento`);
  await expect(page.getByRole("button", { name: "Reprocessar posições" })).toBeDisabled();
});
