// Meal voucher (and other benefit cards) as an account: opening balance + credits and refunds − spending ± adjustments.

export type VoucherAccountData = { id: string; nome: string; creditoMensal?: number; diaCredito?: number; saldoInicial: number; dataInicio: string };
export type MovementType = "credito" | "gasto" | "estorno" | "ajuste";
export type VoucherMovement = { id: string; conta: string; data: string; tipo: MovementType; descricao?: string; valor: number; categoria?: string };

export const effect = (m: VoucherMovement) => m.tipo === "gasto" ? -m.valor : m.tipo === "ajuste" ? m.valor : m.valor;

const ofAccount = (account: VoucherAccountData, ms: VoucherMovement[]) => ms.filter(m => m.conta === account.id && m.data >= account.dataInicio);
// By date; on the same day, in the order they were entered
const inOrder = (ms: VoucherMovement[]) => ms.map((m, i) => ({ m, i })).sort((a, b) => a.m.data.localeCompare(b.m.data) || a.i - b.i).map(x => x.m);

export function balance(account: VoucherAccountData, ms: VoucherMovement[], until?: string): number {
  return ofAccount(account, ms).filter(m => !until || m.data <= until).reduce((s, m) => s + effect(m), account.saldoInicial);
}

// Month statement (YYYY-MM): balance before the month, entries with the balance after each one, and the closing balance
export function statement(account: VoucherAccountData, ms: VoucherMovement[], month: string) {
  const before = ofAccount(account, ms).filter(m => m.data < month + "-01");
  const initial = before.reduce((s, m) => s + effect(m), account.saldoInicial);
  let streak = initial;
  const rows = inOrder(ofAccount(account, ms).filter(m => m.data.startsWith(month))).map(m => ({ ...m, balance: (streak += effect(m)) }));
  return { openingBalance: initial, rows, closingBalance: streak };
}

export type VoucherMonthSummary = { month: string; credits: number; spending: number; reversals: number; adjustments: number; balance: number };
export function monthlySummary(account: VoucherAccountData, ms: VoucherMovement[], untilMonth: string): VoucherMonthSummary[] {
  const out: VoucherMonthSummary[] = [];
  let s = account.saldoInicial;
  const ofMonth = (month: string, t: MovementType) => ofAccount(account, ms).filter(m => m.tipo === t && m.data.startsWith(month)).reduce((a, m) => a + m.valor, 0);
  for (let month = account.dataInicio.slice(0, 7); month <= untilMonth; month = addMonthTo(month, 1)) {
    const credits = ofMonth(month, "credito"), spending = ofMonth(month, "gasto"), reversals = ofMonth(month, "estorno"), adjustments = ofMonth(month, "ajuste");
    s += credits + reversals + adjustments - spending;
    out.push({ month, credits, spending, reversals, adjustments, balance: s });
  }
  return out;
}

// Credit date in the month (the configured day, or the last day of a shorter month)
export function creditDate(account: VoucherAccountData, month: string): string | null {
  if (!account.diaCredito) return null;
  const [y, m] = month.split("-").map(Number);
  const day = Math.min(account.diaCredito, new Date(y, m, 0).getDate());
  return `${month}-${String(day).padStart(2, "0")}`;
}

// The month's credit should have arrived and was not entered: returns the expected date
export function pendingCredit(account: VoucherAccountData, ms: VoucherMovement[], today: string): string | null {
  if (!account.creditoMensal) return null;
  const data = creditDate(account, today.slice(0, 7));
  if (!data || data > today || data < account.dataInicio) return null;
  return ofAccount(account, ms).some(m => m.tipo === "credito" && m.data.startsWith(today.slice(0, 7))) ? null : data;
}

export function nextCredit(account: VoucherAccountData, today: string): string | null {
  const thisOne = creditDate(account, today.slice(0, 7));
  if (!thisOne) return null;
  return thisOne > today ? thisOne : creditDate(account, addMonthTo(today.slice(0, 7), 1));
}

// Of this month's credit, what is left and how much can be spent per day (calendar days until the next credit,
// counting today), leaving the balance carried from earlier months alone
export function monthPace(account: VoucherAccountData, ms: VoucherMovement[], today: string) {
  const month = today.slice(0, 7);
  const ofMonth = ofAccount(account, ms).filter(m => m.data.startsWith(month) && m.data <= today);
  const cameIn = ofMonth.filter(m => m.tipo !== "gasto" && m.tipo !== "ajuste").reduce((s, m) => s + m.valor, 0);
  const didSpend = ofMonth.filter(m => m.tipo === "gasto").reduce((s, m) => s + m.valor, 0);
  const nextItem = nextCredit(account, today);
  const days = nextItem ? Math.max(1, Math.round((new Date(nextItem + "T12:00:00").getTime() - new Date(today + "T12:00:00").getTime()) / 864e5)) : null;
  const surplus = cameIn - didSpend;
  return { cameIn, spent: didSpend, leftover: surplus, nextCredit: nextItem, days, perDay: days ? Math.max(0, surplus) / days : null };
}

// Adjustment that makes the balance match the card's app
export const adjustmentForBalance = (current: number, inApp: number) => Math.round((inApp - current) * 100) / 100;

const addMonthTo = (month: string, n: number) => {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
