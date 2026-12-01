// Fechamento do mês: de onde veio a variação do patrimônio investido (aportes, valorização, proventos), quanto da renda foi
// poupado e o que fugiu do padrão. Contas puras: a página busca os dados.
//
// O patrimônio vem das fotos das 18h (historico.json, só investimentos). A janela vai da última foto ANTES do mês até a última
// foto do mês. Os fluxos são os mesmos da rentabilidade sem aportes (fluxosDasOperacoes), com datas depois da primeira foto e
// até a última. A valorização é o que sobra da conta: fim − início − aportes + retiradas. Proventos não entram nas fotos (o
// painel não acompanha o caixa), então o rendimento é valorização + proventos.
import { effectiveTrades, cashFlowsFromTrades, governed, profitability, type Trade, type Dividend } from "./operacoes";
import type { FixedIncomeHolding } from "./motor";

export type MonthSnapshot = { i: number; takenAt?: string; stale?: { asset: string }[]; missing?: string[] };

export type TimeWindow = { start: string; end: string; dates: string[]; /* não há foto antes do mês */ startsInMonth: boolean };

export function monthWindow(dates: string[], month: string): TimeWindow | null {
  const sortedList = [...dates].sort();
  const ofMonth = sortedList.filter(d => d.startsWith(month));
  if (!ofMonth.length) return null;
  const previous = sortedList.filter(d => d < `${month}-01`).pop();
  const start = previous ?? ofMonth[0], end = ofMonth[ofMonth.length - 1];
  if (start === end) return null;
  return { start, end, dates: sortedList.filter(d => d >= start && d <= end), startsInMonth: !previous };
}

export type Bridge = TimeWindow & {
  startValue: number; endValue: number; contributions: number; withdrawals: number; dividends: number; appreciation: number;
  yieldValue: number; // valorização + proventos
  twr: number | null; // rentabilidade sem aportes (%)
  separable: boolean; // sem operações lançadas não dá para separar aporte de rendimento
  alerts: string[];
};

const dateBR = (d: string) => d.split("-").reverse().join("/");
const names = (xs: string[]) => [...new Set(xs)].slice(0, 5).join(", ") + (new Set(xs).size > 5 ? " e outros" : "");

export function netWorthBridge({ snapshots, month, trades, dividends, fixedIncome = [] }: {
  snapshots: Record<string, MonthSnapshot>; month: string; trades: Trade[]; dividends: Dividend[]; fixedIncome?: FixedIncomeHolding[];
}): Bridge | null {
  const timeWindow = monthWindow(Object.keys(snapshots), month);
  if (!timeWindow) return null;
  const { start, end, dates } = timeWindow;
  const inWindow = (d: string) => d > start && d <= end;
  const withOps = governed(trades).fixedIncome;
  const noTrade = fixedIncome.filter(t => !withOps.has(t.id)).map(t => ({ data: t.data, aplicado: t.aplicado }));
  const deals = cashFlowsFromTrades(trades, [], noTrade).filter(f => inWindow(f.date));
  const contributions = deals.filter(f => f.amount > 0).reduce((s, f) => s + f.amount, 0);
  const withdrawals = deals.filter(f => f.amount < 0).reduce((s, f) => s - f.amount, 0);
  const receivedItems = dividends.filter(p => inWindow(p.data)).reduce((s, p) => s + p.valor, 0);
  const startValue = snapshots[start].i, endValue = snapshots[end].i;
  const appreciation = endValue - startValue - contributions + withdrawals;
  const separable = trades.length > 0;
  const twr = separable
    ? profitability(dates.map(d => ({ date: d, value: snapshots[d].i })), cashFlowsFromTrades(trades, dividends, noTrade)).total
    : null;

  const alerts: string[] = [];
  // Operação registrada depois da foto que já deveria contê-la (ou que ficou de fora dela) distorce o rendimento
  const before = Date.parse(snapshots[start].takenAt ?? ""), after = Date.parse(snapshots[end].takenAt ?? "");
  if (!isNaN(before) && !isNaN(after)) {
    const validOnes = effectiveTrades(trades).filter(o => ["compra", "venda", "aplicacao", "resgate"].includes(o.tipo) && o.registrado);
    const between = (o: Trade) => Date.parse(o.registrado!) > before && Date.parse(o.registrado!) <= after;
    const initials = validOnes.filter(o => o.tipo === "compra" && o.inicial && between(o));
    if (initials.length) alerts.push(`Saldo inicial lançado neste período (${names(initials.map(o => o.ativo))}). Se o ativo ainda não aparecia no painel, o valor dele entrou como valorização.`);
    const retroactive = validOnes.filter(o => !(o.tipo === "compra" && o.inicial) && o.data <= start && between(o));
    if (retroactive.length) alerts.push(`Operações com data até ${dateBR(start)} lançadas depois da foto desse dia (${names(retroactive.map(o => o.ativo))}). Se elas mudaram a carteira, a diferença aparece como valorização.`);
    const late = validOnes.filter(o => inWindow(o.data) && Date.parse(o.registrado!) > after);
    if (late.length) alerts.push(`Operações do período lançadas depois da foto de ${dateBR(end)} (${names(late.map(o => o.ativo))}): elas entram na conta de aportes, mas ainda não estão no valor final.`);
  }
  for (const d of [start, end]) {
    const f = snapshots[d], failures = [...(f.stale ?? []).map(s => s.asset), ...(f.missing ?? [])];
    if (failures.length) alerts.push(`Na foto de ${dateBR(d)} faltou a cotação de ${names(failures)}: o valor desse dia é aproximado.`);
  }

  return { ...timeWindow, startValue, endValue, contributions, withdrawals, dividends: receivedItems, appreciation, yieldValue: appreciation + receivedItems, twr, separable, alerts };
}

export type PositionsOfDay = { date: string; positions: { key: string; asset: string; pnl: number | null }[] };
export type Contribution = { key: string; asset: string; pnl: number };
// Soma o PnL diário (só variação de preço) de cada ativo
export function contributions(days: PositionsOfDay[]): { altas: Contribution[]; baixas: Contribution[] } {
  const lookup = new Map<string, Contribution>();
  for (const d of days) {
    for (const l of d.positions) {
      if (l.pnl == null) continue;
      const c = lookup.get(l.key) ?? { key: l.key, asset: l.asset, pnl: 0 };
      c.pnl += l.pnl;
      lookup.set(l.key, c);
    }
  }
  const allItems = [...lookup.values()];
  return {
    altas: allItems.filter(c => c.pnl >= 0.005).sort((a, b) => b.pnl - a.pnl).slice(0, 5),
    baixas: allItems.filter(c => c.pnl <= -0.005).sort((a, b) => a.pnl - b.pnl).slice(0, 5),
  };
}

export type BudgetMonthData = { month: string; income: number; expenses: number; areas?: Record<string, number> };
export const COMPARISON_MONTHS = 6;
// Área acima do padrão: pelo menos 20% e R$ 100 acima da média
export const PCT_ABOVE = 0.20, MIN_ABOVE = 100;

export type AreaInMonth = { area: string; spent: number; average: number | null; above: boolean };
export type Savings = {
  income: number; spending: number; leftover: number; rate: number | null; // sobra ÷ renda (%)
  comparisonData: { months: number; spending: number; rate: number | null } | null;
  series: { month: string; rate: number | null; leftover: number }[];
  areas: AreaInMonth[];
};

const average = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const rateOf = (income: number, expensesList: number) => income > 0 ? (income - expensesList) / income * 100 : null;

export function monthSavings(summaries: BudgetMonthData[], month: string): Savings {
  const current = summaries.find(r => r.month === month) ?? { month, income: 0, expenses: 0, areas: {} };
  const earlier = summaries.filter(r => r.month < month && (r.income > 0 || r.expenses > 0)).sort((a, b) => a.month.localeCompare(b.month)).slice(-COMPARISON_MONTHS);
  // taxa média ponderada: só os meses com renda lançada
  const withIncome = earlier.filter(r => r.income > 0);
  const withSpending = earlier.filter(r => r.expenses > 0);
  const comparisonData = withSpending.length ? {
    months: withSpending.length, spending: average(withSpending.map(r => r.expenses)),
    rate: rateOf(withIncome.reduce((s, r) => s + r.income, 0), withIncome.reduce((s, r) => s + r.expenses, 0)),
  } : null;
  const ids = [...new Set([...Object.keys(current.areas ?? {}), ...withSpending.flatMap(r => Object.keys(r.areas ?? {}))])];
  const areas = ids.map(area => {
    const spent = current.areas?.[area] ?? 0;
    const m = withSpending.length ? average(withSpending.map(r => r.areas?.[area] ?? 0)) : null;
    // com um mês só de comparação não há padrão para fugir dele
    const above = m != null && withSpending.length >= 2 && spent - m >= MIN_ABOVE && spent >= m * (1 + PCT_ABOVE);
    return { area, spent, average: m, above };
  }).filter(a => a.spent > 0 || (a.average ?? 0) > 0);
  return {
    income: current.income, spending: current.expenses, leftover: current.income - current.expenses, rate: rateOf(current.income, current.expenses), comparisonData,
    series: [...earlier, current].filter(r => r.income > 0 || r.expenses > 0).map(r => ({ month: r.month, rate: rateOf(r.income, r.expenses), leftover: r.income - r.expenses })),
    areas,
  };
}

// Aporte líquido do mês do calendário, pelas operações (compras e aplicações menos vendas e resgates)
export function investedInMonth(trades: Trade[], month: string): number {
  return cashFlowsFromTrades(trades, []).filter(f => f.date.startsWith(month)).reduce((s, f) => s + f.amount, 0);
}
