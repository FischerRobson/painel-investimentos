import { describe, expect, it } from "vitest";
import { contributions, investedInMonth, monthWindow, netWorthBridge, monthSavings, type MonthSnapshot } from "./monthlyClosing";
import type { Trade, Dividend } from "./trades";

const snapshot = (i: number, data: string): MonthSnapshot => ({ i, takenAt: `${data}T21:00:00Z` });
const snapshots = Object.fromEntries([["2026-09-30", 100_000], ["2026-10-15", 108_000], ["2026-10-30", 112_000], ["2026-11-03", 115_000]]
  .map(([d, v]) => [d as string, snapshot(v as number, d as string)]));
const op = (id: string, data: string, kind: Trade["tipo"], amount: number, extra: Partial<Trade> = {}): Trade =>
  ({ id, data, tipo: kind, classe: "acao", ativo: "AAAA3", qtd: 1, preco: amount, valor: amount, registrado: `${data}T15:00:00Z`, ...extra });
const ops = [op("antes", "2026-09-30", "compra", 999), op("c", "2026-10-10", "compra", 9000), op("v", "2026-10-20", "venda", 2000), op("depois", "2026-11-02", "compra", 500)];
const dividends: Dividend[] = [{ id: "p", data: "2026-10-14", ativo: "AAAA3", tipo: "dividendo", valor: 600 }, { id: "q", data: "2026-11-01", ativo: "AAAA3", tipo: "dividendo", valor: 50 }];

describe("janelaDoMes", () => {
  const dates = Object.keys(snapshots);
  it("vai da última foto antes do mês até a última do mês", () => {
    expect(monthWindow(dates, "2026-10")).toEqual({ start: "2026-09-30", end: "2026-10-30", dates: ["2026-09-30", "2026-10-15", "2026-10-30"], startsInMonth: false });
  });
  it("sem foto anterior começa na primeira do mês; com uma foto só não há janela", () => {
    expect(monthWindow(["2026-10-15", "2026-10-30"], "2026-10")).toMatchObject({ start: "2026-10-15", startsInMonth: true });
    expect(monthWindow(["2026-10-15"], "2026-10")).toBeNull();
    expect(monthWindow(dates, "2026-08")).toBeNull();
  });
});

describe("pontePatrimonio", () => {
  const p = netWorthBridge({ snapshots, month: "2026-10", trades: ops, dividends })!;
  it("separa aportes, retiradas, proventos e valorização, e a conta fecha", () => {
    expect(p).toMatchObject({ startValue: 100_000, endValue: 112_000, contributions: 9000, withdrawals: 2000, dividends: 600, appreciation: 5000, yieldValue: 5600 });
    expect(p.startValue + p.contributions - p.withdrawals + p.appreciation).toBeCloseTo(p.endValue);
  });
  it("a rentabilidade não conta o aporte como ganho", () => {
    // 1st stretch: (108000 − 9000 + 600) / 100000; 2nd: (112000 + 2000) / 108000
    expect(p.twr!).toBeCloseTo(((99_600 / 100_000) * (114_000 / 108_000) - 1) * 100);
    expect(p.alerts).toEqual([]);
  });
  it("sem operações não separa nem calcula rentabilidade", () => {
    expect(netWorthBridge({ snapshots, month: "2026-10", trades: [], dividends: [] })).toMatchObject({ separable: false, twr: null });
  });
  it("avisa quando um lançamento atrasado distorce o rendimento", () => {
    const overdue = [
      op("i", "2026-10-05", "compra", 100, { inicial: true, ativo: "INIC3", registrado: "2026-10-06T12:00:00Z" }),
      op("r", "2026-09-10", "compra", 100, { ativo: "RETR3", registrado: "2026-10-06T12:00:00Z" }),
      op("t", "2026-10-29", "compra", 100, { ativo: "TARD3", registrado: "2026-11-10T12:00:00Z" }),
    ];
    const a = netWorthBridge({ snapshots, month: "2026-10", trades: overdue, dividends: [] })!.alerts.join(" | ");
    expect(a).toContain("Saldo inicial lançado neste período (INIC3)");
    expect(a).toContain("RETR3");
    expect(a).toContain("TARD3");
  });
  it("avisa quando a foto do começo ou do fim usou cotação antiga", () => {
    const withFailure = { ...snapshots, "2026-10-30": { ...snapshots["2026-10-30"], stale: [{ asset: "BTC" }] } };
    expect(netWorthBridge({ snapshots: withFailure, month: "2026-10", trades: ops, dividends })!.alerts[0]).toContain("30/10/2026 faltou a cotação de BTC");
  });
});

describe("contribuicoes", () => {
  it("soma o PnL dos dias e separa altas e baixas", () => {
    const day = (date: string, a: number | null, b: number) => ({ date, positions: [{ key: "a", asset: "A", pnl: a }, { key: "b", asset: "B", pnl: b }] });
    const r = contributions([day("1", 100, -30), day("2", null, -50), day("3", 20, 10)]);
    expect(r.altas).toEqual([{ key: "a", asset: "A", pnl: 120 }]);
    expect(r.baixas).toEqual([{ key: "b", asset: "B", pnl: -70 }]);
  });
});

describe("poupancaDoMes", () => {
  const m = (month: string, income: number, expenses: number, comfort: number) => ({ month, income, expenses, areas: { comfort, fixedCosts: expenses - comfort } });
  const summaries = [m("2026-07", 10_000, 6000, 1000), m("2026-08", 10_000, 7000, 1000), m("2026-09", 0, 0, 0), m("2026-10", 10_000, 8000, 2000)];
  it("taxa do mês contra a média ponderada dos meses com movimento", () => {
    const p = monthSavings(summaries, "2026-10");
    expect(p).toMatchObject({ income: 10_000, leftover: 2000, rate: 20 });
    expect(p.comparisonData).toEqual({ months: 2, spending: 6500, rate: 35 });
    expect(p.series.map(s => s.month)).toEqual(["2026-07", "2026-08", "2026-10"]);
  });
  it("marca só a área bem acima da média", () => {
    const p = monthSavings(summaries, "2026-10");
    expect(p.areas.find(a => a.area === "comfort")).toMatchObject({ spent: 2000, average: 1000, above: true });
    expect(p.areas.find(a => a.area === "fixedCosts")!.above).toBe(false); // 6000 against 5500: under 20%
  });
  it("sem renda não há taxa, e com um mês só de comparação nada é marcado", () => {
    expect(monthSavings([m("2026-10", 0, 500, 500)], "2026-10")).toMatchObject({ rate: null, comparisonData: null });
    expect(monthSavings([m("2026-09", 1000, 100, 100), m("2026-10", 1000, 900, 900)], "2026-10").areas.some(a => a.above)).toBe(false);
  });
});

describe("investidoNoMes", () => {
  it("usa o mês do calendário e desconta vendas", () => expect(investedInMonth(ops, "2026-10")).toBe(7000));
});
