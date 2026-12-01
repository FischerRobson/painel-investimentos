// Saúde da carteira: distribuição por classe e metas, reserva de emergência, FGC, vencimentos, concentração, retorno de cada ativo
// contra o CDI líquido, sinais para aportar, reduzir ou trocar, e o custo de IR de uma troca. Contas puras: a página busca os dados.
//
// O que isto NÃO faz: prever qual ativo vai render mais. Cada sinal vem com o número e a regra que o gerou. A queda de preço, sozinha,
// nunca vira sinal de venda (o método AUVP trata queda como oportunidade se os fundamentos estão intactos).
// Regras de IR iguais às de motor/operacoes.ts (ação isenta até R$ 20 mil de vendas no mês, FII 20%, demais 15%).
import {
  incomeTaxRate, currentRates, daysBetween, linearScore, grahamPrice, projectOne, type Fundamentals, type DailySeries, type BcbRates, type FixedIncomeHolding, type FiiType,
} from "./motor";
import { STOCKS_LIMIT, type AssetClass, type Trade, type Dividend } from "./operacoes";

export type TargetClass = "rf" | "acao" | "fii" | "exterior" | "cripto";
export const TARGET_CLASSES: TargetClass[] = ["rf", "acao", "fii", "exterior", "cripto"];
export const TARGET_NAME: Record<TargetClass, string> = { rf: "Renda fixa", acao: "Ações", fii: "FIIs", exterior: "Exterior", cripto: "Cripto" };
export const DEFAULT_TARGETS: Record<TargetClass, number> = { rf: 25, acao: 35, fii: 25, exterior: 10, cripto: 5 };
export const DEFAULT_RESERVE_MONTHS = 6;
export const ASSET_LIMIT = 0.15;   // um ativo de renda variável acima de 15% da carteira é concentração
export const SECTOR_LIMIT = 0.35;
export const FGC_CAP = 250_000;
export const FGC_GLOBAL_CAP = 1_000_000;
export const FGC_TYPES = ["CDB", "LCI", "LCA"];

export type ClassRow = { classe: TargetClass; valor: number; pct: number; meta: number; desvio: number; falta: number };

// metas em % (normalizadas se não somarem 100). falta = quanto aportar para a classe chegar na meta sem vender nada.
export function computeAllocation(values: Record<TargetClass, number>, targetPcts: Record<TargetClass, number>): { total: number; linhas: ClassRow[] } {
  const total = TARGET_CLASSES.reduce((s, c) => s + (values[c] || 0), 0);
  const targetsTotal = TARGET_CLASSES.reduce((s, c) => s + (targetPcts[c] || 0), 0) || 1;
  const rows = TARGET_CLASSES.map(assetClass => {
    const amount = values[assetClass] || 0, goal = (targetPcts[assetClass] || 0) / targetsTotal * 100;
    const pct = total ? amount / total * 100 : 0;
    return { classe: assetClass, valor: amount, pct, meta: goal, desvio: pct - goal, falta: 0 };
  });
  // a classe mais acima da meta (em %) define o total necessário para as outras chegarem nela sem vender
  const needed = Math.max(total, ...rows.filter(l => l.meta > 0).map(l => l.valor / (l.meta / 100)));
  for (const l of rows) l.falta = Math.max(0, needed * l.meta / 100 - l.valor);
  return { total, linhas: rows };
}

export type ContributionPart = { classe: TargetClass; valor: number; reserva: number; motivo: string };

// Primeiro completa a reserva de emergência (em renda fixa de liquidez diária); o resto vai para as classes mais abaixo da meta,
// proporcional à falta de cada uma. Sem falta (tudo na meta), divide pelas metas.
export function contributionPlan(contribution: number, values: Record<TargetClass, number>, targetPcts: Record<TargetClass, number>, reserveGap: number): ContributionPart[] {
  const reserve = Math.min(Math.max(contribution, 0), Math.max(reserveGap, 0));
  const remainder = Math.max(contribution, 0) - reserve;
  const v = { ...values, rf: (values.rf || 0) + reserve };
  const total = TARGET_CLASSES.reduce((s, c) => s + (v[c] || 0), 0) + remainder;
  const targetsTotal = TARGET_CLASSES.reduce((s, c) => s + (targetPcts[c] || 0), 0) || 1;
  const missingAmount = Object.fromEntries(TARGET_CLASSES.map(c => [c, Math.max(0, total * (targetPcts[c] || 0) / targetsTotal - (v[c] || 0))])) as Record<TargetClass, number>;
  const missingSum = TARGET_CLASSES.reduce((s, c) => s + missingAmount[c], 0);
  return TARGET_CLASSES.map(assetClass => {
    const part = missingSum >= remainder
      ? (missingSum ? remainder * missingAmount[assetClass] / missingSum : 0)
      : missingAmount[assetClass] + (remainder - missingSum) * (targetPcts[assetClass] || 0) / targetsTotal;
    const r = assetClass === "rf" ? reserve : 0;
    const reason = r > 0 && part > 0 ? "reserva de emergência incompleta, depois a meta" : r > 0 ? "reserva de emergência incompleta" : part > 0 ? (missingAmount[assetClass] > 0 ? "abaixo da meta" : "mantém a proporção") : "";
    return { classe: assetClass, valor: part + r, reserva: r, motivo: reason };
  });
}

export type Candidate = {
  ticker: string; kind: "acao" | "fii"; nota: number | null; preco: number; peso: number; graves: number; setor?: string | null;
  margemGraham?: number | null; pvp?: number | null; tem: boolean;
};
export type Purchase = { ticker: string; valor: number; qtd: number; motivo: string };

// Escolhe até `max` ativos para receber o valor da classe: só quem tem nota ≥ 60, sem alerta grave e abaixo do limite de concentração.
// Preço atraente (Graham nas ações, P/VP até 1 nos FIIs) soma pontos; peso alto tira.
export function chooseAssets(candidates: Candidate[], classValue: number, max = 3): Purchase[] {
  const pont = (c: Candidate): number => {
    let s = c.nota ?? 0;
    if (c.kind === "acao" && c.margemGraham != null) s += c.margemGraham > 0 ? Math.min(15, c.margemGraham * 30) : c.margemGraham < -0.2 ? -10 : 0;
    if (c.kind === "fii" && c.pvp) s += c.pvp <= 1 ? 10 : c.pvp > 1.15 ? -10 : 0;
    return s - c.peso / ASSET_LIMIT * 10;
  };
  const el = candidates.filter(c => c.nota != null && c.nota >= 60 && c.graves === 0 && c.peso < ASSET_LIMIT * 0.9 && c.preco > 0)
    .sort((a, b) => pont(b) - pont(a));
  let n = Math.min(max, el.length);
  while (n > 1 && classValue / n < Math.max(...el.slice(0, n).map(c => c.preco))) n--;
  if (!n) return [];
  return el.slice(0, n).map(c => {
    const qty = Math.floor(classValue / n / c.preco);
    const because = [`nota ${c.nota}`];
    if (c.kind === "acao" && c.margemGraham != null && c.margemGraham > 0) because.push(`${Math.round(c.margemGraham * 100)}% abaixo do justo de Graham`);
    if (c.kind === "fii" && c.pvp && c.pvp <= 1) because.push(`P/VP ${c.pvp.toFixed(2).replace(".", ",")}`);
    because.push(c.tem ? `pesa ${(c.peso * 100).toFixed(1).replace(".", ",")}% da carteira` : "ainda fora da carteira");
    return { ticker: c.ticker, valor: qty * c.preco, qtd: qty, motivo: because.join(", ") };
  }).filter(c => c.qtd > 0);
}

export type CashFlowEntry = { data: string; valor: number }; // valor > 0: entra no bolso (venda, provento, valor de hoje); < 0: aporte

// Taxa interna de retorno anual (%) por bisseção; null se não há aporte e retorno, ou se o período é curto demais (< 30 dias)
export function xirr(cashFlows: CashFlowEntry[]): number | null {
  const f = [...cashFlows].sort((a, b) => a.data.localeCompare(b.data));
  if (!f.some(x => x.valor < 0) || !f.some(x => x.valor > 0)) return null;
  const t0 = f[0].data;
  if (daysBetween(t0, f[f.length - 1].data) < 30) return null;
  const npv = (r: number) => f.reduce((s, x) => s + x.valor / Math.pow(1 + r, daysBetween(t0, x.data) / 365), 0);
  let lo = -0.99, hi = 10;
  let nLo = npv(lo);
  if (nLo * npv(hi) > 0) return null;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2, n = npv(mid);
    if (nLo * n <= 0) hi = mid; else { lo = mid; nLo = n; }
  }
  return (lo + hi) / 2 * 100;
}

// Fator acumulado do CDI em (de, ate]
export function cdiFactor(series: DailySeries, de: string, until: string): number {
  let f = 1;
  for (const [d, v] of series) if (d > de && d <= until) f *= 1 + v / 100;
  return f;
}

export type Verdict = "compensando" | "no-cdi" | "abaixo" | "cedo" | "sem-dados";
export type Evaluation = {
  investido: number; recebido: number; valorLiq: number; ganho: number; retornoPct: number | null; dias: number;
  anual: number | null; cdiAnual: number | null; spread: number | null; vsCdi: number | null; veredicto: Verdict;
};

// fluxos: aportes (negativos) e retiradas/proventos (positivos) até hoje; valorLiq: o que a posição vale hoje, já sem o IR de vender.
// A alternativa é aplicar os mesmos aportes e retiradas em 100% do CDI, com IR da tabela regressiva pela idade média do dinheiro.
export function evaluateCashFlows(cashFlows: CashFlowEntry[], netAmount: number, cdi: DailySeries, today: string): Evaluation {
  const fl = cashFlows.filter(f => f.data <= today && f.valor !== 0);
  const outflows = fl.filter(f => f.valor < 0), inflows = fl.filter(f => f.valor > 0);
  const investedAmount = outflows.reduce((s, f) => s - f.valor, 0), received = inflows.reduce((s, f) => s + f.valor, 0);
  const firstItem = fl.map(f => f.data).sort()[0];
  const days = firstItem ? daysBetween(firstItem, today) : 0;
  const empty: Evaluation = { investido: investedAmount, recebido: received, valorLiq: netAmount, ganho: received + netAmount - investedAmount, retornoPct: null, dias: days, anual: null, cdiAnual: null, spread: null, vsCdi: null, veredicto: "sem-dados" };
  if (!(investedAmount > 0) || !cdi.length) return empty;
  const gain = received + netAmount - investedAmount;
  const high = outflows.reduce((s, f) => s - f.valor * cdiFactor(cdi, f.data, today), 0) - inflows.reduce((s, f) => s + f.valor * cdiFactor(cdi, f.data, today), 0);
  const age = outflows.reduce((s, f) => s - f.valor * daysBetween(f.data, today), 0) / investedAmount;
  const highGain = high + received - investedAmount;
  const highNet = high - Math.max(0, highGain) * incomeTaxRate(age);
  const annual = xirr([...fl, { data: today, valor: netAmount }]);
  const annualCdi = highNet > 0 ? xirr([...fl, { data: today, valor: highNet }]) : null;
  const spread = annual != null && annualCdi != null ? annual - annualCdi : null;
  const verdict: Verdict = days < 180 ? "cedo" : spread == null ? "sem-dados" : spread >= 2 ? "compensando" : spread <= -2 ? "abaixo" : "no-cdi";
  return { investido: investedAmount, recebido: received, valorLiq: netAmount, ganho: gain, retornoPct: gain / investedAmount * 100, dias: days, anual: annual, cdiAnual: annualCdi, spread, vsCdi: netAmount - highNet, veredicto: verdict };
}

const inBrl = (o: Trade) => (o.preco ?? 0) * (o.cambio ?? 1);
// Fluxos de um ativo a partir das operações e dos proventos. O saldo inicial entra como compra na data lançada (aproximação: incompleto).
export function assetCashFlows(ops: Trade[], dividends: Dividend[], asset: string): { fluxos: CashFlowEntry[]; incompleto: boolean } {
  const cashFlows: CashFlowEntry[] = [];
  let incomplete = false;
  for (const o of ops) {
    if (o.ativo !== asset) continue;
    if (o.inicial) incomplete = true;
    if (o.tipo === "compra") cashFlows.push({ data: o.data, valor: -((o.qtd ?? 0) * inBrl(o) + (o.taxas ?? 0)) });
    else if (o.tipo === "venda") cashFlows.push({ data: o.data, valor: (o.qtd ?? 0) * inBrl(o) - (o.taxas ?? 0) });
  }
  for (const p of dividends) if (p.ativo === asset) cashFlows.push({ data: p.data, valor: p.valor - (p.irRetido ?? 0) });
  return { fluxos: cashFlows, incompleto: incomplete };
}

// IR de vender
export const saleTaxRate = (assetClass: AssetClass | undefined): number => assetClass === "fii" ? 0.20 : 0.15;
export type SaleCost = { ir: number; isento: boolean; prejuizo: boolean; liquido: number };
// Vender a posição inteira. vendasAcoesMes: vendas de ações já feitas no mês (a isenção vale até R$ 20 mil no total).
// Sem imposto também quando há prejuízo; o prejuízo realizado compensa ganhos futuros da mesma classe.
export function costToSell(assetClass: AssetClass | undefined, cost: number, amount: number, monthStockSales = 0): SaleCost {
  const profit = amount - cost;
  if (profit <= 0) return { ir: 0, isento: false, prejuizo: profit < 0, liquido: amount };
  if (assetClass === "acao" && monthStockSales + amount <= STOCKS_LIMIT) return { ir: 0, isento: true, prejuizo: false, liquido: amount };
  const taxAmount = profit * saleTaxRate(assetClass);
  return { ir: taxAmount, isento: false, prejuizo: false, liquido: amount - taxAmount };
}

export type Severity = "alta" | "media" | "info";
export type Signal = { id: string; ativo?: string; severidade: Severity; titulo: string; detalhe: string };
const pct1 = (v: number) => (v * 100).toFixed(1).replace(".", ",") + "%";
const num2 = (v: number) => v.toFixed(2).replace(".", ",");

export type SignalInput = {
  ticker: string; kind: "acao" | "fii" | "outro"; nota: number | null; notasAnteriores?: number[]; // do mês anterior para trás
  peso: number; fund?: Fundamentals | null; preco?: number | null; av?: Evaluation | null;
};

export function assetSignals(e: SignalInput): Signal[] {
  const s: Signal[] = [], t = e.ticker, f = e.fund ?? {};
  const add = (id: string, severity: Severity, title: string, detail: string) => s.push({ id: `${t}-${id}`, ativo: t, severidade: severity, titulo: title, detalhe: detail });
  if (e.nota != null && e.nota < 40) {
    const persistent = (e.notasAnteriores ?? []).slice(0, 2).some(n => n < 50);
    add("nota", persistent ? "alta" : "media", `Nota baixa (${e.nota} de 100)${persistent ? ", sem melhora nos últimos meses" : ""}`,
      "Os fundamentos do Analisador estão fracos. Veja quais critérios puxam a nota para baixo antes de decidir; vender só faz sentido se a tese de compra não vale mais.");
  }
  if (e.nota != null && e.notasAnteriores?.length && e.notasAnteriores[0] - e.nota >= 15) {
    add("queda-nota", "info", `Nota caiu de ${e.notasAnteriores[0]} para ${e.nota} desde o mês passado`, "Os indicadores mudaram. Confira o último balanço ou relatório gerencial.");
  }
  if (e.kind === "fii") {
    if ((f.dy ?? 0) > 0.14) add("dy", "media", `Dividend yield muito alto (${pct1(f.dy!)})`, "Pode ser calote nos recebíveis, venda de imóveis ou pagamento extraordinário: desconfie do “bom demais para ser verdade”.");
    if ((f.ffoYield ?? 0) > 0 && (f.dy ?? 0) > 0 && f.ffoYield! < f.dy!) add("ffo", "media", "O dividendo passa do FFO", "O fundo distribui mais do que gera de caixa recorrente; isso não se sustenta no longo prazo.");
    if ((f.pvp ?? 0) > 0 && f.pvp! < 0.5) add("pvp", "media", `P/VP muito baixo (${num2(f.pvp!)})`, "Quando algo que vale R$ 1,00 sai por menos de R$ 0,50, o mercado costuma ver um problema (vacância, inadimplência, imóvel obsoleto).");
    if ((f.pvp ?? 0) > 1.3) add("pvp-alto", "info", `Negocia ${Math.round((f.pvp! - 1) * 100)}% acima do patrimônio (P/VP ${num2(f.pvp!)})`, "Pagar bem acima do valor patrimonial tira a margem de segurança; aportes novos ficam melhores em fundos mais perto de 1,0.");
  }
  if (e.kind === "acao" && e.preco && (f.pl ?? 0) > 0 && (f.pvp ?? 0) > 0) {
    const g = grahamPrice(e.preco, f.pl!, f.pvp!);
    if (g && g.margem <= -0.3 && (e.nota ?? 100) < 70) add("graham", "info", `Preço ${Math.round(-g.margem * 100)}% acima do justo de Graham`, `Justo de Graham: R$ ${num2(g.justo)}. Graham é conservador, então vale só como referência, junto da nota.`);
  }
  if (e.peso > ASSET_LIMIT && e.kind !== "outro") add("peso", "media", `Pesa ${pct1(e.peso)} da carteira (limite: ${pct1(ASSET_LIMIT)})`, "Concentração em um ativo só: os próximos aportes devem ir para outros, e reduzir só se o peso continuar alto.");
  const av = e.av;
  if (av?.veredicto === "abaixo" && av.spread != null) {
    add("cdi", (e.nota ?? 100) < 50 ? "alta" : "media", `Rendeu ${num2(-av.spread)} p.p. ao ano abaixo do CDI líquido`,
      `Retorno de ${num2(av.anual ?? 0)}% a.a. contra ${num2(av.cdiAnual ?? 0)}% do CDI após IR, em ${Math.round(av.dias / 30)} meses. Se não há tese de longo prazo que explique, a renda fixa rendeu mais.`);
  }
  return s;
}

// Renda fixa: vencimento próximo, vencido e a regra de vender o título prefixado/IPCA+ que já entregou 80–90% do ganho (AUVP, M3)
export function fixedIncomeSignals(t: FixedIncomeHolding, rates: BcbRates, today: string, netToday: number): Signal[] {
  const s: Signal[] = [], id = (x: string) => `${t.id}-${x}`;
  if (!t.venc) return s;
  if (t.venc <= today) {
    s.push({ id: id("venceu"), ativo: t.nome, severidade: "info", titulo: "Venceu", detalhe: "O dinheiro já voltou para a conta: defina o destino (o painel continua contando o título até você removê-lo)." });
    return s;
  }
  const days = daysBetween(today, t.venc);
  if (days <= 90) s.push({ id: id("vence"), ativo: t.nome, severidade: "info", titulo: `Vence em ${days} dias`, detalhe: "Decida o destino do dinheiro antes do vencimento; aplicar de novo no mesmo banco nem sempre dá a melhor taxa." });
  if (t.idx !== "cdi") {
    const r = currentRates(rates);
    const end = projectOne(t, t.venc, { cdi: r.cdi, ipca: r.ipca, reinvest: false }, rates, today).liquido - t.aplicado;
    const until = netToday - t.aplicado;
    if (end > 0 && until / end >= 0.8) s.push({ id: id("80"), ativo: t.nome, severidade: "media", titulo: `Já entregou ${Math.round(until / end * 100)}% do ganho previsto até o vencimento`,
      detalhe: "Regra de 80–90%: com pouco ganho restante, vale comparar com um título novo. Vender antes do vencimento marca a mercado (confira na ferramenta de Marcação)." });
  }
  return s;
}

export type AnalyzedAsset = {
  ticker: string; kind: "acao" | "fii"; setor?: string | null; tipoFii?: FiiType | null; nota: number | null;
  dy: number; preco: number; valor: number; custo: number; classe: AssetClass; graves: number; peso: number; tem: boolean; veredicto?: Verdict;
  semCusto?: boolean; // sem operações lançadas: o preço médio, e portanto o IR da venda, é desconhecido
};
export type Swap = {
  de: string; para: string; notaDe: number; notaPara: number; custo: SaleCost; deltaDy: number | null; anos: number | null;
  veredicto: "vale" | "avaliar" | "nao-vale"; motivos: string[];
};
const norm = (s: string | null | undefined) => (s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

// Para cada ativo fraco (nota < 50, ou abaixo do CDI com nota < 60) procura um substituto do mesmo setor (ações) ou do mesmo tipo (FIIs)
// com nota pelo menos 15 pontos maior. O veredicto compara o IR da troca com a renda extra do substituto (dividend yield).
export function suggestSwaps(assets: AnalyzedAsset[], monthStockSales = 0): Swap[] {
  const out: Swap[] = [];
  let sales = monthStockSales;
  for (const a of assets.filter(x => x.tem && x.valor > 0 && x.nota != null && (x.nota < 50 || (x.veredicto === "abaixo" && x.nota < 60)))) {
    const same = (b: AnalyzedAsset) => a.kind === "acao" ? !!a.setor && norm(a.setor) === norm(b.setor) : !!a.tipoFii && a.tipoFii === b.tipoFii;
    const sub = assets.filter(b => b.ticker !== a.ticker && b.kind === a.kind && same(b) && b.nota != null && b.graves === 0
      && b.nota >= Math.max(65, a.nota! + 15) && b.peso < ASSET_LIMIT * 0.8)
      .sort((x, y) => y.nota! - x.nota! || y.dy - x.dy)[0];
    if (!sub) continue;
    const cost = costToSell(a.classe, a.custo, a.valor, sales);
    if (a.classe === "acao") sales += a.valor;
    const extra = cost.liquido * sub.dy - a.valor * a.dy; // renda extra por ano em reais
    const dyDelta = sub.dy - a.dy;
    const years = cost.ir === 0 ? 0 : extra > 0 ? cost.ir / extra : null;
    const scoreDelta = sub.nota! - a.nota!;
    const verdict: Swap["veredicto"] = a.semCusto ? "avaliar" : years === 0 ? "vale" : years == null ? (scoreDelta >= 25 ? "avaliar" : "nao-vale") : years <= 3 ? "vale" : years <= 6 ? "avaliar" : "nao-vale";
    const reasons = [`${sub.ticker} tem nota ${sub.nota} contra ${a.nota} de ${a.ticker}`];
    if (a.semCusto) reasons.push("sem operações lançadas de " + a.ticker + ": o IR da venda não foi calculado (lance as compras em Operações)");
    else if (cost.isento) reasons.push("vender fica dentro da isenção de R$ 20 mil de ações no mês: sem IR");
    else if (cost.prejuizo) reasons.push("a venda realiza prejuízo, que compensa ganhos futuros da mesma classe");
    else if (cost.ir > 0) reasons.push(`o IR da venda é ${money0(cost.ir)}`);
    if (years != null && years > 0) reasons.push(`a renda extra do substituto paga esse IR em cerca de ${years.toFixed(1).replace(".", ",")} ano${years >= 1.95 ? "s" : ""}`);
    if (years == null && cost.ir > 0) reasons.push("o substituto não rende mais em proventos, então o IR não se paga só com renda");
    out.push({ de: a.ticker, para: sub.ticker, notaDe: a.nota!, notaPara: sub.nota!, custo: cost, deltaDy: dyDelta, anos: years, veredicto: verdict, motivos: reasons });
  }
  return out;
}
const money0 = (v: number) => "R$ " + v.toLocaleString("pt-BR", { maximumFractionDigits: 0 });

export type SubScore = { id: string; nome: string; nota: number | null; peso: number; resumo: string; acao: string | null };

export function overallScore(subs: SubScore[]): number | null {
  const withValue = subs.filter((s): s is SubScore & { nota: number } => s.nota != null);
  const weight = withValue.reduce((a, s) => a + s.peso, 0);
  return weight ? Math.round(withValue.reduce((a, s) => a + s.nota * s.peso, 0) / weight) : null;
}

// Reserva: liquidez diária (Tesouro Selic ou título marcado como liquidez diária) ÷ custos fixos mensais
export function reserve(liquidity: number, fixedCost: number, months: number) {
  if (!(fixedCost > 0)) return { atual: null as number | null, falta: 0, nota: null as number | null, alvo: 0 };
  const current = liquidity / fixedCost, target = fixedCost * months;
  return { atual: current, falta: Math.max(0, target - liquidity), nota: Math.round(linearScore(current, 0, months)), alvo: target };
}

export type FgcRow = { instituicao: string; valor: number; excesso: number };
// Soma por instituição (mesmo nome, sem acento nem caixa) só dos títulos cobertos (CDB, LCI, LCA). Tesouro, debêntures, CRI e CRA não têm FGC.
export function fgc(bonds: { instituicao?: string | null; tipo: string; valor: number }[]) {
  const coveredItems = bonds.filter(t => FGC_TYPES.includes(t.tipo));
  const lookup = new Map<string, FgcRow>();
  let noInstitution = 0;
  for (const t of coveredItems) {
    const name = (t.instituicao ?? "").trim();
    if (!name) { noInstitution += t.valor; continue; }
    const k = norm(name), l = lookup.get(k) ?? { instituicao: name, valor: 0, excesso: 0 };
    l.valor += t.valor; l.excesso = Math.max(0, l.valor - FGC_CAP);
    lookup.set(k, l);
  }
  const rows = [...lookup.values()].sort((a, b) => b.valor - a.valor);
  const covered = coveredItems.reduce((s, t) => s + t.valor, 0);
  return { linhas: rows, excesso: rows.reduce((s, l) => s + l.excesso, 0), coberto: covered, semInstituicao: noInstitution, passaGlobal: covered > FGC_GLOBAL_CAP };
}

export function maturities(bonds: { venc?: string | null; valor: number }[]) {
  const withValue = bonds.filter(t => t.venc), total = withValue.reduce((s, t) => s + t.valor, 0);
  const lookup = new Map<number, number>();
  for (const t of withValue) lookup.set(+t.venc!.slice(0, 4), (lookup.get(+t.venc!.slice(0, 4)) ?? 0) + t.valor);
  const byYear = [...lookup.entries()].sort((a, b) => a[0] - b[0]).map(([year, amount]) => ({ ano: year, valor: amount, pct: total ? amount / total : 0 }));
  return { porAno: byYear, total, maior: Math.max(0, ...byYear.map(a => a.pct)), titulos: withValue.length, semVenc: bonds.length - withValue.length };
}

export const concentrationScore = (largestAsset: number, largestSector: number): number =>
  Math.round(Math.min(linearScore(largestAsset, 0.35, 0.10), linearScore(largestSector, 0.55, 0.25)));
export const targetsScore = (rows: ClassRow[]): number =>
  Math.round(linearScore(rows.reduce((s, l) => s + Math.abs(l.desvio), 0) / (rows.length || 1), 20, 0));
