import { describe, expect, it } from "vitest";
import type { Fundamentals } from "../engine";
import { buildComposition, type AssetItem } from "./composition";
import { computeHealth, HEALTH_PREF, type FundamentalsItem } from "./health";
import type { PortfolioDoc } from "./portfolio";

const today = "2026-11-23";
const cdi: [string, number][] = [];
for (let d = new Date("2024-01-01T12:00:00"); d <= new Date(today + "T12:00:00"); d.setDate(d.getDate() + 1)) if (d.getDay() % 6) cdi.push([d.toLocaleDateString("sv-SE"), 0.04]);
const rates = { cdi, ipca: [] as [string, number][] };

const doc: PortfolioDoc = {
  acoesFiis: [{ t: "FRACO3", q: 100 }, { t: "FORTE3", q: 10 }],
  rendaFixa: [{ id: "s", nome: "Tesouro Selic 2029", tipo: "Tesouro Selic", idx: "cdi", taxa: 100, aplicado: 6000, data: "2025-06-02", venc: "2029-03-01", liquidezDiaria: true }],
  operacoes: [
    { id: "1", data: "2024-02-01", tipo: "compra", classe: "acao", ativo: "FRACO3", qtd: 100, preco: 10 },
    { id: "2", data: "2024-02-01", tipo: "compra", classe: "acao", ativo: "FORTE3", qtd: 10, preco: 10 },
  ],
};
const item = (ticker: string, price: number, fund: Fundamentals): AssetItem & FundamentalsItem => ({ ticker, price, currency: "BRL", type: "Ação", sector: "Energia", fund });
const items = {
  FRACO3: item("FRACO3", 10.5, { pl: -3, pvp: 3.5, roe: 0.01, dy: 0.01 }),
  FORTE3: item("FORTE3", 12, { pl: 7, pvp: 1.1, evEbitda: 5, roe: 0.22, roic: 0.16, margemLiq: 0.2, divLiqPatrim: 0, crescRec5a: 0.15, dy: 0.09, liquidez: 5e6 }),
};

function run(contribution = "") {
  const composition = buildComposition({ doc, assets: items, crypto: {}, fx: null, rates, today, belongingValue: () => null });
  return computeHealth({ composition, items, rates, today, fixedCost: 2000, prefs: { ...HEALTH_PREF, aporte: contribution }, trades: doc.operacoes ?? [], dividends: [] });
}

describe("calcularSaude", () => {
  it("nota cada ativo, mede a reserva e aponta o ativo fraco", () => {
    const s = run();
    const weak = s.assets.find(a => a.ticker === "FRACO3")!, strong = s.assets.find(a => a.ticker === "FORTE3")!;
    expect(weak.score!).toBeLessThan(40);
    expect(strong.score!).toBeGreaterThan(70);
    expect(s.reserve.liquid).toBeGreaterThan(6000);
    expect(s.reserve.current!).toBeGreaterThan(3);
    expect(s.signals.some(x => x.asset === "FRACO3")).toBe(true);
    expect(s.signals.some(x => x.asset === "FORTE3" && x.severity === "high")).toBe(false);
    expect(s.overall).not.toBeNull();
    expect(s.record.ativos.FORTE3).toBe(strong.score);
  });
  it("sugere trocar o fraco pelo forte do mesmo setor, com o IR da venda", () => {
    const s = run();
    const t = s.swaps.find(x => x.from === "FRACO3");
    expect(t?.to).toBe("FORTE3");
    expect(t!.cost.tax === 0 || t!.cost.exempt || t!.cost.loss).toBe(true); // 100 × 10,50 = R$ 1.050 de ganho pequeno, dentro da isenção
  });
  it("divide o aporte e só compra ativo que passa nos filtros", () => {
    const s = run("10000");
    expect(s.contribution!.parts.reduce((a, p) => a + p.amount, 0)).toBeCloseTo(10000);
    const purchases = s.contribution!.purchases.acao ?? [];
    expect(purchases.every(c => c.ticker !== "FRACO3")).toBe(true);
  });
});

describe("dados para o rebalanceamento", () => {
  it("lista o que dá para vender, com quantidade, custo, reserva e bloqueio", () => {
    const withCdb: PortfolioDoc = { ...doc, rendaFixa: [...doc.rendaFixa!, { id: "c", nome: "CDB travado", tipo: "CDB", idx: "cdi", taxa: 110, aplicado: 1000, data: "2025-06-02", venc: "2029-06-01" }] };
    const composition = buildComposition({ doc: withCdb, assets: items, crypto: {}, fx: null, rates, today, belongingValue: () => null });
    const s = computeHealth({ composition, items, rates, today, fixedCost: 2000, prefs: HEALTH_PREF, trades: doc.operacoes ?? [], dividends: [] });
    const por = (id: string) => s.sellables.find(v => v.id === id)!;
    expect(por("FRACO3")).toMatchObject({ assetClass: "acao", units: 100, taxClass: "acao", cost: 1000, block: null });
    expect(por("s")).toMatchObject({ assetClass: "rf", units: null, taxClass: null, reserve: true, block: null });
    expect(por("c").reserve).toBe(false);
    expect(por("c").block).toContain("liquidez");
    expect(s.unquoted).toEqual([]);
  });
  it("avisa quando um ativo está sem cotação", () => {
    const composition = buildComposition({ doc, assets: { FORTE3: items.FORTE3 }, crypto: {}, fx: null, rates, today, belongingValue: () => null });
    const s = computeHealth({ composition, items, rates, today, fixedCost: 2000, prefs: HEALTH_PREF, trades: doc.operacoes ?? [], dividends: [] });
    expect(s.unquoted).toEqual(["FRACO3"]);
  });
});
