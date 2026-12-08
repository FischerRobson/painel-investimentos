// Month close: where the change in invested wealth came from (contributions, price change, dividends), how much of the
// income was saved and what was out of the ordinary. Pure math: the page fetches the data.
// Wealth comes from the 6 pm snapshots (historico.json, investments only). The window runs from the last snapshot BEFORE the
// month to the month's last snapshot. Cash flows are the same as the time-weighted return (cashFlowsFromTrades), dated after
// the first snapshot and up to the last. Price change is the remainder: end − start − contributions + withdrawals. Dividends
// are not in the snapshots (the app does not track cash), so the return is price change + dividends.
import { effectiveTrades, cashFlowsFromTrades, governed, profitability, type Trade, type Dividend } from "./trades";
import type { FixedIncomeHolding } from "./core";

export type MonthSnapshot = { i: number; takenAt?: string; stale?: { asset: string }[]; missing?: string[] };

export type TimeWindow = { start: string; end: string; dates: string[]; /* no snapshot before the month */ startsInMonth: boolean };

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
  yieldValue: number; // price change + dividends
  twr: number | null; // time-weighted return (%)
  separable: boolean; // without trades, contributions cannot be told apart from returns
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
  // A trade recorded after the snapshot that should include it (or left out of it) distorts the return
  const before = Date.parse(snapshots[start].takenAt ?? ""), after = Date.parse(snapshots[end].takenAt ?? "");
  if (!isNaN(before) && !isNaN(after)) {
    const effective = effectiveTrades(trades).filter(o => ["compra", "venda", "aplicacao", "resgate"].includes(o.tipo) && o.registrado);
    const between = (o: Trade) => Date.parse(o.registrado!) > before && Date.parse(o.registrado!) <= after;
    const initials = effective.filter(o => o.tipo === "compra" && o.inicial && between(o));
    if (initials.length) alerts.push(`Saldo inicial lançado neste período (${names(initials.map(o => o.ativo))}). Se o ativo ainda não aparecia no painel, o valor dele entrou como valorização.`);
    const retroactive = effective.filter(o => !(o.tipo === "compra" && o.inicial) && o.data <= start && between(o));
    if (retroactive.length) alerts.push(`Operações com data até ${dateBR(start)} lançadas depois da foto desse dia (${names(retroactive.map(o => o.ativo))}). Se elas mudaram a carteira, a diferença aparece como valorização.`);
    const late = effective.filter(o => inWindow(o.data) && Date.parse(o.registrado!) > after);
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
// Sum of each asset's daily PnL (price change only)
export function contributions(days: PositionsOfDay[]): { gains: Contribution[]; losses: Contribution[] } {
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
    gains: allItems.filter(c => c.pnl >= 0.005).sort((a, b) => b.pnl - a.pnl).slice(0, 5),
    losses: allItems.filter(c => c.pnl <= -0.005).sort((a, b) => a.pnl - b.pnl).slice(0, 5),
  };
}

export type BudgetMonthData = { month: string; income: number; expenses: number; areas?: Record<string, number> };
export const COMPARISON_MONTHS = 6;
// Area above its usual level: at least 20% and R$ 100 above the average
export const PCT_ABOVE = 0.20, MIN_ABOVE = 100;

export type AreaInMonth = { area: string; spent: number; average: number | null; above: boolean };
export type Savings = {
  income: number; spending: number; leftover: number; rate: number | null; // leftover ÷ income (%)
  comparisonData: { months: number; spending: number; rate: number | null } | null;
  series: { month: string; rate: number | null; leftover: number }[];
  areas: AreaInMonth[];
};

const average = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const rateOf = (income: number, expensesList: number) => income > 0 ? (income - expensesList) / income * 100 : null;

export function monthSavings(summaries: BudgetMonthData[], month: string): Savings {
  const current = summaries.find(r => r.month === month) ?? { month, income: 0, expenses: 0, areas: {} };
  const earlier = summaries.filter(r => r.month < month && (r.income > 0 || r.expenses > 0)).sort((a, b) => a.month.localeCompare(b.month)).slice(-COMPARISON_MONTHS);
  // weighted average rate: only months with income entered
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
    // with a single month to compare there is no pattern to stray from
    const above = m != null && withSpending.length >= 2 && spent - m >= MIN_ABOVE && spent >= m * (1 + PCT_ABOVE);
    return { area, spent, average: m, above };
  }).filter(a => a.spent > 0 || (a.average ?? 0) > 0);
  return {
    income: current.income, spending: current.expenses, leftover: current.income - current.expenses, rate: rateOf(current.income, current.expenses), comparisonData,
    series: [...earlier, current].filter(r => r.income > 0 || r.expenses > 0).map(r => ({ month: r.month, rate: rateOf(r.income, r.expenses), leftover: r.income - r.expenses })),
    areas,
  };
}

// Net contribution in the calendar month from trades (buys and investments minus sales and redemptions)
export function investedInMonth(trades: Trade[], month: string): number {
  return cashFlowsFromTrades(trades, []).filter(f => f.date.startsWith(month)).reduce((s, f) => s + f.amount, 0);
}
