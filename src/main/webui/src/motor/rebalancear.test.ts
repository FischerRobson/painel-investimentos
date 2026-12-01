import { describe, expect, it } from "vitest";
import { salesTax, planRebalance, type Sellable } from "./rebalancear";
import type { Trade } from "./operacoes";
import type { TargetClass } from "./saude";

const today = "2026-11-26";
const purchase = (asset: string, assetClass: "acao" | "fii", qty: number, price: number): Trade =>
  ({ id: asset, data: "2025-01-10", tipo: "compra", classe: assetClass, ativo: asset, qtd: qty, preco: price });
const asset = (id: string, assetClass: TargetClass, amount: number, extra: Partial<Sellable> = {}): Sellable => ({
  id, name: id, assetClass, value: amount, score: null, units: assetClass === "rf" ? null : 100, fractional: false,
  taxClass: assetClass === "rf" ? null : assetClass === "fii" ? "fii" : "acao", cost: assetClass === "rf" ? null : amount / 2,
  withheldTax: 0, reserve: false, block: null, warning: null, ...extra,
});
const values = (v: Partial<Record<TargetClass, number>>) => ({ rf: 0, acao: 0, fii: 0, exterior: 0, cripto: 0, ...v });
const targets = values({ rf: 50, acao: 50 });

describe("impostoDasVendas", () => {
  const ops = [purchase("AAAA3", "acao", 1000, 20), purchase("BBBB11", "fii", 100, 100)];
  const sale = (qty: number) => [{ asset: "AAAA3", assetClass: "acao" as const, qty, value: qty * 40 }];
  it("ações até R$ 20 mil no mês são isentas; acima, 15% sobre todo o lucro", () => {
    expect(salesTax(ops, sale(500), today)).toBe(0);
    expect(salesTax(ops, sale(600), today)).toBeCloseTo(600 * 20 * 0.15);
  });
  it("soma o que já foi vendido no mês", () => {
    const before: Trade = { id: "v", data: "2026-11-02", tipo: "venda", classe: "acao", ativo: "AAAA3", qtd: 400, preco: 40 };
    // com os 400 já vendidos (isentos), mais 200 passam de R$ 20 mil e os 600 passam a ser tributados
    expect(salesTax([...ops, before], sale(200), today)).toBeCloseTo(600 * 20 * 0.15);
  });
  it("FII paga 20% sem isenção", () => {
    expect(salesTax(ops, [{ asset: "BBBB11", assetClass: "fii", qty: 10, value: 1500 }], today)).toBeCloseTo(100);
  });
});

describe("planejarRebalanceamento", () => {
  const stocks = [asset("BOA3", "acao", 40_000, { score: 80, units: 1000 }), asset("FRACA3", "acao", 40_000, { score: 30, units: 1000 })];
  const ops = [purchase("BOA3", "acao", 1000, 20), purchase("FRACA3", "acao", 1000, 20)];
  const run = (extra: Partial<Parameters<typeof planRebalance>[0]> = {}) => planRebalance({
    assets: [...stocks, asset("Selic", "rf", 20_000)], values: values({ rf: 20_000, acao: 80_000 }), targets, trades: ops, today, ...extra,
  });

  it("vende o excesso começando pela menor nota, desconta o IR e compra o que falta", () => {
    const p = run();
    expect(p.sales).toHaveLength(1);
    expect(p.sales[0]).toMatchObject({ id: "FRACA3", qty: 750, total: false });
    expect(p.sold).toBeCloseTo(30_000);
    expect(p.sales[0].profit).toBeCloseTo(15_000);
    expect(p.taxToPay).toBeCloseTo(15_000 * 0.15);
    expect(p.exemptionNotice).toContain("R$ 20 mil");
    expect(p.purchases.find(c => c.assetClass === "rf")!.value).toBeCloseTo(30_000 - 2250);
    expect(p.purchases.find(c => c.assetClass === "acao")!.value).toBe(0);
    expect(p.after.total).toBeCloseTo(100_000 - 2250);
    expect(p.contributionWithoutSelling).toBeCloseTo(60_000);
  });
  it("dentro da tolerância não vende nada", () => {
    const p = run({ values: values({ rf: 46_000, acao: 54_000 }) });
    expect(p.sales).toEqual([]);
    expect(p.taxToPay).toBe(0);
  });
  it("aporte grande o bastante dispensa a venda", () => {
    const p = run({ contribution: 60_000 });
    expect(p.sales).toEqual([]);
    expect(p.purchases.find(c => c.assetClass === "rf")!.value).toBeCloseTo(60_000);
    expect(p.after.rows.find(l => l.assetClass === "rf")!.pct).toBeCloseTo(50);
  });
  it("não vende título sem liquidez nem a reserva de emergência", () => {
    const p = run({
      assets: [asset("CDB", "rf", 50_000, { block: "sem liquidez diária" }), asset("Selic", "rf", 30_000, { reserve: true, withheldTax: 300 })],
      values: values({ rf: 80_000, acao: 20_000 }), reserveTarget: 20_000,
    });
    expect(p.sales).toHaveLength(1);
    expect(p.sales[0]).toMatchObject({ id: "Selic", value: 10_000, qty: null });
    expect(p.withheldTax).toBeCloseTo(100);
    expect(p.taxToPay).toBe(0); // o IR da renda fixa já está descontado do valor
    expect(p.unsold[0].value).toBeCloseTo(20_000);
    expect(p.unsold[0].reason).toContain("liquidez");
    expect(p.unsold[0].reason).toContain("reserva");
  });
  it("ativo sem operações vai por último e fica marcado com IR desconhecido", () => {
    const p = run({ assets: [asset("SEM3", "acao", 40_000, { cost: null, score: 10 }), asset("FRACA3", "acao", 40_000, { units: 1000, score: 90 })] });
    expect(p.sales.map(v => v.id)).toEqual(["FRACA3"]);
    const so = run({ assets: [asset("SEM3", "acao", 80_000, { cost: null })] });
    expect(so.taxFree).toEqual(["SEM3"]);
    expect(so.taxToPay).toBe(0);
  });
});
