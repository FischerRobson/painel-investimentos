// VR (e outros cartões de benefício) tratado como conta: saldo inicial + créditos e estornos − gastos ± ajustes.
// Contas puras; a página só busca /api/budget/vr e mostra.

export type VoucherAccountData = { id: string; nome: string; creditoMensal?: number; diaCredito?: number; saldoInicial: number; dataInicio: string };
export type MovementType = "credito" | "gasto" | "estorno" | "ajuste";
export type VoucherMovement = { id: string; conta: string; data: string; tipo: MovementType; descricao?: string; valor: number; categoria?: string };

// Efeito no saldo: gasto tira; crédito e estorno põem; ajuste já vem com sinal
export const effect = (m: VoucherMovement) => m.tipo === "gasto" ? -m.valor : m.tipo === "ajuste" ? m.valor : m.valor;

const ofAccount = (account: VoucherAccountData, ms: VoucherMovement[]) => ms.filter(m => m.conta === account.id && m.data >= account.dataInicio);
// Por data; no mesmo dia, na ordem em que foram lançados
const inOrder = (ms: VoucherMovement[]) => ms.map((m, i) => ({ m, i })).sort((a, b) => a.m.data.localeCompare(b.m.data) || a.i - b.i).map(x => x.m);

export function balance(account: VoucherAccountData, ms: VoucherMovement[], until?: string): number {
  return ofAccount(account, ms).filter(m => !until || m.data <= until).reduce((s, m) => s + effect(m), account.saldoInicial);
}

// Extrato do mês (AAAA-MM): saldo antes do mês, lançamentos com o saldo depois de cada um e o saldo no fim
export function statement(account: VoucherAccountData, ms: VoucherMovement[], month: string) {
  const before = ofAccount(account, ms).filter(m => m.data < month + "-01");
  const initial = before.reduce((s, m) => s + effect(m), account.saldoInicial);
  let streak = initial;
  const rows = inOrder(ofAccount(account, ms).filter(m => m.data.startsWith(month))).map(m => ({ ...m, saldo: (streak += effect(m)) }));
  return { inicial: initial, linhas: rows, final: streak };
}

export type VoucherMonthSummary = { mes: string; creditos: number; gastos: number; estornos: number; ajustes: number; saldo: number };
// Mês a mês, desde o início da conta até o mês dado
export function monthlySummary(account: VoucherAccountData, ms: VoucherMovement[], untilMonth: string): VoucherMonthSummary[] {
  const out: VoucherMonthSummary[] = [];
  let s = account.saldoInicial;
  const ofMonth = (month: string, t: MovementType) => ofAccount(account, ms).filter(m => m.tipo === t && m.data.startsWith(month)).reduce((a, m) => a + m.valor, 0);
  for (let month = account.dataInicio.slice(0, 7); month <= untilMonth; month = addMonthTo(month, 1)) {
    const credits = ofMonth(month, "credito"), spending = ofMonth(month, "gasto"), reversals = ofMonth(month, "estorno"), adjustments = ofMonth(month, "ajuste");
    s += credits + reversals + adjustments - spending;
    out.push({ mes: month, creditos: credits, gastos: spending, estornos: reversals, ajustes: adjustments, saldo: s });
  }
  return out;
}

// Data do crédito no mês (dia configurado, ou o último dia se o mês for mais curto)
export function creditDate(account: VoucherAccountData, month: string): string | null {
  if (!account.diaCredito) return null;
  const [y, m] = month.split("-").map(Number);
  const day = Math.min(account.diaCredito, new Date(y, m, 0).getDate());
  return `${month}-${String(day).padStart(2, "0")}`;
}

// O crédito do mês já devia ter caído e não foi lançado: devolve a data sugerida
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

// Do crédito deste mês, quanto sobra e quanto dá para gastar por dia (dias corridos até o próximo crédito, contando hoje)
// sem mexer no saldo acumulado dos meses anteriores
export function monthPace(account: VoucherAccountData, ms: VoucherMovement[], today: string) {
  const month = today.slice(0, 7);
  const ofMonth = ofAccount(account, ms).filter(m => m.data.startsWith(month) && m.data <= today);
  const cameIn = ofMonth.filter(m => m.tipo !== "gasto" && m.tipo !== "ajuste").reduce((s, m) => s + m.valor, 0);
  const didSpend = ofMonth.filter(m => m.tipo === "gasto").reduce((s, m) => s + m.valor, 0);
  const nextItem = nextCredit(account, today);
  const days = nextItem ? Math.max(1, Math.round((new Date(nextItem + "T12:00:00").getTime() - new Date(today + "T12:00:00").getTime()) / 864e5)) : null;
  const surplus = cameIn - didSpend;
  return { entrou: cameIn, gastou: didSpend, sobra: surplus, proximo: nextItem, dias: days, porDia: days ? Math.max(0, surplus) / days : null };
}

// Ajuste para o saldo do painel bater com o do app do cartão
export const adjustmentForBalance = (current: number, inApp: number) => Math.round((inApp - current) * 100) / 100;

const addMonthTo = (month: string, n: number) => {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
