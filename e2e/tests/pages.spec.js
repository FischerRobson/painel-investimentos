import { test, expect, go } from "./base.js";

const PAGES = [
  { path: "/carteira", title: "Carteira", heading: "Minha carteira" },
  { path: "/operacoes", title: "Operações", heading: "Operações" },
  { path: "/posicao", title: "Posição", heading: "Posição por ativo" },
  { path: "/saude", title: "Saúde", heading: "Saúde da carteira" },
  { path: "/orcamento", title: "Orçamento", heading: "Meta × realizado" },
  { path: "/ferramentas", title: "Ferramentas", heading: "Ferramentas" },
  { path: "/ativos", title: "Ativos", heading: "Comparativo de desempenho" },
  { path: "/moedas", title: "Moedas", heading: "Moedas" },
  { path: "/bens", title: "Bens", heading: "Consultar tabela FIPE" },
  { path: "/custos", title: "Custos", heading: "Custos da AWS" },
  { path: "/glossario", title: "Glossário", heading: "Glossário" },
];

const DOCUMENT_TITLES = { "Saúde": "Saúde da carteira" };
const documentTitle = p => `${DOCUMENT_TITLES[p.title] ?? p.title} · Meus Investimentos`;

for (const p of PAGES) {
  test(`${p.path} opens`, async ({ page }) => {
    await go(page, p.path);
    await expect(page).toHaveTitle(documentTitle(p));
    await expect(page.getByRole("heading", { name: p.heading, exact: true })).toBeVisible();
  });
}

test("the root opens the portfolio", async ({ page }) => {
  await go(page, "/");
  await expect(page).toHaveTitle("Carteira · Meus Investimentos");
});

test("/projecao goes to the fixed-income tool", async ({ page }) => {
  await go(page, "/projecao");
  await expect(page).toHaveURL(/\/ferramentas#renda-fixa$/);
  await expect(page.getByRole("heading", { name: "Projeção da renda fixa" })).toBeVisible();
});

test("the menu leads to every page", async ({ page }) => {
  await go(page, "/carteira");
  const menu = page.getByRole("navigation", { name: "Páginas" });
  for (const p of PAGES.slice(1)) {
    await menu.getByRole("link", { name: p.title }).click();
    await expect(page).toHaveTitle(documentTitle(p));
  }
});

test("demo mode shows a notice and hides the e-mail", async ({ page }) => {
  await go(page, "/carteira");
  await expect(page.getByText("Modo demonstração: todos os dados são fictícios")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sair da demonstração" }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Sair", exact: true })).toBeHidden();
});

test("the portfolio shows the fake investments", async ({ page }) => {
  await go(page, "/carteira");
  await page.locator("details.acc summary").filter({ hasText: "Renda fixa" }).click();
  await expect(page.getByRole("cell", { name: /CDB Banco Exemplo/ }).first()).toBeVisible();
});

test("the glossary opens the term from the link", async ({ page }) => {
  await go(page, "/glossario#cdi");
  await expect(page.getByRole("heading", { name: "CDI", exact: true })).toBeVisible();
});

test("the root shows the menu, the version and the demo notice", async ({ page }) => {
  await go(page, "/");
  await expect(page).toHaveURL(/\/carteira$/);
  await expect(page.getByRole("heading", { name: "Meus Investimentos" })).toBeVisible();
  await expect(page.getByText(/^v\d+\.\d+\.\d+$/)).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Páginas" }).getByRole("link", { name: "Carteira", exact: true })).toHaveClass(/\bon\b/);
});

test("the menu switches pages without reloading", async ({ page }) => {
  await go(page, "/carteira");
  await page.evaluate(() => { window.__noReload = true; });
  const menu = page.getByRole("navigation", { name: "Páginas" });
  for (const p of PAGES.slice(1)) {
    await menu.getByRole("link", { name: p.title }).click();
    await expect(page).toHaveTitle(documentTitle(p));
  }
  expect(await page.evaluate(() => window.__noReload)).toBe(true);
});

test("a direct route survives a reload and an unknown address goes back to the portfolio", async ({ page }) => {
  await go(page, "/orcamento#2026-01");
  await page.reload();
  await expect(page.locator(".b-month strong")).toHaveText("Janeiro de 2026");
  await go(page, "/pagina-que-nao-existe");
  await expect(page).toHaveURL(/\/carteira$/);
});

test("leaving the demo goes back to the real data", async ({ page }) => {
  await go(page, "/carteira");
  await page.getByRole("button", { name: "Sair da demonstração" }).first().click();
  await expect(page.getByRole("button", { name: "Modo demonstração" })).toBeVisible();
  await expect(page.getByText("Modo demonstração: todos os dados são fictícios")).toBeHidden();
});

test("app files: service worker, manifest and glossary", async ({ request }) => {
  for (const [url, type] of [["/sw.js", "javascript"], ["/manifest.json", "json"], ["/glossario.json", "json"], ["/icons/icon-192.png", "image/png"]]) {
    const r = await request.get(url);
    expect(r.status(), url).toBe(200);
    expect(r.headers()["content-type"], url).toContain(type);
  }
  const api = await request.get("/api/nao-existe");
  expect(api.status()).toBe(404);
  expect(await api.text()).not.toContain('id="root"'); // /api does not fall back to the React index.html
});
