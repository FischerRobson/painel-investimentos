// Trades, average price and income tax: cases checked by hand.
import { describe, expect, test } from "vitest";
import {
  computeForeignTax, computeIncomeTax, taxAssets, isTradingDay, processTrades, portfolioQuantities, governed, yearIncomeOf, profitability,
  suggestDividends, lastBusinessDay, type Trade,
} from "./trades";

let n = 0;
const op = (data: string, kind: Trade["tipo"], asset: string, qty: number, price: number, extra: Partial<Trade> = {}): Trade =>
  ({ id: String(++n), data, tipo: kind, classe: "acao", ativo: asset, qtd: qty, preco: price, ...extra });

describe("preço médio e lucro realizado", () => {
  test("compras com taxas formam o preço médio; venda não muda o preço médio", () => {
    const { positions, realized: realizedItems } = processTrades([
      op("2026-01-05", "compra", "ITSA4", 100, 10, { taxas: 2 }),
      op("2026-02-05", "compra", "ITSA4", 100, 12),
      op("2026-03-05", "venda", "ITSA4", 50, 13, { taxas: 1 }),
    ]);
    const p = positions.ITSA4;
    expect(p.qty).toBe(150);
    expect(p.averagePrice).toBeCloseTo(2202 / 200);
    expect(realizedItems).toHaveLength(1);
    expect(realizedItems[0]).toMatchObject({ qty: 50, sale: 650, net: 649, dayTrade: false });
    expect(realizedItems[0].profit).toBeCloseTo(649 - 50 * 11.01);
  });

  test("zerou a posição, o preço médio recomeça", () => {
    const { positions } = processTrades([
      op("2026-01-05", "compra", "WEGE3", 10, 40), op("2026-01-10", "venda", "WEGE3", 10, 50), op("2026-02-01", "compra", "WEGE3", 10, 30),
    ]);
    expect(positions.WEGE3.averagePrice).toBe(30);
  });

  test("desdobramento, grupamento e bonificação", () => {
    const { positions } = processTrades([
      op("2026-01-05", "compra", "BBAS3", 100, 50),
      { id: "d", data: "2026-02-01", tipo: "desdobramento", classe: "acao", ativo: "BBAS3", fator: 2 },
      op("2026-03-01", "bonificacao", "BBAS3", 20, 10), // 20 shares at an assigned cost of R$ 10
      { id: "g", data: "2026-04-01", tipo: "grupamento", classe: "acao", ativo: "BBAS3", fator: 10 },
    ]);
    expect(positions.BBAS3.qty).toBeCloseTo(22);
    expect(positions.BBAS3.cost).toBeCloseTo(5200);
  });

  test("vender mais do que tem vira aviso, e só a quantidade em carteira é realizada", () => {
    const r = processTrades([op("2026-01-05", "compra", "PETR4", 10, 30), op("2026-01-06", "venda", "PETR4", 15, 32)]);
    expect(r.alerts[0]).toContain("PETR4");
    expect(r.realized[0].qty).toBe(10);
    expect(r.realized[0].sale).toBeCloseTo(320);
  });

  test("day trade: a parte casada no dia usa os preços do dia; o resto fica na posição", () => {
    const { positions, realized: realizedItems } = processTrades([
      op("2026-01-05", "compra", "VALE3", 100, 60),
      op("2026-01-06", "compra", "VALE3", 50, 62),
      op("2026-01-06", "venda", "VALE3", 30, 63),
    ]);
    expect(realizedItems).toEqual([expect.objectContaining({ dayTrade: true, qty: 30, profit: 30 })]);
    expect(positions.VALE3.qty).toBe(120);
    expect(positions.VALE3.cost).toBeCloseTo(6000 + 20 * 62);
  });

  test("exterior em reais pelo câmbio de cada data; cripto sem day trade", () => {
    const r = processTrades([
      op("2026-01-05", "compra", "AAPL", 10, 200, { classe: "exterior", cambio: 5 }),
      op("2026-06-05", "venda", "AAPL", 10, 200, { classe: "exterior", cambio: 5.5 }),
      op("2026-03-05", "compra", "BTC", 1, 300_000, { classe: "cripto" }),
      op("2026-03-05", "venda", "BTC", 0.5, 310_000, { classe: "cripto" }),
    ]);
    expect(r.realized.find(x => x.asset === "AAPL")!.profit).toBeCloseTo(1000); // fx only
    expect(r.realized.find(x => x.asset === "BTC")).toMatchObject({ dayTrade: false, profit: 5000 });
  });
});

describe("imposto de renda mensal", () => {
  test("ações: vendas até R$ 20 mil no mês são isentas; acima, 15% com IRRF abatido", () => {
    const ops = [
      op("2026-01-02", "compra", "ITSA4", 2000, 10),
      op("2026-02-10", "venda", "ITSA4", 1000, 15), // sells R$ 15k: exempt
      op("2026-03-10", "venda", "ITSA4", 1000, 25), // vende R$ 25 mil: lucro R$ 15 mil tributado
    ];
    const [fev, mar] = computeIncomeTax(processTrades(ops).realized);
    expect(fev).toMatchObject({ exemptStocks: true, stockProfit: 5000, commonBase: 0, equityDarf: 0 });
    expect(mar.exemptStocks).toBe(false);
    expect(mar.commonBase).toBe(15_000);
    expect(mar.equityTax).toBeCloseTo(2250);
    expect(mar.withholdingTax).toBeCloseTo(25_000 * 0.00005);
    expect(mar.equityDarf).toBeCloseTo(2250 - 1.25 - 15_000 * 0.00005); // February's withholding (exempt month) stays as credit
    expect(mar.dueDate).toBe("2026-04-30");
  });

  test("prejuízo compensa lucros futuros da mesma categoria, mesmo vindo de mês isento", () => {
    const ops = [
      op("2026-01-02", "compra", "ITSA4", 1000, 10), op("2026-01-02", "compra", "BOVA11", 100, 100, { classe: "etf" }),
      op("2026-02-10", "venda", "ITSA4", 1000, 8),                    // R$ 2,000 loss, R$ 8k of sales
      op("2026-03-10", "venda", "BOVA11", 100, 130, { classe: "etf" }), // ETF: lucro de R$ 3.000, sem isenção
    ];
    const [fev, mar] = computeIncomeTax(processTrades(ops).realized);
    expect(fev.commonLoss).toBe(2000);
    expect(mar.commonBase).toBe(1000);
    expect(mar.commonLoss).toBe(0);
  });

  test("FII: 20% e prejuízo só de FII; imposto abaixo de R$ 10 acumula para o mês seguinte", () => {
    const ops = [
      op("2026-01-02", "compra", "KNRI11", 10, 150, { classe: "fii" }),
      op("2026-02-10", "venda", "KNRI11", 5, 158, { classe: "fii" }), // profit 40 → 8 of tax (minus withholding)
      op("2026-03-10", "venda", "KNRI11", 5, 160, { classe: "fii" }), // lucro 50 → 10
    ];
    const [fev, mar] = computeIncomeTax(processTrades(ops).realized);
    expect(fev.equityDarf).toBe(0);
    expect(fev.equityAccum).toBeCloseTo(8 - 790 * 0.00005);
    expect(mar.equityDarf).toBeCloseTo(fev.equityAccum + 10 - 800 * 0.00005);
  });

  test("day trade: 20% com IRRF de 1% do lucro", () => {
    const ops = [op("2026-05-04", "compra", "PETR4", 1000, 30), op("2026-05-04", "venda", "PETR4", 1000, 31)];
    const [may] = computeIncomeTax(processTrades(ops).realized);
    expect(may.dayTradeBase).toBe(1000);
    expect(may.equityTax).toBeCloseTo(200);
    expect(may.withholdingTax).toBeCloseTo(10);
  });

  test("cripto: isenta até R$ 35 mil de vendas no mês; acima, 15% do ganho", () => {
    const ops = [
      op("2026-01-02", "compra", "BTC", 1, 200_000, { classe: "cripto" }),
      op("2026-02-10", "venda", "BTC", 0.1, 300_000, { classe: "cripto" }), // R$ 30k: exempt
      op("2026-03-10", "venda", "BTC", 0.2, 300_000, { classe: "cripto" }), // R$ 60 mil: ganho de R$ 20 mil
    ];
    const [fev, mar] = computeIncomeTax(processTrades(ops).realized);
    expect(fev).toMatchObject({ exemptCrypto: true, cryptoDarf: 0 });
    expect(mar.cryptoTax).toBeCloseTo(3000);
    expect(mar.cryptoDarf).toBeCloseTo(3000);
    expect(mar.equityTax).toBe(0);
  });

  test("exterior: ganho anual, perdas compensam o ano seguinte", () => {
    const ext = (data: string, kind: Trade["tipo"], qty: number, price: number) => op(data, kind, "AAPL", qty, price, { classe: "exterior", cambio: 5 });
    const years = computeForeignTax(processTrades([
      ext("2025-01-05", "compra", 10, 200), ext("2025-06-05", "venda", 5, 180), // loses R$ 500
      ext("2026-06-05", "venda", 5, 300),                                       // ganha R$ 2.500
    ]).realized);
    expect(years).toEqual([
      { year: 2025, profit: -500, base: 0, tax: 0, loss: 500 },
      { year: 2026, profit: 2500, base: 2000, tax: 300, loss: 0 },
    ]);
  });
});

describe("declaração anual", () => {
  test("bens e direitos pelo custo em 31/12, com grupo e código", () => {
    const ops = [
      op("2025-03-05", "compra", "ITSA4", 100, 10), op("2026-03-05", "compra", "ITSA4", 100, 12),
      op("2026-02-05", "compra", "KNRI11", 10, 150, { classe: "fii" }), op("2026-04-01", "compra", "BTC", 0.01, 300_000, { classe: "cripto" }),
    ];
    const belongings = taxAssets(ops, 2026);
    const itsa = belongings.find(b => b.asset === "ITSA4")!;
    expect(itsa).toMatchObject({ qtyBefore: 100, costBefore: 1000, qty: 200, cost: 2200, group: "03 – Participações societárias", code: "01 – Ações" });
    expect(itsa.description).toContain("custo médio de R$ 11,00");
    expect(belongings.find(b => b.asset === "KNRI11")!.code).toContain("03 – Fundos de investimento imobiliário");
    expect(belongings.find(b => b.asset === "BTC")!.code).toBe("01 – Bitcoin");
  });

  test("rendimentos: proventos por tipo e lucro isento de ações", () => {
    const ops = [op("2026-01-02", "compra", "ITSA4", 1000, 10), op("2026-02-10", "venda", "ITSA4", 500, 12)];
    const r = yearIncomeOf([
      { id: "1", data: "2026-03-01", ativo: "ITSA4", tipo: "dividendo", valor: 50 },
      { id: "2", data: "2026-04-01", ativo: "ITSA4", tipo: "jcp", valor: 85, irRetido: 15 },
      { id: "3", data: "2026-04-15", ativo: "KNRI11", tipo: "rendimento", valor: 9 },
      { id: "4", data: "2025-04-15", ativo: "KNRI11", tipo: "rendimento", valor: 9 },
    ], processTrades(ops).realized, 2026);
    expect(r.dividends).toEqual([{ asset: "ITSA4", amount: 50 }]);
    expect(r.jcp).toEqual([{ asset: "ITSA4", amount: 85, withheldTax: 15 }]);
    expect(r.fiiIncome).toEqual([{ asset: "KNRI11", amount: 9 }]);
    expect(r.exemptStockProfit).toBe(1000);
  });
});

describe("proventos sugeridos, rentabilidade e datas", () => {
  test("pagamento × quantidade na véspera da data-ex; não repete o que já foi lançado", () => {
    const ops = [op("2026-01-02", "compra", "ITSA4", 100, 10), op("2026-03-10", "compra", "ITSA4", 100, 10)];
    const hist = { ITSA4: [{ date: "2026-03-10", amount: 0.5 }, { date: "2026-04-10", amount: 0.5 }] };
    const sug = suggestDividends(ops, hist, []);
    expect(sug.map(s => [s.data, s.valor])).toEqual([["2026-04-10", 100], ["2026-03-10", 50]]);
    expect(suggestDividends(ops, hist, [{ id: "x", data: "2026-04-15", ativo: "ITSA4", tipo: "dividendo", valor: 100 }])).toHaveLength(1);
  });

  test("rentabilidade desconta aportes e retiradas", () => {
    // 1000 → earns 10% → 1100; contribution of 900 → 2000; earns 5% → 2100
    const r = profitability(
      [{ date: "2026-01-01", value: 1000 }, { date: "2026-01-02", value: 1100 }, { date: "2026-01-03", value: 2000 }, { date: "2026-01-04", value: 2100 }],
      [{ date: "2026-01-03", amount: 900 }],
    );
    expect(r.total).toBeCloseTo((1.1 * 1.05 - 1) * 100);
  });

  test("dias de pregão e vencimento do DARF", () => {
    expect(isTradingDay("2026-11-20")).toBe(false);
    expect(isTradingDay("2026-02-17")).toBe(false); // Carnival
    expect(isTradingDay("2026-02-18")).toBe(true);
    expect(lastBusinessDay("2026-12")).toBe("2026-12-30");
    expect(lastBusinessDay("2026-05")).toBe("2026-05-29");
  });

  test("quantidades para a carteira", () => {
    expect(portfolioQuantities([
      op("2026-01-02", "compra", "ITSA4", 100, 10), op("2026-01-03", "venda", "ITSA4", 40, 10),
      op("2026-01-02", "compra", "ETH", 0.5, 10_000, { classe: "cripto" }),
    ])).toEqual({ acoesFiis: { ITSA4: 60 }, cripto: { ETH: 0.5 } });
  });

  test("fracionário entra no lote padrão: quantidade, preço médio e ativos governados", () => {
    const ops = [
      op("2026-01-02", "compra", "EGIE3", 50, 30), op("2026-01-03", "compra", "EGIE3F", 10, 24),
      op("2026-01-04", "venda", "EGIE3F", 5, 26),
    ];
    expect(portfolioQuantities(ops)).toEqual({ acoesFiis: { EGIE3: 55 }, cripto: {} });
    expect(processTrades(ops).positions.EGIE3.averagePrice).toBeCloseTo(29, 6);
    expect([...governed(ops).equities].sort()).toEqual(["EGIE3", "EGIE3F"]);
  });
});

describe("estorno e operações de renda fixa e moedas", () => {
  test("operação estornada e o estorno ficam fora do preço médio, do lucro e das quantidades", async () => {
    const { reversal } = await import("./trades");
    const wrong = op("2026-02-01", "venda", "ITSA4", 100, 15);
    const ops = [op("2026-01-05", "compra", "ITSA4", 100, 10), wrong, reversal(wrong, { id: "e1", data: "2026-02-02" })];
    const { positions, realized: realizedItems } = processTrades(ops);
    expect(positions.ITSA4.qty).toBe(100);
    expect(realizedItems).toEqual([]);
    expect(portfolioQuantities(ops).acoesFiis).toEqual({ ITSA4: 100 });
  });

  test("aplicações e resgates de renda fixa e moedas não entram nas posições de renda variável", () => {
    const { positions } = processTrades([
      { id: "a", data: "2026-01-05", tipo: "aplicacao", classe: "rf", ativo: "cdb", qtd: 1000, titulo: { nome: "CDB", tipo: "CDB", idx: "cdi", taxa: 100 } },
      { id: "m", data: "2026-01-05", tipo: "compra", classe: "moeda", ativo: "USD", qtd: 10, valor: 55 },
    ]);
    expect(positions).toEqual({});
  });

  test("fluxos para a rentabilidade: aplicação entra, resgate sai pelo valor recebido; estornadas não contam", async () => {
    const { cashFlowsFromTrades, reversal } = await import("./trades");
    const applies: Trade = { id: "a", data: "2026-01-05", tipo: "aplicacao", classe: "rf", ativo: "cdb", qtd: 1000, valor: 1000, inicial: true,
      titulo: { nome: "CDB", tipo: "CDB", idx: "cdi", taxa: 100 } };
    const redemption: Trade = { id: "r", data: "2026-03-05", tipo: "resgate", classe: "rf", ativo: "cdb", qtd: 1000, valor: 1030 };
    const wrongPurchase = op("2026-02-01", "compra", "ITSA4", 10, 10);
    expect(cashFlowsFromTrades([applies, redemption, wrongPurchase, reversal(wrongPurchase, { id: "e", data: "2026-02-02" })], [])).toEqual([
      { date: "2026-01-05", amount: 1000 }, { date: "2026-03-05", amount: -1030 },
    ]);
  });
});
