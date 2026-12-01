import { describe, expect, it } from "vitest";
import { salesTax, planRebalance, type Sellable } from "./rebalancear";
import type { Trade } from "./operacoes";
import type { TargetClass } from "./saude";

const today = "2026-11-26";
const purchase = (asset: string, assetClass: "acao" | "fii", qty: number, price: number): Trade =>
  ({ id: asset, data: "2025-01-10", tipo: "compra", classe: assetClass, ativo: asset, qtd: qty, preco: price });
const asset = (id: string, assetClass: TargetClass, amount: number, extra: Partial<Sellable> = {}): Sellable => ({
  id, nome: id, classe: assetClass, valor: amount, nota: null, unidades: assetClass === "rf" ? null : 100, fracionavel: false,
  classeIR: assetClass === "rf" ? null : assetClass === "fii" ? "fii" : "acao", custo: assetClass === "rf" ? null : amount / 2,
  irRetido: 0, reserva: false, bloqueio: null, aviso: null, ...extra,
});
const values = (v: Partial<Record<TargetClass, number>>) => ({ rf: 0, acao: 0, fii: 0, exterior: 0, cripto: 0, ...v });
const targets = values({ rf: 50, acao: 50 });

describe("impostoDasVendas", () => {
  const ops = [purchase("AAAA3", "acao", 1000, 20), purchase("BBBB11", "fii", 100, 100)];
  const sale = (qty: number) => [{ ativo: "AAAA3", classe: "acao" as const, qtd: qty, valor: qty * 40 }];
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
    expect(salesTax(ops, [{ ativo: "BBBB11", classe: "fii", qtd: 10, valor: 1500 }], today)).toBeCloseTo(100);
  });
});

describe("planejarRebalanceamento", () => {
  const stocks = [asset("BOA3", "acao", 40_000, { nota: 80, unidades: 1000 }), asset("FRACA3", "acao", 40_000, { nota: 30, unidades: 1000 })];
  const ops = [purchase("BOA3", "acao", 1000, 20), purchase("FRACA3", "acao", 1000, 20)];
  const run = (extra: Partial<Parameters<typeof planRebalance>[0]> = {}) => planRebalance({
    ativos: [...stocks, asset("Selic", "rf", 20_000)], valores: values({ rf: 20_000, acao: 80_000 }), metas: targets, operacoes: ops, hoje: today, ...extra,
  });

  it("vende o excesso começando pela menor nota, desconta o IR e compra o que falta", () => {
    const p = run();
    expect(p.vendas).toHaveLength(1);
    expect(p.vendas[0]).toMatchObject({ id: "FRACA3", qtd: 750, total: false });
    expect(p.vendido).toBeCloseTo(30_000);
    expect(p.vendas[0].lucro).toBeCloseTo(15_000);
    expect(p.impostoAPagar).toBeCloseTo(15_000 * 0.15);
    expect(p.avisoIsencao).toContain("R$ 20 mil");
    expect(p.compras.find(c => c.classe === "rf")!.valor).toBeCloseTo(30_000 - 2250);
    expect(p.compras.find(c => c.classe === "acao")!.valor).toBe(0);
    expect(p.depois.total).toBeCloseTo(100_000 - 2250);
    expect(p.aporteSemVender).toBeCloseTo(60_000);
  });
  it("dentro da tolerância não vende nada", () => {
    const p = run({ valores: values({ rf: 46_000, acao: 54_000 }) });
    expect(p.vendas).toEqual([]);
    expect(p.impostoAPagar).toBe(0);
  });
  it("aporte grande o bastante dispensa a venda", () => {
    const p = run({ aporte: 60_000 });
    expect(p.vendas).toEqual([]);
    expect(p.compras.find(c => c.classe === "rf")!.valor).toBeCloseTo(60_000);
    expect(p.depois.linhas.find(l => l.classe === "rf")!.pct).toBeCloseTo(50);
  });
  it("não vende título sem liquidez nem a reserva de emergência", () => {
    const p = run({
      ativos: [asset("CDB", "rf", 50_000, { bloqueio: "sem liquidez diária" }), asset("Selic", "rf", 30_000, { reserva: true, irRetido: 300 })],
      valores: values({ rf: 80_000, acao: 20_000 }), reservaAlvo: 20_000,
    });
    expect(p.vendas).toHaveLength(1);
    expect(p.vendas[0]).toMatchObject({ id: "Selic", valor: 10_000, qtd: null });
    expect(p.irRetido).toBeCloseTo(100);
    expect(p.impostoAPagar).toBe(0); // o IR da renda fixa já está descontado do valor
    expect(p.naoVendido[0].valor).toBeCloseTo(20_000);
    expect(p.naoVendido[0].motivo).toContain("liquidez");
    expect(p.naoVendido[0].motivo).toContain("reserva");
  });
  it("ativo sem operações vai por último e fica marcado com IR desconhecido", () => {
    const p = run({ ativos: [asset("SEM3", "acao", 40_000, { custo: null, nota: 10 }), asset("FRACA3", "acao", 40_000, { unidades: 1000, nota: 90 })] });
    expect(p.vendas.map(v => v.id)).toEqual(["FRACA3"]);
    const so = run({ ativos: [asset("SEM3", "acao", 80_000, { custo: null })] });
    expect(so.semIR).toEqual(["SEM3"]);
    expect(so.impostoAPagar).toBe(0);
  });
});
