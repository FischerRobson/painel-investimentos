// Cada mês é um documento (/api/budget/months/AAAA-MM) com ETag próprio; metas (/settings) e regras (/rules) também.
import { apiFetch, errorText } from "./api";
import { registerFlush, saveStore } from "./salvar";
import { effectiveTrades, tradeAmount, type Trade } from "../motor";

export type AreaId = "fixedCosts" | "comfort" | "pleasures" | "education" | "financialFreedom";
export type Area = { id: AreaId; name: string; color: string; automatic?: boolean };
export const AREAS: Area[] = [
  { id: "fixedCosts", name: "Custos fixos", color: "--s1" },
  { id: "comfort", name: "Conforto", color: "--s3" },
  { id: "pleasures", name: "Prazeres", color: "--s5" },
  { id: "education", name: "Educação", color: "--s4" },
  { id: "financialFreedom", name: "Liberdade financeira", color: "--s7", automatic: true },
];
export const MANUAL_AREAS = AREAS.filter(a => !a.automatic);
export const PAYMENT_METHODS: Record<string, string> = { creditCard: "Cartão", creditPix: "Pix no crédito", pix: "Pix", debitCard: "Débito", transfer: "Transferência", bill: "Boleto/conta", other: "Outro" };

export type Entry = { id: string; date: string; description: string; amount: number; method?: string; installment?: string; area?: AreaId; [other: string]: unknown };
export type Month = { incomes: Entry[]; expenses: Entry[] };
export type Targets = { targets: Partial<Record<AreaId, number>>; referenceIncome?: number };
export type Rule = { id: string; match: string; description: string; area?: AreaId };
export type MonthSummary = { month: string; income: number; expenses: number };
export type Kind = "income" | "expense";
export const keyOf = (t: Kind) => t === "expense" ? "expenses" : "incomes";

export const VALID_MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
export const monthOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
export const addMonthsTo = (key: string, n: number) => { const [y, m] = key.split("-").map(Number); return monthOf(new Date(y, m - 1 + n, 1)); };
const dateInMonth = (key: string) => { const [y, m] = key.split("-").map(Number); return new Date(y, m - 1, 15); };
export const monthTitle = (key: string) => { const s = dateInMonth(key).toLocaleDateString("pt-BR", { month: "long", year: "numeric" }); return s[0].toUpperCase() + s.slice(1); };
export const shortMonth = (key: string) => { const d = dateInMonth(key); return d.toLocaleDateString("pt-BR", { month: "short" }).replace(".", "") + "/" + String(d.getFullYear()).slice(2); };

export function totalsOf(d: Month) {
  const areas = Object.fromEntries(AREAS.map(a => [a.id, 0])) as Record<string, number>;
  d.expenses.forEach(e => { areas[e.area ?? ""] = (areas[e.area ?? ""] || 0) + e.amount; });
  return { income: d.incomes.reduce((s, i) => s + i.amount, 0), expenses: d.expenses.reduce((s, e) => s + e.amount, 0), areas };
}
export type Totals = ReturnType<typeof totalsOf>;
export const targetsTotal = (t: Partial<Record<AreaId, number>>) => AREAS.reduce((s, a) => s + (Number(t[a.id]) || 0), 0);

// Renda que vale para as metas: a do mês; senão a de referência; senão a do último mês anterior com entradas
export type Reference = { income: number; source: "month" | "setting" | "history" | null; month?: string };
export function reference(t: Totals, targets: Targets, summary: MonthSummary[], month: string): Reference {
  if (t.income > 0) return { income: t.income, source: "month" };
  if (targets.referenceIncome && targets.referenceIncome > 0) return { income: targets.referenceIncome, source: "setting" };
  const prev = summary.filter(s => s.month < month && s.income > 0).sort((a, b) => b.month.localeCompare(a.month))[0];
  return prev ? { income: prev.income, source: "history", month: prev.month } : { income: 0, source: null };
}

export type AreaValue = { area: Area; target: number; goal: number; spent: number };
export const areaValues = (t: Totals, ref: Reference, targets: Targets): AreaValue[] => AREAS.map(area => {
  const target = targets.targets[area.id] || 0;
  const spent = area.automatic ? Math.max(0, ref.income - t.expenses) : t.areas[area.id] || 0;
  return { area, target, goal: ref.income * target / 100, spent };
});

export const normText = (t: unknown) => String(t ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
export type Filter = { kind: "all" | Kind; area: string; method: string; q: string; from: string; to: string; sort: string };
export const DEFAULT_FILTER: Filter = { kind: "all", area: "", method: "", q: "", from: "", to: "", sort: "date-desc" };
export const isFilterActive = (f: Filter) => (Object.keys(DEFAULT_FILTER) as (keyof Filter)[]).some(k => k !== "sort" && f[k] !== DEFAULT_FILTER[k]);
export type ListItem = Entry & { kind: Kind };
export function filterEntries(d: Month, f: Filter): ListItem[] {
  const q = normText(f.q);
  const list: ListItem[] = [
    ...(f.kind !== "expense" && !f.area ? d.incomes.map(x => ({ ...x, kind: "income" as const })) : []),
    ...(f.kind !== "income" ? d.expenses.map(x => ({ ...x, kind: "expense" as const })) : []),
  ].filter(x => (!f.area || x.area === f.area) && (!f.method || x.method === f.method)
    && (!f.from || x.date >= f.from) && (!f.to || x.date <= f.to) && (!q || normText(x.description).includes(q)));
  const [key, dir] = f.sort.split("-"), sign = dir === "asc" ? 1 : -1;
  const byText = (a: ListItem, b: ListItem) => a.description.localeCompare(b.description, "pt-BR");
  return list.sort(key === "amount"
    ? (a, b) => sign * (a.amount - b.amount) || byText(a, b)
    : (a, b) => sign * a.date.localeCompare(b.date) || byText(a, b));
}

// Regras de descrição
// A regra mais específica (trecho mais longo) que a descrição contém, sem diferenciar maiúsculas e acentos
export function ruleFor(description: string, rules: Rule[]): Rule | null {
  const text = normText(description);
  return [...rules].sort((a, b) => normText(b.match).length - normText(a.match).length)
    .find(r => normText(r.match) && text.includes(normText(r.match))) || null;
}
// Aplica a regra aos lançamentos do mês; changed = quantos mudaram
export function applyRule(d: Month, rule: Rule): { mes: Month; changed: number } {
  let changed = 0;
  const hits = (t: string) => ruleFor(t, [rule]) !== null;
  const rename = (x: Entry, isExpense: boolean) => {
    if (!hits(x.description) || x.description === rule.description && (!rule.area || !isExpense || x.area === rule.area)) return x;
    changed++;
    return { ...x, description: rule.description, ...(rule.area && isExpense ? { area: rule.area } : {}) };
  };
  const month = { ...d, incomes: d.incomes.map(x => rename(x, false)), expenses: d.expenses.map(x => rename(x, true)) };
  return { mes: month, changed };
}

// Lançamentos recorrentes
// Regra: aluguel, assinaturas, salário... Cada mês aberto ganha o lançamento da regra (id "rec-{regra}-{mês}", que não duplica);
// "gerados" guarda mês → regras já criadas, então um lançamento apagado não volta.
export type RecurringRule = {
  id: string; kind: Kind; description: string; amount: number; area?: AreaId; method?: string;
  day: number; start: string; end?: string;
};
export type RecurringDoc = { rules: RecurringRule[]; generated: Record<string, string[]> };

export const recurringId = (ruleId: string, month: string) => `rec-${ruleId}-${month}`;
export const isRecurring = (id: string) => id.startsWith("rec-");
export const activeRule = (r: RecurringRule, month: string) => r.start <= month && (!r.end || r.end >= month);
// Data da regra no mês (mês mais curto usa o último dia)
export function ruleDate(r: RecurringRule, month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${month}-${String(Math.min(r.day, new Date(y, m, 0).getDate())).padStart(2, "0")}`;
}

// Cria no mês os lançamentos das regras ativas que ainda não foram criados. Só vale para o mês atual e os anteriores:
// meses futuros aparecem como "previsto" (projetarRecorrentes) e são criados quando chegarem.
export function generateForMonth(month: string, payload: Month, doc: RecurringDoc, today: string): { mes: Month; regras: string[]; criados: number } {
  const ja = new Set(doc.generated[month] ?? []);
  if (month > today.slice(0, 7)) return { mes: payload, regras: [...ja], criados: 0 };
  const existing = new Set([...payload.incomes, ...payload.expenses].map(x => x.id));
  const incomes = [...payload.incomes], expenses = [...payload.expenses];
  let created = 0;
  for (const r of doc.rules) {
    if (!activeRule(r, month) || ja.has(r.id)) continue;
    ja.add(r.id);
    const id = recurringId(r.id, month);
    if (existing.has(id)) continue; // já existe (marcação perdida): só registra
    const base = { id, date: ruleDate(r, month), description: r.description, amount: r.amount, ...(r.method ? { method: r.method } : {}) };
    if (r.kind === "income") incomes.push(base); else expenses.push({ ...base, area: r.area });
    created++;
  }
  return { mes: created ? { incomes, expenses } : payload, regras: [...ja], criados: created };
}

export function projectRecurring(doc: RecurringDoc, month: string, payload: Month): { entradas: number; saidas: number } {
  const ja = new Set(doc.generated[month] ?? []);
  const existing = new Set([...payload.incomes, ...payload.expenses].map(x => x.id));
  let inflows = 0, outflows = 0;
  for (const r of doc.rules) {
    if (!activeRule(r, month) || ja.has(r.id) || existing.has(recurringId(r.id, month))) continue;
    if (r.kind === "income") inflows += r.amount; else outflows += r.amount;
  }
  return { entradas: inflows, saidas: outflows };
}

export type NextMonthRow = { mes: string; parcelas: number; qtdParcelas: number; recorrentes: number; outros: number; total: number; entradas: number };
// Comprometido de um mês futuro: parcelas do cartão já lançadas, recorrentes (lançados ou previstos) e outros lançamentos
export function committedThisMonth(month: string, payload: Month, doc: RecurringDoc): NextMonthRow {
  let installments = 0, installmentCount = 0, recurring = 0, others = 0;
  for (const e of payload.expenses) {
    if (e.installment) { installments += e.amount; installmentCount++; }
    else if (isRecurring(e.id)) recurring += e.amount;
    else others += e.amount;
  }
  const forecast = projectRecurring(doc, month, payload);
  recurring += forecast.saidas;
  const inflows = payload.incomes.reduce((s, i) => s + i.amount, 0) + forecast.entradas;
  return { mes: month, parcelas: installments, qtdParcelas: installmentCount, recorrentes: recurring, outros: others, total: installments + recurring + others, entradas: inflows };
}

// Investimentos do mês
// Compras, aplicações, vendas e resgates da carteira no mês. Não são lançamentos do orçamento (quem lança é a página
// Operações), mas mostram para onde foi a sobra. Estornos e operações estornadas ficam de fora; o saldo inicial não é do mês.
export const INVESTMENT_TYPES: Trade["tipo"][] = ["compra", "aplicacao", "venda", "resgate"];
export type InvestmentList = { itens: Trade[]; aportes: number; resgates: number; liquido: number };
export function monthInvestments(ops: Trade[], month: string): InvestmentList {
  const items = effectiveTrades(ops)
    .filter(o => o.data.startsWith(month) && !o.inicial && INVESTMENT_TYPES.includes(o.tipo))
    .sort((a, b) => b.data.localeCompare(a.data) || (b.registrado ?? "").localeCompare(a.registrado ?? "") || a.ativo.localeCompare(b.ativo));
  const total = (kinds: Trade["tipo"][]) => items.filter(o => kinds.includes(o.tipo)).reduce((s, o) => s + tradeAmount(o), 0);
  const contributions = total(["compra", "aplicacao"]), redemptions = total(["venda", "resgate"]);
  return { itens: items, aportes: contributions, resgates: redemptions, liquido: contributions - redemptions };
}

export type Notice = { area: AreaId; nivel: "estourou" | "quase" | "ritmo"; texto: string };
export const WARNING_LIMIT = 0.8;
const money = (v: number) => "R$ " + v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Áreas que passaram da meta, que já usaram 80% dela ou que, no ritmo do mês, vão passar. Só vale para o mês atual.
// Custos fixos ficam fora do ritmo (aluguel e contas caem no começo do mês e distorceriam a projeção).
export function spendingAlerts(areas: AreaValue[], ref: Reference, today: string, month: string): Notice[] {
  if (month !== today.slice(0, 7) || !(ref.income > 0)) return [];
  const [y, m] = month.split("-").map(Number);
  const days = new Date(y, m, 0).getDate(), day = Number(today.slice(8)), remaining = days - day;
  const out: Notice[] = [];
  for (const v of areas) {
    if (v.area.automatic || !(v.goal > 0)) continue;
    const usage = v.spent / v.goal;
    const missingAmount = remaining === 0 ? "hoje é o último dia" : `${remaining === 1 ? "falta 1 dia" : `faltam ${remaining} dias`}`;
    if (usage > 1) out.push({ area: v.area.id, nivel: "estourou", texto: `${v.area.name} passou da meta: ${money(v.spent)} de ${money(v.goal)} (${money(v.spent - v.goal)} acima), ${missingAmount}.` });
    else if (usage >= WARNING_LIMIT) out.push({ area: v.area.id, nivel: "quase", texto: `${v.area.name} já usou ${Math.round(usage * 100)}% da meta (${money(v.spent)} de ${money(v.goal)}); sobram ${money(v.goal - v.spent)} e ${missingAmount}.` });
    else if (v.area.id !== "fixedCosts" && day >= 5 && v.spent > 0) {
      const projection = v.spent / day * days;
      if (projection > v.goal) out.push({ area: v.area.id, nivel: "ritmo", texto: `No ritmo atual, ${v.area.name} passa da meta: projeção de ${money(projection)} no mês contra ${money(v.goal)}.` });
    }
  }
  const weight = { estourou: 0, quase: 1, ritmo: 2 };
  return out.sort((a, b) => weight[a.nivel] - weight[b.nivel]);
}

const etagOf = (r: Response) => (r.headers.get("ETag") || "").replace(/"/g, "") || null;
const conditionalHeaders = (etag: string | null): Record<string, string> =>
  etag ? { "If-Match": `"${etag}"` } : { "If-None-Match": "*" };

export const sideEffects = {
  conflito: (who: string) => {
    alert(`${who} em outro dispositivo. A página vai recarregar com a versão mais recente.`);
    location.reload();
  },
};

async function getWithEtag<T>(url: string): Promise<{ v: T; etag: string | null }> {
  const r = await apiFetch(url);
  if (!r.ok) throw new Error(await errorText(r));
  return { v: await r.json() as T, etag: etagOf(r) };
}

const monthEtags: Record<string, string | null> = {};
let targetsEtag: string | null = null, rulesEtag: string | null = null, recurringEtag: string | null = null;

export const api = {
  async metas() { const { v, etag } = await getWithEtag<Targets>("/api/budget/settings"); targetsEtag = etag; return v; },
  async regras() { const { v, etag } = await getWithEtag<{ rules: Rule[] }>("/api/budget/rules"); rulesEtag = etag; return v; },
  async mes(m: string) { const { v, etag } = await getWithEtag<Month>(`/api/budget/months/${m}`); monthEtags[m] = etag; return v; },
  // Leitura de um mês sem guardar o ETag (próximos meses): quem edita o mês é a tela principal
  async lerMes(m: string): Promise<Month> { return (await getWithEtag<Month>(`/api/budget/months/${m}`)).v; },
  async recorrentes(): Promise<RecurringDoc> {
    const { v, etag } = await getWithEtag<Partial<RecurringDoc>>("/api/budget/recurring");
    recurringEtag = etag;
    return { rules: v.rules ?? [], generated: v.generated ?? {} };
  },
  // Grava as regras e o que já foi gerado; null se deu certo, ou a mensagem do erro
  async salvarRecorrentes(doc: RecurringDoc): Promise<string | null> {
    let error: string | null = null;
    await put("/api/budget/recurring", doc, recurringEtag, e => { recurringEtag = e; }, "Os lançamentos recorrentes foram alterados", msg => { error = msg; });
    return error;
  },
  async resumo(m: string): Promise<MonthSummary[]> {
    const r = await apiFetch(`/api/budget/summary?to=${m}&months=12`);
    return r.ok ? r.json() : [];
  },
  // Metas e regras gravam na hora (sem agrupar); true quando o servidor aceitou
  async salvarMetas(m: Targets): Promise<boolean> {
    return put("/api/budget/settings", m, targetsEtag, e => { targetsEtag = e; }, "As metas foram alteradas");
  },
  async salvarRegras(rules: Rule[]): Promise<string | null> {
    let error: string | null = null;
    await put("/api/budget/rules", { rules }, rulesEtag, e => { rulesEtag = e; }, "As regras foram alteradas", msg => { error = msg; });
    return error;
  },
};

async function put(url: string, body: unknown, etag: string | null, newEtag: (e: string | null) => void, who: string,
  handleError?: (msg: string) => void): Promise<boolean> {
  saveStore.definir({ estado: "pendente" });
  try {
    const r = await apiFetch(url, { method: "PUT", headers: { "Content-Type": "application/json", ...conditionalHeaders(etag) }, body: JSON.stringify(body) });
    if (r.status === 412) {
      saveStore.definir({ estado: "erro", msg: "conflito" });
      sideEffects.conflito(who);
      return false;
    }
    if (!r.ok) throw new Error(await errorText(r));
    newEtag(etagOf(r));
    saveStore.definir({ estado: "ok" });
    return true;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    saveStore.definir({ estado: "erro", msg });
    handleError?.(msg);
    return false;
  }
}

// Lançamentos do mês: alterações seguidas (400 ms) viram um PUT só; os PUTs saem um de cada vez
let timer: ReturnType<typeof setTimeout> | undefined;
let pending: { mes: string; body: string } | null = null;
let queue: Promise<unknown> = Promise.resolve();
export const monthWriter = {
  agendar(month: string, d: Month): void {
    clearTimeout(timer);
    saveStore.definir({ estado: "pendente" });
    pending = { mes: month, body: JSON.stringify(d) };
    timer = setTimeout(() => void monthWriter.descarregar(), 400);
  },
  // Grava já o que estiver pendente (antes de trocar de mês ou de importar)
  descarregar(): Promise<unknown> {
    clearTimeout(timer);
    if (!pending) return queue;
    const { mes: month, body } = pending;
    pending = null;
    queue = queue.then(() => put(`/api/budget/months/${month}`, JSON.parse(body), monthEtags[month] ?? null, e => { monthEtags[month] = e; }, "Este mês foi alterado"));
    return queue;
  },
};
registerFlush(() => void monthWriter.descarregar());
