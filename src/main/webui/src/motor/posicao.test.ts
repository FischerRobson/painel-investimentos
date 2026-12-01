import { describe, expect, it } from "vitest";
import { positionSeries, assetsWithTrades } from "./posicao";
import type { Trade, Dividend } from "./operacoes";

const purchase = (id: string, data: string, qty: number, price: number, extra: Partial<Trade> = {}): Trade =>
  ({ id, data, tipo: "compra", classe: "acao", ativo: "PETR4", qtd: qty, preco: price, ...extra });
const sale = (id: string, data: string, qty: number, price: number): Trade =>
  ({ id, data, tipo: "venda", classe: "acao", ativo: "PETR4", qtd: qty, preco: price });

describe("serieDaPosicao", () => {
  it("acompanha quantidade, valor aplicado, saldo e proventos dia a dia", () => {
    const ops = [purchase("1", "2026-01-05", 10, 10), sale("2", "2026-01-08", 4, 12)];
    const dividends: Dividend[] = [{ id: "p", data: "2026-01-06", ativo: "PETR4", tipo: "dividendo", valor: 5 }];
    const closing = [
      { data: "2026-01-02", fechamento: 9 },   // antes da primeira compra: fica fora
      { data: "2026-01-05", fechamento: 11 },
      { data: "2026-01-06", fechamento: 12 },
      { data: "2026-01-08", fechamento: 13 },
    ];
    const s = positionSeries(ops, dividends, closing, "PETR4");
    expect(s.map(p => p.date)).toEqual(["2026-01-05", "2026-01-06", "2026-01-08"]);
    expect(s[0]).toMatchObject({ qty: 10, cost: 100, averagePrice: 10, balance: 110, dividends: 0 });
    expect(s[1]).toMatchObject({ qty: 10, cost: 100, dividends: 5, discounted: 95, averagePriceWithDividends: 9.5, balance: 120 });
    // venda de 4 com custo médio de 10: sobram 6 ações a 10 (custo 60)
    expect(s[2]).toMatchObject({ qty: 6, cost: 60, averagePrice: 10, balance: 78, dividends: 5, averagePriceWithDividends: 9.166666666666666 });
  });

  it("sem operações do ativo, não há série", () => {
    expect(positionSeries([purchase("1", "2026-01-05", 10, 10)], [], [{ data: "2026-01-05", fechamento: 11 }], "VALE3")).toEqual([]);
  });
});

describe("ativosComOperacao", () => {
  it("lista quem ainda está na carteira antes dos que já saíram", () => {
    const ops = [purchase("1", "2026-01-05", 10, 10), purchase("2", "2026-01-06", 3, 5, { ativo: "VALE3" }),
      sale("3", "2026-02-01", 3, 6, ), { ...sale("4", "2026-02-02", 3, 6), ativo: "VALE3" }];
    const list = assetsWithTrades(ops);
    expect(list.map(a => a.asset)).toEqual(["PETR4", "VALE3"]);
    expect(list[0].qty).toBe(10 - 3);
    expect(list[1].qty).toBe(0);
  });
});
