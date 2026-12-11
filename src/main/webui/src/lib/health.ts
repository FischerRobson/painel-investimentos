import {
  analyzeStock, analyzeFii, evaluateCashFlows, TARGET_CLASSES, costToSell, computeAllocation, chooseAssets, fgc, assetCashFlows, DEFAULT_RESERVE_MONTHS,
  DEFAULT_BAND, DEFAULT_TARGETS, concentrationScore, overallScore, linearScore, targetsScore, contributionPlan, grahamPrice, processTrades, reserve, assetSignals, fixedIncomeSignals,
  suggestSwaps, fiiType, maturities, lotTicker,
  type Evaluation, type Candidate, type AssetClass, type TargetClass, type Purchase, type Fundamentals, type ClassRow, type Trade, type ContributionPart,
  type Dividend, type Signal, type SubScore, type BcbRates, type Swap, type Sellable,
} from "../engine";
import type { Composition } from "./composition";

export type FundamentalsItem = { ticker: string; name?: string; sector?: string; industry?: string; price?: number | null; fund?: (Fundamentals & { kind?: string }) | null; error?: string };
export type MonthRecord = { geral: number | null; ativos: Record<string, number> };
export type HealthPrefs = { metas: Record<TargetClass, number>; meses: number; candidatos: string; aporte: string; banda: number; hist: Record<string, MonthRecord> };
export const HEALTH_PREF: HealthPrefs = { metas: DEFAULT_TARGETS, meses: DEFAULT_RESERVE_MONTHS, candidatos: "", aporte: "", banda: DEFAULT_BAND, hist: {} };

export type AssetRow = {
  ticker: string; name: string; kind: "acao" | "fii" | "cripto" | "exterior" | "rf"; value: number; weight: number; score: number | null; coverage: number | null;
  evaluation: Evaluation | null; withoutTrades: boolean; incomplete: boolean; signals: Signal[]; netSaleValue: number | null;
};
export type Health = {
  values: Record<TargetClass, number>; rows: ClassRow[]; total: number;
  subs: SubScore[]; overall: number | null; reserve: ReturnType<typeof reserve> & { liquid: number; months: number };
  fgc: ReturnType<typeof fgc>; maturing: ReturnType<typeof maturities>;
  assets: AssetRow[]; signals: Signal[]; swaps: Swap[];
  contribution: { parts: ContributionPart[]; purchases: Record<string, Purchase[]> } | null;
  income: { dividends12m: number; portfolioDy: number | null };
  record: MonthRecord;
  sellables: Sellable[];
  unquoted: string[]; // assets without a value right now: leaving them out would make the rebalance wrong
};

export const monthOfDate = (iso: string) => iso.slice(0, 7);
const ORDER = { high: 0, medium: 1, info: 2 } as const;
// Emergency reserve: Tesouro Selic or a daily-liquidity bond that has not matured
const countsInReserve = (t: { tipo: string; liquidezDiaria?: boolean; venc?: string | null }, today: string): boolean =>
  (t.tipo === "Tesouro Selic" || !!t.liquidezDiaria) && !(t.venc && t.venc <= today);

export function computeHealth({ composition, items, rates, today, fixedCost, prefs, trades, dividends }: {
  composition: Composition; items: Record<string, FundamentalsItem>; rates: BcbRates | null; today: string; fixedCost: number | null;
  prefs: HealthPrefs; trades: Trade[]; dividends: Dividend[];
}): Health {
  const cdi = rates?.cdi ?? [];
  const values = {
    rf: composition.fixedIncomeValue, acao: composition.stocksValue - composition.foreignValue, fii: composition.fiisValue, exterior: composition.foreignValue, cripto: composition.cryptoValue,
  } as Record<TargetClass, number>;
  const allocation = computeAllocation(values, prefs.metas);
  const total = allocation.total;
  const weight = (v: number) => total ? v / total : 0;
  const { positions, realized: realizedItems } = processTrades(trades);
  const month = monthOfDate(today);
  const monthStockSales = realizedItems.filter(r => r.assetClass === "acao" && !r.dayTrade && monthOfDate(r.date) === month).reduce((s, r) => s + r.sale, 0);
  const earlier = (t: string) => Object.keys(prefs.hist).filter(m => m < month).sort().reverse().map(m => prefs.hist[m].ativos[t]).filter((n): n is number => n != null);

  const analyze = (t: string) => {
    const it = items[t], f = it?.fund;
    if (!f) return null;
    return f.kind === "fii" ? analyzeFii(f, { name: it.name }) : analyzeStock(f);
  };
  const classOf = (t: string, fallback: AssetClass): AssetClass => positions[t]?.assetClass ?? fallback;
  const SEVERE = ["dy", "ffo", "pvp", "nota"];

  const assets: AssetRow[] = [];
  const sellables: Sellable[] = [];
  for (const r of [...composition.equities, ...composition.cryptoRows]) {
    if (!r.value) continue;
    const crypto = r.kind === "cr", fii = r.type === "FII", ext = r.type === "Exterior";
    const kind: AssetRow["kind"] = crypto ? "cripto" : fii ? "fii" : ext ? "exterior" : "acao";
    const a = crypto ? null : analyze(r.t), it = items[r.t], position = positions[r.t];
    const hasOps = trades.some(o => lotTicker(o.ativo) === r.t);
    const assetClass = classOf(r.t, crypto ? "cripto" : fii ? "fii" : ext ? "exterior" : "acao");
    // without trades the cost is unknown; with trades, the tax of selling today (no exemption) comes off the value to compare with the net CDI
    const sale = hasOps && position ? costToSell(assetClass, position.cost, r.value, Infinity) : null;
    const { cashFlows, incomplete } = assetCashFlows(trades, dividends, r.t);
    const av = hasOps && sale ? evaluateCashFlows(cashFlows, sale.net, cdi, today) : null;
    const score = a?.score ?? null;
    const signals = assetSignals({
      ticker: r.t, kind: fii ? "fii" : crypto || ext ? "outro" : "acao", score, previousScores: earlier(r.t), weight: weight(r.value),
      fund: it?.fund ?? null, price: r.price, evaluation: av,
    });
    sellables.push({
      id: r.t, name: r.t, assetClass: kind as TargetClass, value: r.value, score, units: r.q, fractional: crypto, taxClass: assetClass,
      cost: hasOps && position ? position.cost : null, withheldTax: 0, reserve: false, block: null,
      warning: incomplete ? "o preço médio vem do saldo inicial lançado: confira antes de vender" : null,
    });
    assets.push({ ticker: r.t, name: it?.name ?? r.t, kind, value: r.value, weight: weight(r.value), score, coverage: a?.coverage ?? null, evaluation: av, withoutTrades: !hasOps, incomplete, signals, netSaleValue: sale?.net ?? null });
  }

  for (const t of composition.fixedIncomeRows) {
    if (!t.calc) continue;
    const amount = t.calc.net;
    const av = evaluateCashFlows([{ date: t.data, amount: -t.aplicado }], amount, cdi, today);
    const signals = rates ? fixedIncomeSignals(t, rates, today, amount) : [];
    const matured = !!t.venc && t.venc <= today, treasury = t.tipo.startsWith("Tesouro");
    sellables.push({
      id: t.id, name: t.nome, assetClass: "rf", value: amount, score: null, units: null, fractional: false, taxClass: null, cost: null,
      withheldTax: t.calc.tax, reserve: countsInReserve(t, today),
      block: matured || treasury || t.liquidezDiaria ? null : "título sem liquidez diária (só sai no vencimento)",
      warning: !matured && treasury && t.tipo !== "Tesouro Selic" ? "valor na curva: antes do vencimento o preço é o de mercado (veja Marcação a mercado)" : null,
    });
    assets.push({ ticker: t.nome, name: t.nome, kind: "rf", value: amount, weight: weight(amount), score: null, coverage: null, evaluation: av, withoutTrades: false, incomplete: false, signals, netSaleValue: amount });
  }

  const rv = assets.filter(a => a.kind === "acao" || a.kind === "fii" || a.kind === "exterior" || a.kind === "cripto");
  const largestAsset = Math.max(0, ...rv.map(a => a.weight));
  const bySector = new Map<string, number>();
  for (const a of assets.filter(x => x.kind === "acao")) {
    const s = items[a.ticker]?.sector;
    if (s) bySector.set(s, (bySector.get(s) ?? 0) + a.weight);
  }
  const [maxSector, largestSector] = [...bySector.entries()].sort((a, b) => b[1] - a[1])[0] ?? ["", 0];

  const liquidity = composition.fixedIncomeRows.filter(t => t.calc && countsInReserve(t, today)).reduce((s, t) => s + t.calc!.net, 0);
  const res = { ...reserve(liquidity, fixedCost ?? 0, prefs.meses), liquid: liquidity, months: prefs.meses };
  const fg = fgc(composition.fixedIncomeRows.filter(t => t.calc).map(t => ({ instituicao: t.instituicao, tipo: t.tipo, valor: t.calc!.net })));
  const maturity = maturities(composition.fixedIncomeRows.filter(t => t.calc).map(t => ({ venc: t.venc, valor: t.calc!.net })));
  const withScore = assets.filter(a => a.score != null);
  const scoreValue = withScore.reduce((s, a) => s + a.value, 0);
  const quality = scoreValue ? Math.round(withScore.reduce((s, a) => s + a.score! * a.value, 0) / scoreValue) : null;
  const coveredScore = total ? scoreValue / total : 0;

  const R = (v: number) => "R$ " + v.toLocaleString("pt-BR", { maximumFractionDigits: 0 });
  const P = (v: number) => (v * 100).toFixed(0) + "%";
  const subs: SubScore[] = [
    {
      id: "reserva", name: "Reserva de emergência", weight: 20, score: fixedCost ? res.score : null,
      summary: fixedCost ? `${res.current!.toFixed(1).replace(".", ",")} de ${prefs.meses} meses dos custos fixos (${R(fixedCost)}/mês) em liquidez diária` : "Sem custos fixos no Orçamento para medir",
      action: fixedCost ? (res.gap > 0 ? `Faltam ${R(res.gap)} em Tesouro Selic ou título com liquidez diária.` : null) : "Lance seus custos fixos no Orçamento (área Custos fixos).",
    },
    {
      id: "concentracao", name: "Concentração", weight: 20, score: rv.length ? concentrationScore(largestAsset, largestSector) : null,
      summary: rv.length ? `Maior ativo: ${P(largestAsset)} da carteira${maxSector ? `; maior setor de ações: ${maxSector}, ${P(largestSector)}` : ""}` : "Sem renda variável",
      action: largestAsset > 0.15 ? `Um ativo passa de 15%: direcione os aportes para outros.` : largestSector > 0.35 ? `O setor ${maxSector} passa de 35% da carteira.` : null,
    },
    {
      id: "metas", name: "Alinhamento às metas", weight: 15, score: total ? targetsScore(allocation.rows) : null,
      summary: total ? `Desvio médio de ${(allocation.rows.reduce((s, l) => s + Math.abs(l.deviation), 0) / allocation.rows.length).toFixed(1).replace(".", ",")} p.p. entre as classes` : "Carteira vazia",
      action: total ? "Aportes novos corrigem o desvio sem vender nada (veja “Onde aportar”)." : null,
    },
    {
      id: "qualidade", name: "Qualidade dos ativos", weight: 20, score: quality,
      summary: quality != null ? `Nota média ${quality} (ponderada pelo valor; ${P(coveredScore)} da carteira tem nota)` : "Nenhum ativo com indicadores do Fundamentus",
      action: quality != null && quality < 60 ? "Veja os ativos de nota baixa em “Quem está compensando” e “Trocas”." : null,
    },
    {
      id: "fgc", name: "Limite do FGC", weight: 15, score: fg.covered > 0 ? Math.round(linearScore(fg.excessAmount / fg.covered, 0.3, 0)) : null,
      summary: fg.covered > 0 ? (fg.excessAmount > 0 ? `${R(fg.excessAmount)} acima de R$ 250 mil em ${fg.rows.filter(l => l.excessAmount > 0).length} instituição(ões)` : "Nenhuma instituição passa de R$ 250 mil") + (fg.withoutInstitution ? `; ${R(fg.withoutInstitution)} sem instituição informada` : "") : "Sem CDB, LCI ou LCA",
      action: fg.excessAmount > 0 ? "Divida o excedente em outra instituição ou use Tesouro Direto, que não depende do FGC." : fg.withoutInstitution ? "Informe o banco de cada título para checar o limite." : null,
    },
    {
      id: "vencimentos", name: "Vencimentos", weight: 10, score: maturity.bonds >= 2 ? Math.round(linearScore(maturity.largest, 1, 0.4)) : null,
      summary: maturity.bonds >= 2 ? `Maior ano de vencimento concentra ${P(maturity.largest)} da renda fixa` : "Menos de 2 títulos com vencimento",
      action: maturity.largest > 0.6 && maturity.bonds >= 2 ? "Espalhe os próximos vencimentos (escada) para não reaplicar tudo numa taxa só." : null,
    },
  ];
  const overall = overallScore(subs);

  const has = new Set(assets.map(a => a.ticker));
  const tickers = [...new Set([...assets.filter(a => a.kind === "acao" || a.kind === "fii").map(a => a.ticker), ...prefs.candidatos.split(/[\s,;]+/).map(x => x.trim().toUpperCase()).filter(Boolean)])];
  const analyzed = tickers.flatMap(t => {
    const it = items[t], f = it?.fund, a = analyze(t);
    if (!it || !f || it.error) return [];
    const kind: "acao" | "fii" = f.kind === "fii" ? "fii" : "acao";
    const held = assets.find(x => x.ticker === t);
    const position = positions[t];
    const signals = held?.signals ?? assetSignals({ ticker: t, kind, score: a?.score ?? null, weight: 0, fund: f, price: it.price });
    return [{
      ticker: t, kind, sector: it.sector ?? null, fiiType: kind === "fii" ? fiiType(f.segmento, { properties: f.imoveis, name: it.name }) : null,
      score: a?.score ?? null, dy: f.dy ?? 0, price: it.price ?? 0, value: held?.value ?? 0, cost: position?.cost ?? held?.value ?? 0,
      assetClass: classOf(t, kind), severe: signals.filter(s => SEVERE.some(g => s.id.endsWith("-" + g))).length, weight: held?.weight ?? 0,
      owned: !!held, verdict: held?.evaluation?.verdict, noCost: !!held && (held.withoutTrades || !position),
      pvp: f.pvp ?? null, margemGraham: kind === "acao" && f.pl && f.pvp && it.price ? grahamPrice(it.price, f.pl, f.pvp)?.upside ?? null : null,
    }];
  });
  const swaps = suggestSwaps(analyzed, monthStockSales);

  const contributionAmount = Number(prefs.aporte.replace(",", "."));
  let contribution: Health["contribution"] = null;
  if (contributionAmount > 0 && total >= 0) {
    const parts = contributionPlan(contributionAmount, values, prefs.metas, res.gap);
    const purchases: Record<string, Purchase[]> = {};
    for (const k of ["acao", "fii"] as const) {
      const part = parts.find(p => p.assetClass === k)!;
      if (part.amount <= 0) continue;
      const candidates: Candidate[] = analyzed.filter(x => x.kind === k).map(x => ({
        ticker: x.ticker, kind: x.kind, score: x.score, price: x.price, weight: x.weight, severe: x.severe, sector: x.sector, grahamMargin: x.margemGraham, pvp: x.pvp, owned: x.owned,
      }));
      purchases[k] = chooseAssets(candidates, part.amount);
    }
    contribution = { parts, purchases };
  }

  const equityValue = composition.stocksValue + composition.fiisValue;
  const income = { dividends12m: composition.div12, portfolioDy: equityValue ? composition.div12 / equityValue * 100 : null };

  const signals = assets.flatMap(a => a.signals).sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
  const record: MonthRecord = { geral: overall, ativos: Object.fromEntries(assets.filter(a => a.score != null).map(a => [a.ticker, a.score!])) };
  void has; void TARGET_CLASSES;
  const unquoted = [...[...composition.equities, ...composition.cryptoRows].filter(r => r.q > 0 && r.value == null).map(r => r.t), ...composition.fixedIncomeRows.filter(t => !t.calc).map(t => t.nome)];
  return { values, rows: allocation.rows, total, subs, overall, reserve: res, fgc: fg, maturing: maturity, assets, signals, swaps, contribution, income, record, sellables, unquoted };
}
