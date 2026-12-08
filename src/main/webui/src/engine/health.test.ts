import { describe, expect, it } from "vitest";
import {
  evaluateCashFlows, costToSell, computeAllocation, chooseAssets, fgc, assetCashFlows, DEFAULT_TARGETS, overallScore, contributionPlan, reserve,
  assetSignals, fixedIncomeSignals, suggestSwaps, maturities, xirr, type AnalyzedAsset, type TargetClass,
} from "./index";

const vals = (o: Partial<Record<TargetClass, number>>) => ({ rf: 0, acao: 0, fii: 0, exterior: 0, cripto: 0, ...o });
// CDI de 0,04% ao dia útil, uma linha por dia corrido (suficiente para os testes)
const cdi = (de: string, until: string): [string, number][] => {
  const r: [string, number][] = [];
  for (let d = new Date(de + "T12:00:00"); d <= new Date(until + "T12:00:00"); d.setDate(d.getDate() + 1)) if (d.getDay() % 6) r.push([d.toLocaleDateString("sv-SE"), 0.04]);
  return r;
};

describe("xirr", () => {
  it("acha 10% ao ano em um ano", () => {
    expect(xirr([{ date: "2025-01-01", amount: -1000 }, { date: "2026-01-01", amount: 1100 }])!).toBeCloseTo(10, 1);
  });
  it("sem aporte ou período curto, null", () => {
    expect(xirr([{ date: "2025-01-01", amount: 100 }])).toBeNull();
    expect(xirr([{ date: "2026-01-01", amount: -100 }, { date: "2026-01-10", amount: 101 }])).toBeNull();
  });
});

describe("distribuicao", () => {
  it("calcula desvio e quanto falta aportar sem vender", () => {
    const d = computeAllocation(vals({ rf: 50, acao: 50 }), DEFAULT_TARGETS);
    expect(d.total).toBe(100);
    expect(d.rows.find(l => l.assetClass === "rf")!.deviation).toBeCloseTo(25);
    // rf está 2× a meta: o total precisa chegar a 200 para as outras classes alcançarem a meta
    expect(d.rows.find(l => l.assetClass === "acao")!.missing).toBeCloseTo(20);
    expect(d.rows.find(l => l.assetClass === "rf")!.missing).toBe(0);
  });
});

describe("planoAporte", () => {
  it("a reserva vem primeiro", () => {
    const p = contributionPlan(1000, vals({ rf: 100, acao: 100, fii: 100 }), DEFAULT_TARGETS, 600);
    expect(p.find(x => x.assetClass === "rf")!.reserve).toBe(600);
    expect(p.reduce((s, x) => s + x.amount, 0)).toBeCloseTo(1000);
  });
  it("sem reserva, vai para quem está mais abaixo da meta", () => {
    const p = contributionPlan(1000, vals({ rf: 500, acao: 100, fii: 100, exterior: 50, cripto: 50 }), DEFAULT_TARGETS, 0);
    const v = (c: TargetClass) => p.find(x => x.assetClass === c)!.amount;
    expect(v("rf")).toBe(0);
    expect(v("acao")).toBeGreaterThan(v("fii"));
    expect(p.reduce((s, x) => s + x.amount, 0)).toBeCloseTo(1000);
  });
  it("tudo na meta divide pelas metas", () => {
    const p = contributionPlan(100, vals({ rf: 25, acao: 35, fii: 25, exterior: 10, cripto: 5 }), DEFAULT_TARGETS, 0);
    expect(p.find(x => x.assetClass === "acao")!.amount).toBeCloseTo(35);
  });
});

describe("escolheAtivos", () => {
  const c = (o: object) => ({ ticker: "A", kind: "fii" as const, score: 80, price: 10, weight: 0.05, severe: 0, owned: true, pvp: 0.95, ...o });
  it("descarta nota baixa, alerta grave e concentração", () => {
    const r = chooseAssets([c({ ticker: "X", score: 55 }), c({ ticker: "Y", severe: 1 }), c({ ticker: "Z", weight: 0.2 }), c({ ticker: "OK" })], 1000);
    expect(r.map(x => x.ticker)).toEqual(["OK"]);
    expect(r[0].qty).toBe(100);
  });
  it("divide entre até 3 e respeita o preço da cota", () => {
    const r = chooseAssets([c({ ticker: "A" }), c({ ticker: "B", score: 78 }), c({ ticker: "C", score: 76 }), c({ ticker: "D", score: 74 })], 300);
    expect(r).toHaveLength(3);
    expect(r.every(x => x.qty === 10)).toBe(true);
    expect(chooseAssets([c({ price: 500 })], 100)).toEqual([]);
  });
});

describe("avaliaFluxos", () => {
  const series = cdi("2024-01-01", "2026-01-01");
  it("ativo que rendeu menos que o CDI líquido fica abaixo", () => {
    const a = evaluateCashFlows([{ date: "2024-01-02", amount: -1000 }], 1050, series, "2026-01-01");
    expect(a.verdict).toBe("abaixo");
    expect(a.spread!).toBeLessThan(-2);
    expect(a.vsCdi!).toBeLessThan(0);
    expect(a.gain).toBe(50);
  });
  it("ativo que rendeu bem mais que o CDI compensa", () => {
    const a = evaluateCashFlows([{ date: "2024-01-02", amount: -1000 }], 1800, series, "2026-01-01");
    expect(a.verdict).toBe("compensando");
    expect(a.vsCdi!).toBeGreaterThan(0);
  });
  it("proventos contam como retorno", () => {
    const without = evaluateCashFlows([{ date: "2024-01-02", amount: -1000 }], 1000, series, "2026-01-01");
    const withValue = evaluateCashFlows([{ date: "2024-01-02", amount: -1000 }, { date: "2025-01-02", amount: 300 }], 1000, series, "2026-01-01");
    expect(withValue.gain - without.gain).toBe(300);
    expect(withValue.annual!).toBeGreaterThan(without.annual!);
  });
  it("posse curta não recebe veredicto", () => {
    expect(evaluateCashFlows([{ date: "2025-12-01", amount: -1000 }], 1100, series, "2026-01-01").verdict).toBe("cedo");
  });
});

describe("fluxosDoAtivo", () => {
  it("compra, venda e provento; saldo inicial marca incompleto", () => {
    const ops = [
      { id: "1", data: "2025-01-02", tipo: "compra", classe: "acao", ativo: "A", qtd: 10, preco: 10, taxas: 1 },
      { id: "2", data: "2025-06-02", tipo: "venda", classe: "acao", ativo: "A", qtd: 5, preco: 12, taxas: 1 },
      { id: "3", data: "2024-01-02", tipo: "compra", classe: "acao", ativo: "B", qtd: 1, preco: 1, inicial: true },
    ] as never[];
    const r = assetCashFlows(ops, [{ id: "p", data: "2025-07-01", ativo: "A", tipo: "dividendo", valor: 5, irRetido: 1 }], "A");
    expect(r.cashFlows.map(f => f.amount)).toEqual([-101, 59, 4]);
    expect(r.incomplete).toBe(false);
    expect(assetCashFlows(ops, [], "B").incomplete).toBe(true);
  });
});

describe("custoDeVender", () => {
  it("ação dentro da isenção, acima dela, FII e prejuízo", () => {
    expect(costToSell("acao", 5000, 10000).exempt).toBe(true);
    expect(costToSell("acao", 5000, 10000, 15000).tax).toBeCloseTo(750);
    expect(costToSell("fii", 5000, 10000).tax).toBeCloseTo(1000);
    const p = costToSell("acao", 10000, 8000);
    expect(p.loss).toBe(true); expect(p.tax).toBe(0);
  });
});

describe("sinais", () => {
  it("nota baixa persistente é alta; queda de preço sozinha não gera nada", () => {
    const s = assetSignals({ ticker: "X", kind: "acao", score: 30, previousScores: [35], weight: 0.05 });
    expect(s.find(x => x.id === "X-nota")!.severity).toBe("high");
    expect(assetSignals({ ticker: "Y", kind: "acao", score: 80, weight: 0.05, evaluation: null })).toEqual([]);
  });
  it("armadilhas de FII e concentração", () => {
    const s = assetSignals({ ticker: "F", kind: "fii", score: 60, weight: 0.2, fund: { dy: 0.18, ffoYield: 0.1, pvp: 0.4 } });
    expect(s.map(x => x.id.split("-").slice(1).join("-")).sort()).toEqual(["dy", "ffo", "peso", "pvp"]);
  });
  it("título prefixado que já rendeu 80% do ganho pede revisão; CDI não", () => {
    const rates = { cdi: cdi("2023-01-01", "2026-06-01"), ipca: [["2025-01-01", 0.4]] as [string, number][] };
    const t = { id: "t", nome: "Pré", tipo: "CDB", idx: "pre" as const, taxa: 12, aplicado: 1000, data: "2023-01-02", venc: "2026-09-01" };
    const today = "2026-06-01";
    expect(fixedIncomeSignals(t, rates, today, 1380).some(x => x.id.endsWith("-80"))).toBe(true);
    expect(fixedIncomeSignals({ ...t, idx: "cdi" }, rates, today, 1380).some(x => x.id.endsWith("-80"))).toBe(false);
    expect(fixedIncomeSignals({ ...t, venc: "2026-07-01" }, rates, today, 1380).some(x => x.id.endsWith("-vence"))).toBe(true);
  });
});

describe("sugerirTrocas", () => {
  const base = { kind: "fii" as const, fiiType: "tijolo" as const, price: 10, assetClass: "fii" as const, severe: 0, weight: 0.05 };
  const a: AnalyzedAsset = { ...base, ticker: "FRACO11", score: 35, dy: 0.06, value: 10000, cost: 8000, owned: true };
  const b: AnalyzedAsset = { ...base, ticker: "FORTE11", score: 80, dy: 0.10, value: 0, cost: 0, owned: false };
  it("sugere o substituto e calcula em quanto tempo a renda extra paga o IR", () => {
    const [t] = suggestSwaps([a, b]);
    expect(t.to).toBe("FORTE11");
    expect(t.cost.tax).toBeCloseTo(400); // 20% de 2000
    expect(t.years!).toBeCloseTo(400 / (9600 * 0.10 - 600), 3);
    expect(t.verdict).toBe("vale");
  });
  it("não sugere quando o substituto não rende mais e a nota pouco muda", () => {
    const [t] = suggestSwaps([{ ...a, score: 49, dy: 0.1 }, { ...b, score: 65, dy: 0.08 }]);
    expect(t.verdict).toBe("nao-vale");
  });
  it("ignora substituto de outro setor ou com alerta grave", () => {
    const x: AnalyzedAsset = { ...a, kind: "acao", sector: "Energia", assetClass: "acao" };
    expect(suggestSwaps([x, { ...x, ticker: "Y", sector: "Bancos", score: 90, owned: false, value: 0 }])).toEqual([]);
    expect(suggestSwaps([a, { ...b, severe: 1 }])).toEqual([]);
  });
});

describe("saúde: reserva, FGC, vencimentos e nota geral", () => {
  it("reserva em meses e o que falta", () => {
    const r = reserve(12000, 3000, 6);
    expect(r.current).toBe(4); expect(r.gap).toBe(6000); expect(r.score).toBe(67);
    expect(reserve(1, 0, 6).score).toBeNull();
  });
  it("FGC soma por instituição, ignora acentos e deixa Tesouro de fora", () => {
    const r = fgc([
      { instituicao: "Banco Pão", tipo: "CDB", valor: 200_000 }, { instituicao: "banco pao", tipo: "LCI", valor: 100_000 },
      { instituicao: "Banco Pão", tipo: "Tesouro Selic", valor: 500_000 }, { tipo: "CDB", valor: 10_000 },
    ]);
    expect(r.rows).toHaveLength(1);
    expect(r.excessAmount).toBe(50_000);
    expect(r.withoutInstitution).toBe(10_000);
  });
  it("vencimentos por ano", () => {
    const v = maturities([{ venc: "2027-05-01", valor: 300 }, { venc: "2027-08-01", valor: 100 }, { venc: "2030-01-01", valor: 100 }, { valor: 50 }]);
    expect(v.largest).toBeCloseTo(0.8); expect(v.withoutMaturity).toBe(1);
  });
  it("nota geral ignora o que não tem dado", () => {
    expect(overallScore([{ id: "a", name: "a", score: 100, weight: 1, summary: "", action: null }, { id: "b", name: "b", score: null, weight: 9, summary: "", action: null }])).toBe(100);
    expect(overallScore([])).toBeNull();
  });
});
