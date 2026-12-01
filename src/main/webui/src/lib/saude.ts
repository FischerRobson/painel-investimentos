import {
  analyzeStock, analyzeFii, evaluateCashFlows, TARGET_CLASSES, costToSell, computeAllocation, chooseAssets, fgc, assetCashFlows, DEFAULT_RESERVE_MONTHS,
  DEFAULT_BAND, DEFAULT_TARGETS, concentrationScore, overallScore, linearScore, targetsScore, contributionPlan, grahamPrice, processTrades, reserve, assetSignals, fixedIncomeSignals,
  suggestSwaps, fiiType, maturities,
  type Evaluation, type Candidate, type AssetClass, type TargetClass, type Purchase, type Fundamentals, type ClassRow, type Trade, type ContributionPart,
  type Dividend, type Signal, type SubScore, type BcbRates, type Swap, type Sellable,
} from "../motor";
import type { Composition } from "./composicao";

export type FundamentalsItem = { ticker: string; name?: string; sector?: string; industry?: string; price?: number | null; fund?: (Fundamentals & { kind?: string }) | null; error?: string };
export type MonthRecord = { geral: number | null; ativos: Record<string, number> };
export type HealthPrefs = { metas: Record<TargetClass, number>; meses: number; candidatos: string; aporte: string; banda: number; hist: Record<string, MonthRecord> };
export const HEALTH_PREF: HealthPrefs = { metas: DEFAULT_TARGETS, meses: DEFAULT_RESERVE_MONTHS, candidatos: "", aporte: "", banda: DEFAULT_BAND, hist: {} };

export type AssetRow = {
  ticker: string; nome: string; kind: "acao" | "fii" | "cripto" | "exterior" | "rf"; valor: number; peso: number; nota: number | null; cobertura: number | null;
  av: Evaluation | null; semOperacoes: boolean; incompleto: boolean; sinais: Signal[]; liquidoVenda: number | null;
};
export type Health = {
  valores: Record<TargetClass, number>; linhas: ClassRow[]; total: number;
  subs: SubScore[]; geral: number | null; reserva: ReturnType<typeof reserve> & { liquidez: number; meses: number };
  fgc: ReturnType<typeof fgc>; venc: ReturnType<typeof maturities>;
  ativos: AssetRow[]; sinais: Signal[]; trocas: Swap[];
  aporte: { partes: ContributionPart[]; compras: Record<string, Purchase[]> } | null;
  renda: { proventos12m: number; dyCarteira: number | null };
  registro: MonthRecord;
  vendaveis: Sellable[];
  semCotacao: string[]; // ativos sem valor agora: com eles fora da conta, o rebalanceamento sairia errado
};

export const monthOfDate = (iso: string) => iso.slice(0, 7);
const ORDER = { alta: 0, media: 1, info: 2 } as const;
// Reserva de emergência: Tesouro Selic ou título com liquidez diária que ainda não venceu
const countsInReserve = (t: { tipo: string; liquidezDiaria?: boolean; venc?: string | null }, today: string): boolean =>
  (t.tipo === "Tesouro Selic" || !!t.liquidezDiaria) && !(t.venc && t.venc <= today);

export function computeHealth({ comp: composition, itens: items, rates, hoje: today, custoFixo: fixedCost, prefs, operacoes: trades, proventos: dividends }: {
  comp: Composition; itens: Record<string, FundamentalsItem>; rates: BcbRates | null; hoje: string; custoFixo: number | null;
  prefs: HealthPrefs; operacoes: Trade[]; proventos: Dividend[];
}): Health {
  const cdi = rates?.cdi ?? [];
  const values = {
    rf: composition.vRf, acao: composition.vAcoes - composition.vExt, fii: composition.vFiis, exterior: composition.vExt, cripto: composition.vCripto,
  } as Record<TargetClass, number>;
  const allocation = computeAllocation(values, prefs.metas);
  const total = allocation.total;
  const weight = (v: number) => total ? v / total : 0;
  const { posicoes: positions, realizados: realizedItems } = processTrades(trades);
  const month = monthOfDate(today);
  const monthStockSales = realizedItems.filter(r => r.classe === "acao" && !r.dayTrade && monthOfDate(r.data) === month).reduce((s, r) => s + r.venda, 0);
  const earlier = (t: string) => Object.keys(prefs.hist).filter(m => m < month).sort().reverse().map(m => prefs.hist[m].ativos[t]).filter((n): n is number => n != null);

  const analyze = (t: string) => {
    const it = items[t], f = it?.fund;
    if (!f) return null;
    return f.kind === "fii" ? analyzeFii(f, { nome: it.name }) : analyzeStock(f);
  };
  const classOf = (t: string, fallback: AssetClass): AssetClass => positions[t]?.classe ?? fallback;
  const SEVERE = ["dy", "ffo", "pvp", "nota"];

  const assets: AssetRow[] = [];
  const sellables: Sellable[] = [];
  for (const r of [...composition.rv, ...composition.cr]) {
    if (!r.value) continue;
    const crypto = r.kind === "cr", fii = r.type === "FII", ext = r.type === "Exterior";
    const kind: AssetRow["kind"] = crypto ? "cripto" : fii ? "fii" : ext ? "exterior" : "acao";
    const a = crypto ? null : analyze(r.t), it = items[r.t], position = positions[r.t];
    const hasOps = trades.some(o => o.ativo === r.t);
    const assetClass = classOf(r.t, crypto ? "cripto" : fii ? "fii" : ext ? "exterior" : "acao");
    // sem ops, o custo é desconhecido; com ops, o IR de vender hoje (sem a isenção) desconta do valor para comparar com o CDI líquido
    const sale = hasOps && position ? costToSell(assetClass, position.custo, r.value, Infinity) : null;
    const { fluxos: cashFlows, incompleto: incomplete } = assetCashFlows(trades, dividends, r.t);
    const av = hasOps && sale ? evaluateCashFlows(cashFlows, sale.liquido, cdi, today) : null;
    const score = a?.nota ?? null;
    const signals = assetSignals({
      ticker: r.t, kind: fii ? "fii" : crypto || ext ? "outro" : "acao", nota: score, notasAnteriores: earlier(r.t), peso: weight(r.value),
      fund: it?.fund ?? null, preco: r.price, av,
    });
    sellables.push({
      id: r.t, nome: r.t, classe: kind as TargetClass, valor: r.value, nota: score, unidades: r.q, fracionavel: crypto, classeIR: assetClass,
      custo: hasOps && position ? position.custo : null, irRetido: 0, reserva: false, bloqueio: null,
      aviso: incomplete ? "o preço médio vem do saldo inicial lançado: confira antes de vender" : null,
    });
    assets.push({ ticker: r.t, nome: it?.name ?? r.t, kind, valor: r.value, peso: weight(r.value), nota: score, cobertura: a?.cobertura ?? null, av, semOperacoes: !hasOps, incompleto: incomplete, sinais: signals, liquidoVenda: sale?.liquido ?? null });
  }

  for (const t of composition.rf) {
    if (!t.calc) continue;
    const amount = t.calc.liquido;
    const av = evaluateCashFlows([{ data: t.data, valor: -t.aplicado }], amount, cdi, today);
    const signals = rates ? fixedIncomeSignals(t, rates, today, amount) : [];
    const matured = !!t.venc && t.venc <= today, treasury = t.tipo.startsWith("Tesouro");
    sellables.push({
      id: t.id, nome: t.nome, classe: "rf", valor: amount, nota: null, unidades: null, fracionavel: false, classeIR: null, custo: null,
      irRetido: t.calc.ir, reserva: countsInReserve(t, today),
      bloqueio: matured || treasury || t.liquidezDiaria ? null : "título sem liquidez diária (só sai no vencimento)",
      aviso: !matured && treasury && t.tipo !== "Tesouro Selic" ? "valor na curva: antes do vencimento o preço é o de mercado (veja Marcação a mercado)" : null,
    });
    assets.push({ ticker: t.nome, nome: t.nome, kind: "rf", valor: amount, peso: weight(amount), nota: null, cobertura: null, av, semOperacoes: false, incompleto: false, sinais: signals, liquidoVenda: amount });
  }

  const rv = assets.filter(a => a.kind === "acao" || a.kind === "fii" || a.kind === "exterior" || a.kind === "cripto");
  const largestAsset = Math.max(0, ...rv.map(a => a.peso));
  const bySector = new Map<string, number>();
  for (const a of assets.filter(x => x.kind === "acao")) {
    const s = items[a.ticker]?.sector;
    if (s) bySector.set(s, (bySector.get(s) ?? 0) + a.peso);
  }
  const [maxSector, largestSector] = [...bySector.entries()].sort((a, b) => b[1] - a[1])[0] ?? ["", 0];

  const liquidity = composition.rf.filter(t => t.calc && countsInReserve(t, today)).reduce((s, t) => s + t.calc!.liquido, 0);
  const res = { ...reserve(liquidity, fixedCost ?? 0, prefs.meses), liquidez: liquidity, meses: prefs.meses };
  const fg = fgc(composition.rf.filter(t => t.calc).map(t => ({ instituicao: t.instituicao, tipo: t.tipo, valor: t.calc!.liquido })));
  const maturity = maturities(composition.rf.filter(t => t.calc).map(t => ({ venc: t.venc, valor: t.calc!.liquido })));
  const withScore = assets.filter(a => a.nota != null);
  const scoreValue = withScore.reduce((s, a) => s + a.valor, 0);
  const quality = scoreValue ? Math.round(withScore.reduce((s, a) => s + a.nota! * a.valor, 0) / scoreValue) : null;
  const coveredScore = total ? scoreValue / total : 0;

  const R = (v: number) => "R$ " + v.toLocaleString("pt-BR", { maximumFractionDigits: 0 });
  const P = (v: number) => (v * 100).toFixed(0) + "%";
  const subs: SubScore[] = [
    {
      id: "reserva", nome: "Reserva de emergência", peso: 20, nota: fixedCost ? res.nota : null,
      resumo: fixedCost ? `${res.atual!.toFixed(1).replace(".", ",")} de ${prefs.meses} meses dos custos fixos (${R(fixedCost)}/mês) em liquidez diária` : "Sem custos fixos no Orçamento para medir",
      acao: fixedCost ? (res.falta > 0 ? `Faltam ${R(res.falta)} em Tesouro Selic ou título com liquidez diária.` : null) : "Lance seus custos fixos no Orçamento (área Custos fixos).",
    },
    {
      id: "concentracao", nome: "Concentração", peso: 20, nota: rv.length ? concentrationScore(largestAsset, largestSector) : null,
      resumo: rv.length ? `Maior ativo: ${P(largestAsset)} da carteira${maxSector ? `; maior setor de ações: ${maxSector}, ${P(largestSector)}` : ""}` : "Sem renda variável",
      acao: largestAsset > 0.15 ? `Um ativo passa de 15%: direcione os aportes para outros.` : largestSector > 0.35 ? `O setor ${maxSector} passa de 35% da carteira.` : null,
    },
    {
      id: "metas", nome: "Alinhamento às metas", peso: 15, nota: total ? targetsScore(allocation.linhas) : null,
      resumo: total ? `Desvio médio de ${(allocation.linhas.reduce((s, l) => s + Math.abs(l.desvio), 0) / allocation.linhas.length).toFixed(1).replace(".", ",")} p.p. entre as classes` : "Carteira vazia",
      acao: total ? "Aportes novos corrigem o desvio sem vender nada (veja “Onde aportar”)." : null,
    },
    {
      id: "qualidade", nome: "Qualidade dos ativos", peso: 20, nota: quality,
      resumo: quality != null ? `Nota média ${quality} (ponderada pelo valor; ${P(coveredScore)} da carteira tem nota)` : "Nenhum ativo com indicadores do Fundamentus",
      acao: quality != null && quality < 60 ? "Veja os ativos de nota baixa em “Quem está compensando” e “Trocas”." : null,
    },
    {
      id: "fgc", nome: "Limite do FGC", peso: 15, nota: fg.coberto > 0 ? Math.round(linearScore(fg.excesso / fg.coberto, 0.3, 0)) : null,
      resumo: fg.coberto > 0 ? (fg.excesso > 0 ? `${R(fg.excesso)} acima de R$ 250 mil em ${fg.linhas.filter(l => l.excesso > 0).length} instituição(ões)` : "Nenhuma instituição passa de R$ 250 mil") + (fg.semInstituicao ? `; ${R(fg.semInstituicao)} sem instituição informada` : "") : "Sem CDB, LCI ou LCA",
      acao: fg.excesso > 0 ? "Divida o excedente em outra instituição ou use Tesouro Direto, que não depende do FGC." : fg.semInstituicao ? "Informe o banco de cada título para checar o limite." : null,
    },
    {
      id: "vencimentos", nome: "Vencimentos", peso: 10, nota: maturity.titulos >= 2 ? Math.round(linearScore(maturity.maior, 1, 0.4)) : null,
      resumo: maturity.titulos >= 2 ? `Maior ano de vencimento concentra ${P(maturity.maior)} da renda fixa` : "Menos de 2 títulos com vencimento",
      acao: maturity.maior > 0.6 && maturity.titulos >= 2 ? "Espalhe os próximos vencimentos (escada) para não reaplicar tudo numa taxa só." : null,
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
    const signals = held?.sinais ?? assetSignals({ ticker: t, kind, nota: a?.nota ?? null, peso: 0, fund: f, preco: it.price });
    return [{
      ticker: t, kind, setor: it.sector ?? null, tipoFii: kind === "fii" ? fiiType(f.segmento, { imoveis: f.imoveis, nome: it.name }) : null,
      nota: a?.nota ?? null, dy: f.dy ?? 0, preco: it.price ?? 0, valor: held?.valor ?? 0, custo: position?.custo ?? held?.valor ?? 0,
      classe: classOf(t, kind), graves: signals.filter(s => SEVERE.some(g => s.id.endsWith("-" + g))).length, peso: held?.peso ?? 0,
      tem: !!held, veredicto: held?.av?.veredicto, semCusto: !!held && (held.semOperacoes || !position),
      pvp: f.pvp ?? null, margemGraham: kind === "acao" && f.pl && f.pvp && it.price ? grahamPrice(it.price, f.pl, f.pvp)?.margem ?? null : null,
    }];
  });
  const swaps = suggestSwaps(analyzed, monthStockSales);

  const contributionAmount = Number(prefs.aporte.replace(",", "."));
  let contribution: Health["aporte"] = null;
  if (contributionAmount > 0 && total >= 0) {
    const parts = contributionPlan(contributionAmount, values, prefs.metas, res.falta);
    const purchases: Record<string, Purchase[]> = {};
    for (const k of ["acao", "fii"] as const) {
      const part = parts.find(p => p.classe === k)!;
      if (part.valor <= 0) continue;
      const candidates: Candidate[] = analyzed.filter(x => x.kind === k).map(x => ({
        ticker: x.ticker, kind: x.kind, nota: x.nota, preco: x.preco, peso: x.peso, graves: x.graves, setor: x.setor, margemGraham: x.margemGraham, pvp: x.pvp, tem: x.tem,
      }));
      purchases[k] = chooseAssets(candidates, part.valor);
    }
    contribution = { partes: parts, compras: purchases };
  }

  const equityValue = composition.vAcoes + composition.vFiis;
  const income = { proventos12m: composition.div12, dyCarteira: equityValue ? composition.div12 / equityValue * 100 : null };

  const signals = assets.flatMap(a => a.sinais).sort((a, b) => ORDER[a.severidade] - ORDER[b.severidade]);
  const record: MonthRecord = { geral: overall, ativos: Object.fromEntries(assets.filter(a => a.nota != null).map(a => [a.ticker, a.nota!])) };
  void has; void TARGET_CLASSES;
  const unquoted = [...[...composition.rv, ...composition.cr].filter(r => r.q > 0 && r.value == null).map(r => r.t), ...composition.rf.filter(t => !t.calc).map(t => t.nome)];
  return { valores: values, linhas: allocation.linhas, total, subs, geral: overall, reserva: res, fgc: fg, venc: maturity, ativos: assets, sinais: signals, trocas: swaps, aporte: contribution, renda: income, registro: record, vendaveis: sellables, semCotacao: unquoted };
}
