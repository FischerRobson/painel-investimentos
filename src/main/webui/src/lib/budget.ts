// Each month is a document (/api/budget/months/YYYY-MM) with its own ETag; so are the targets (/settings) and rules (/rules).
import { apiFetch, errorText } from "./api";
import { registerFlush, saveStore } from "./saveStatus";
import { effectiveTrades, tradeAmount, type Trade } from "../engine";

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

// Income used for the targets: the saved reference income; otherwise the month's; otherwise the last earlier month with income
export type Reference = { income: number; source: "month" | "setting" | "history" | null; month?: string };
export function reference(t: Totals, targets: Targets, summary: MonthSummary[], month: string): Reference {
  if (targets.referenceIncome && targets.referenceIncome > 0) return { income: targets.referenceIncome, source: "setting" };
  if (t.income > 0) return { income: t.income, source: "month" };
  const prev = summary.filter(s => s.month < month && s.income > 0).sort((a, b) => b.month.localeCompare(a.month))[0];
  return prev ? { income: prev.income, source: "history", month: prev.month } : { income: 0, source: null };
}

export type AreaValue = { area: Area; target: number; goal: number; spent: number };
// "contributed": the month's buys and investments (monthInvestments), which make up the automatic area
export const areaValues = (t: Totals, ref: Reference, targets: Targets, contributed = 0): AreaValue[] => AREAS.map(area => {
  const target = targets.targets[area.id] || 0;
  const spent = area.automatic ? contributed : t.areas[area.id] || 0;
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

// The most specific rule (longest match) contained in the description, ignoring case and accents
export function ruleFor(description: string, rules: Rule[]): Rule | null {
  const text = normText(description);
  return [...rules].sort((a, b) => normText(b.match).length - normText(a.match).length)
    .find(r => normText(r.match) && text.includes(normText(r.match))) || null;
}
export function applyRule(d: Month, rule: Rule): { month: Month; changed: number } {
  let changed = 0;
  const hits = (t: string) => ruleFor(t, [rule]) !== null;
  const rename = (x: Entry, isExpense: boolean) => {
    if (!hits(x.description) || x.description === rule.description && (!rule.area || !isExpense || x.area === rule.area)) return x;
    changed++;
    return { ...x, description: rule.description, ...(rule.area && isExpense ? { area: rule.area } : {}) };
  };
  const month = { ...d, incomes: d.incomes.map(x => rename(x, false)), expenses: d.expenses.map(x => rename(x, true)) };
  return { month, changed };
}

// Recurring entries (rent, subscriptions, salary...): each open month gets the rule's entry (id "rec-{rule}-{month}", never
// duplicated); "generated" maps month → rules already created, so a deleted entry does not come back.
export type RecurringRule = {
  id: string; kind: Kind; description: string; amount: number; area?: AreaId; method?: string;
  day: number; start: string; end?: string;
};
export type RecurringDoc = { rules: RecurringRule[]; generated: Record<string, string[]> };

export const recurringId = (ruleId: string, month: string) => `rec-${ruleId}-${month}`;
export const isRecurring = (id: string) => id.startsWith("rec-");
export const activeRule = (r: RecurringRule, month: string) => r.start <= month && (!r.end || r.end >= month);
// The rule's date in the month (a shorter month uses its last day)
export function ruleDate(r: RecurringRule, month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${month}-${String(Math.min(r.day, new Date(y, m, 0).getDate())).padStart(2, "0")}`;
}

// Only the current and earlier months: future months show the entries as "previsto" (projectRecurring) and create them when they arrive.
export function generateForMonth(month: string, payload: Month, doc: RecurringDoc, today: string): { month: Month; rules: string[]; created: number } {
  const ja = new Set(doc.generated[month] ?? []);
  if (month > today.slice(0, 7)) return { month: payload, rules: [...ja], created: 0 };
  const existing = new Set([...payload.incomes, ...payload.expenses].map(x => x.id));
  const incomes = [...payload.incomes], expenses = [...payload.expenses];
  let created = 0;
  for (const r of doc.rules) {
    if (!activeRule(r, month) || ja.has(r.id)) continue;
    ja.add(r.id);
    const id = recurringId(r.id, month);
    if (existing.has(id)) continue; // already exists (lost marker): just record it
    const base = { id, date: ruleDate(r, month), description: r.description, amount: r.amount, ...(r.method ? { method: r.method } : {}) };
    if (r.kind === "income") incomes.push(base); else expenses.push({ ...base, area: r.area });
    created++;
  }
  return { month: created ? { incomes, expenses } : payload, rules: [...ja], created };
}

export function projectRecurring(doc: RecurringDoc, month: string, payload: Month): { inflows: number; outflows: number } {
  const ja = new Set(doc.generated[month] ?? []);
  const existing = new Set([...payload.incomes, ...payload.expenses].map(x => x.id));
  let inflows = 0, outflows = 0;
  for (const r of doc.rules) {
    if (!activeRule(r, month) || ja.has(r.id) || existing.has(recurringId(r.id, month))) continue;
    if (r.kind === "income") inflows += r.amount; else outflows += r.amount;
  }
  return { inflows, outflows };
}

export type NextMonthRow = { month: string; installments: number; installmentCount: number; recurring: number; others: number; total: number; inflows: number };
// Committed in a future month: card installments already entered, recurring entries (entered or projected) and other entries
export function committedThisMonth(month: string, payload: Month, doc: RecurringDoc): NextMonthRow {
  let installments = 0, installmentCount = 0, recurring = 0, others = 0;
  for (const e of payload.expenses) {
    if (e.installment) { installments += e.amount; installmentCount++; }
    else if (isRecurring(e.id)) recurring += e.amount;
    else others += e.amount;
  }
  const forecast = projectRecurring(doc, month, payload);
  recurring += forecast.outflows;
  const inflows = payload.incomes.reduce((s, i) => s + i.amount, 0) + forecast.inflows;
  return { month, installments, installmentCount, recurring, others, total: installments + recurring + others, inflows };
}

// Buys, investments, sales and redemptions in the month. They are not budget entries (the Trades page records them) but show
// where the leftover went. Reversals and reversed trades are left out; the opening balance is not part of the month.
export const INVESTMENT_TYPES: Trade["tipo"][] = ["compra", "aplicacao", "venda", "resgate"];
export type InvestmentList = { items: Trade[]; contributions: number; redemptions: number; net: number };
export function monthInvestments(ops: Trade[], month: string): InvestmentList {
  const items = effectiveTrades(ops)
    .filter(o => o.data.startsWith(month) && !o.inicial && INVESTMENT_TYPES.includes(o.tipo))
    .sort((a, b) => b.data.localeCompare(a.data) || (b.registrado ?? "").localeCompare(a.registrado ?? "") || a.ativo.localeCompare(b.ativo));
  const total = (kinds: Trade["tipo"][]) => items.filter(o => kinds.includes(o.tipo)).reduce((s, o) => s + tradeAmount(o), 0);
  const contributions = total(["compra", "aplicacao"]), redemptions = total(["venda", "resgate"]);
  return { items, contributions, redemptions, net: contributions - redemptions };
}

export type Notice = { area: AreaId; level: "estourou" | "quase" | "ritmo"; text: string };
export const WARNING_LIMIT = 0.8;
const money = (v: number) => "R$ " + v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Areas over target, at 80% of it, or on pace to go over this month. Current month only.
// Fixed costs have no pace warning (rent and bills land early in the month and would skew the projection).
export function spendingAlerts(areas: AreaValue[], ref: Reference, today: string, month: string): Notice[] {
  if (month !== today.slice(0, 7) || !(ref.income > 0)) return [];
  const [y, m] = month.split("-").map(Number);
  const days = new Date(y, m, 0).getDate(), day = Number(today.slice(8)), remaining = days - day;
  const out: Notice[] = [];
  for (const v of areas) {
    if (v.area.automatic || !(v.goal > 0)) continue;
    const usage = v.spent / v.goal;
    const missingAmount = remaining === 0 ? "hoje é o último dia" : `${remaining === 1 ? "falta 1 dia" : `faltam ${remaining} dias`}`;
    if (usage > 1) out.push({ area: v.area.id, level: "estourou", text: `${v.area.name} passou da meta: ${money(v.spent)} de ${money(v.goal)} (${money(v.spent - v.goal)} acima), ${missingAmount}.` });
    else if (usage >= WARNING_LIMIT) out.push({ area: v.area.id, level: "quase", text: `${v.area.name} já usou ${Math.round(usage * 100)}% da meta (${money(v.spent)} de ${money(v.goal)}); sobram ${money(v.goal - v.spent)} e ${missingAmount}.` });
    else if (v.area.id !== "fixedCosts" && day >= 5 && v.spent > 0) {
      const projection = v.spent / day * days;
      if (projection > v.goal) out.push({ area: v.area.id, level: "ritmo", text: `No ritmo atual, ${v.area.name} passa da meta: projeção de ${money(projection)} no mês contra ${money(v.goal)}.` });
    }
  }
  const weight = { estourou: 0, quase: 1, ritmo: 2 };
  return out.sort((a, b) => weight[a.level] - weight[b.level]);
}

const etagOf = (r: Response) => (r.headers.get("ETag") || "").replace(/"/g, "") || null;
const conditionalHeaders = (etag: string | null): Record<string, string> =>
  etag ? { "If-Match": `"${etag}"` } : { "If-None-Match": "*" };

export const sideEffects = {
  onConflict: (who: string) => {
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
  async getTargets() { const { v, etag } = await getWithEtag<Targets>("/api/budget/settings"); targetsEtag = etag; return v; },
  async getRules() { const { v, etag } = await getWithEtag<{ rules: Rule[] }>("/api/budget/rules"); rulesEtag = etag; return v; },
  async getMonth(m: string) { const { v, etag } = await getWithEtag<Month>(`/api/budget/months/${m}`); monthEtags[m] = etag; return v; },
  // Reads a month without keeping its ETag (upcoming months): only the main page edits a month
  async readMonth(m: string): Promise<Month> { return (await getWithEtag<Month>(`/api/budget/months/${m}`)).v; },
  async getRecurring(): Promise<RecurringDoc> {
    const { v, etag } = await getWithEtag<Partial<RecurringDoc>>("/api/budget/recurring");
    recurringEtag = etag;
    return { rules: v.rules ?? [], generated: v.generated ?? {} };
  },
  // Saves the rules and what was generated; null on success, or the error message
  async saveRecurring(doc: RecurringDoc): Promise<string | null> {
    let error: string | null = null;
    await put("/api/budget/recurring", doc, recurringEtag, e => { recurringEtag = e; }, "Os lançamentos recorrentes foram alterados", msg => { error = msg; });
    return error;
  },
  async getSummary(m: string): Promise<MonthSummary[]> {
    const r = await apiFetch(`/api/budget/summary?to=${m}&months=12`);
    return r.ok ? r.json() : [];
  },
  // Targets and rules save at once (no batching); true when the server accepted
  async saveTargets(m: Targets): Promise<boolean> {
    return put("/api/budget/settings", m, targetsEtag, e => { targetsEtag = e; }, "As metas foram alteradas");
  },
  async saveRules(rules: Rule[]): Promise<string | null> {
    let error: string | null = null;
    await put("/api/budget/rules", { rules }, rulesEtag, e => { rulesEtag = e; }, "As regras foram alteradas", msg => { error = msg; });
    return error;
  },
};

async function put(url: string, body: unknown, etag: string | null, newEtag: (e: string | null) => void, who: string,
  handleError?: (msg: string) => void): Promise<boolean> {
  saveStore.set({ status: "pending" });
  try {
    const r = await apiFetch(url, { method: "PUT", headers: { "Content-Type": "application/json", ...conditionalHeaders(etag) }, body: JSON.stringify(body) });
    if (r.status === 412) {
      saveStore.set({ status: "error", msg: "conflito" });
      sideEffects.onConflict(who);
      return false;
    }
    if (!r.ok) throw new Error(await errorText(r));
    newEtag(etagOf(r));
    saveStore.set({ status: "ok" });
    return true;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    saveStore.set({ status: "error", msg });
    handleError?.(msg);
    return false;
  }
}

// Month entries: changes within 400 ms become one PUT; PUTs go out one at a time
let timer: ReturnType<typeof setTimeout> | undefined;
let pending: { month: string; body: string } | null = null;
let queue: Promise<unknown> = Promise.resolve();
export const monthWriter = {
  schedule(month: string, d: Month): void {
    clearTimeout(timer);
    saveStore.set({ status: "pending" });
    pending = { month, body: JSON.stringify(d) };
    timer = setTimeout(() => void monthWriter.flush(), 400);
  },
  // Saves anything pending right away (before switching months or importing)
  flush(): Promise<unknown> {
    clearTimeout(timer);
    if (!pending) return queue;
    const { month, body } = pending;
    pending = null;
    queue = queue.then(() => put(`/api/budget/months/${month}`, JSON.parse(body), monthEtags[month] ?? null, e => { monthEtags[month] = e; }, "Este mês foi alterado"));
    return queue;
  },
};
registerFlush(() => void monthWriter.flush());
