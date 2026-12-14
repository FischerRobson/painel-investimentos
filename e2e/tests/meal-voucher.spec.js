// Meal voucher (VR tab of the Budget): running balance, statement with the balance per entry, adding spending, matching the
// card app and history. Fixed demo-mode data (DemoDataService.benefits: R$ 1,100 every 1st for 6 months).
import { test, expect, go } from "./base.js";

const amount = async loc => Number((await loc.innerText()).replace(/[^\d,]/g, "").replace(",", "."));
const tile = (page, k) => page.locator(".tile").filter({ has: page.locator(".k", { hasText: k }) });

test("the VR tab shows the balance, the month and the statement", async ({ page }) => {
  await go(page, "/orcamento");
  await page.getByRole("navigation", { name: "Orçamento ou VR" }).getByRole("link", { name: "VR" }).click();
  await expect(page).toHaveURL(/\/orcamento\/vr$/);
  await expect(page).toHaveTitle("VR · Meus Investimentos");
  await expect(page.getByRole("heading", { name: "VR", exact: true })).toBeVisible();
  await expect(tile(page, "Saldo atual").locator(".v")).toHaveText(/^R\$ [\d.]+,\d\d$/);
  await expect(tile(page, "Neste mês")).toContainText("entrou R$ 1.100,00");
  await expect(page.getByRole("row").filter({ hasText: "Crédito do benefício" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Últimos meses" })).toBeVisible();
  await expect(page.locator("header").getByText(/^Atualizado às \d\d:\d\d$/)).toBeVisible();
  await page.getByRole("navigation", { name: "Orçamento ou VR" }).getByRole("link", { name: "Orçamento" }).click();
  await expect(page.getByRole("heading", { name: "Meta × realizado" })).toBeVisible();
});

test("adding spending lowers the balance and shows in the statement with the balance after it", async ({ page }) => {
  await go(page, "/orcamento/vr");
  const balance = tile(page, "Saldo atual").locator(".v");
  await expect(balance).toHaveText(/R\$/);
  const before = await amount(balance);
  await page.getByLabel("Descrição").fill("Almoço de teste");
  await page.getByLabel("Categoria").fill("Restaurante");
  await page.getByLabel("Valor (R$)").fill("37.5");
  await page.getByRole("button", { name: "Lançar", exact: true }).click();
  await expect(page.getByText("Salvo ✓")).toBeVisible();
  await expect.poll(() => amount(balance)).toBeCloseTo(before - 37.5, 2);
  const line = page.getByRole("row").filter({ hasText: "Almoço de teste" });
  await expect(line).toContainText("−R$ 37,50");
  await expect(line).toContainText(await balance.innerText());
});

test("matching the card app adds an adjustment so the balance agrees", async ({ page }) => {
  await go(page, "/orcamento/vr");
  const balance = tile(page, "Saldo atual").locator(".v");
  await expect(balance).toHaveText(/R\$/);
  const target = Math.round(await amount(balance)) - 10;
  await page.getByLabel("Saldo no app do cartão").fill(String(target));
  await expect(page.getByText(/vai lançar um ajuste de −R\$ [\d,]+/)).toBeVisible();
  await page.getByRole("button", { name: "Ajustar" }).click();
  await expect.poll(() => amount(balance)).toBeCloseTo(target, 2);
  await expect(page.getByRole("row").filter({ hasText: "Ajuste para bater com o app" })).toBeVisible();
});

test("statement of earlier months and refund", async ({ page }) => {
  await go(page, "/orcamento/vr");
  for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "Mês anterior" }).click();
  await expect(page.getByRole("row").filter({ hasText: "Estorno iFood" })).toContainText("+R$ 42,90");
  await expect(page.getByText(/^Saldo no início do mês:/)).toBeVisible();
});
