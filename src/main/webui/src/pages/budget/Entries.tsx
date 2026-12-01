import { useState } from "react";
import { money } from "../../lib/formato";
import { isoBR } from "../../lib/dados";
import {
  MANUAL_AREAS, DEFAULT_FILTER, PAYMENT_METHODS, keyOf, isRecurring, filterEntries, isFilterActive, monthOf, type AreaId, type Filter, type ListItem, type Entry, type Month, type Kind
} from "../../lib/orcamento";
import { useFocusRequest, type Editing } from "./BudgetPage";
import type { RuleDraft } from "./BudgetSettings";
import { Input, Select } from "../../components/Fields";
import { IconButton } from "../../components/ui/IconButton";
import { Table } from "../../components/ui/Table";
import { Segmented } from "../../components/ui/Segmented";
import { newId } from "../../lib/newId";
import { todayIso } from "../../lib/todayIso";

const PAGE = 25;
const FORM_TYPES: [Kind, string][] = [["income", "Entrada"], ["expense", "Saída"]];
const TYPES: [Filter["kind"], string][] = [["all", "Todos"], ["income", "Entradas"], ["expense", "Saídas"]];
const SORT_ORDERS: [string, string][] = [["date-desc", "Data: mais recente"], ["date-asc", "Data: mais antiga"], ["amount-desc", "Maior valor"], ["amount-asc", "Menor valor"]];

export const PaymentMethodBadge = ({ m }: { m?: string }) => m && PAYMENT_METHODS[m] ? <span className={"b-method " + m}>{PAYMENT_METHODS[m]}</span> : null;

export function AreaSelect({ valor: amount, onMudar: onChangeItem }: { valor?: string; onMudar: (a: AreaId) => void }) {
  return (
    <Select aria-label="Área" value={amount} onChange={e => onChangeItem(e.target.value as AreaId)}>
      {MANUAL_AREAS.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
    </Select>
  );
}

type Props = {
  dados: Month; mes: string; filtro: Filter; setFiltro: (f: Filter | ((f: Filter) => Filter)) => void;
  mostrarTodos: boolean; setMostrarTodos: (v: boolean) => void;
  editando: Editing; setEditando: (e: Editing) => void; tipoForm: Kind; setTipoForm: (t: Kind) => void;
  focoForm: number; pedirFocoForm: () => void;
  onMudar: (d: Month) => void; onRegra: (d: Omit<RuleDraft, "id" | "apply">) => void;
  onRecorrente: (x: ListItem) => void;
};

export function Entries(p: Props) {
  const { filtro: f, setFiltro: setFilter } = p;
  const changes = (partial: Partial<Filter>) => { setFilter({ ...f, ...partial }); p.setMostrarTodos(false); };
  const options = (list: [string, string][]) => list.map(([v, l]) => <option key={v} value={v}>{l}</option>);
  const methods = Object.entries(PAYMENT_METHODS) as [string, string][];
  const [lastOutflow, setLastOutflow] = useState<{ date: string; area: AreaId } | null>(null);

  return <>
    <div className="b-filters">
      <Segmented label="Tipo de lançamento" options={TYPES} value={f.kind} onChange={k => changes({ kind: k, ...(k === "income" ? { area: "" } : {}) })} />
      <label>Área<Select name="area" disabled={f.kind === "income"} value={f.area} onChange={e => changes({ area: e.target.value })}>
        <option value="">Todas</option>{options(MANUAL_AREAS.map(a => [a.id, a.name]))}</Select></label>
      <label>Meio<Select name="method" value={f.method} onChange={e => changes({ method: e.target.value })}><option value="">Todos</option>{options(methods)}</Select></label>
      <label>De<Input type="date" name="from" value={f.from} onChange={e => changes({ from: e.target.value })} /></label>
      <label>Até<Input type="date" name="to" value={f.to} onChange={e => changes({ to: e.target.value })} /></label>
      <label className="b-q">Buscar<Input type="search" name="q" placeholder="Descrição" value={f.q} onChange={e => changes({ q: e.target.value })} /></label>
      <label>Ordenar<Select name="sort" value={f.sort} onChange={e => changes({ sort: e.target.value })}>{options(SORT_ORDERS)}</Select></label>
      <button type="button" className="link" hidden={!isFilterActive(f)} onClick={() => { setFilter({ ...DEFAULT_FILTER, sort: f.sort }); p.setMostrarTodos(false); }}>Limpar filtros</button>
    </div>
    <div><EntriesTable {...p} /></div>
    <div className="b-new">
      <h3>{p.editando ? "Editar lançamento" : "Novo lançamento"}</h3>
      <Segmented label="Tipo do novo lançamento" options={FORM_TYPES} value={p.tipoForm}
        onChange={k => { if (p.tipoForm !== k) { p.setTipoForm(k); p.setEditando(null); } }} />
    </div>
    <EntryForm key={p.tipoForm + (p.editando?.id ?? "") + p.mes} {...p} ultimaSaida={lastOutflow} setUltimaSaida={setLastOutflow} />
  </>;
}

function SortButton({ label, direction, onClick }: { label: string; direction: string | null; onClick: () => void }) {
  return <button type="button" className={direction === null ? "sort" : "sort on"} onClick={onClick}>{label}{direction}</button>;
}

function EntriesTable({ dados: payload, filtro: f, setFiltro: setFilter, mostrarTodos: showAll, setMostrarTodos: setShowAll, editando: editing, setEditando: setEditing, setTipoForm: setFormType, pedirFocoForm: requestFormFocus, onMudar: onChangeItem, onRegra: onRule, onRecorrente: onRecurring }: Props) {
  const all = payload.incomes.length + payload.expenses.length;
  if (!all) return <div className="hint" style={{ marginTop: 8 }}>Nenhum lançamento neste mês.</div>;
  const list = filterEntries(payload, f);
  if (!list.length) return <div className="hint" style={{ marginTop: 8 }}>Nenhum lançamento com esses filtros.</div>;
  const shown = showAll ? list : list.slice(0, PAGE);
  const total = (k: Kind) => list.filter(x => x.kind === k).reduce((s, x) => s + x.amount, 0);
  const [sortKey, sortDir] = f.sort.split("-"), arrow = sortDir === "asc" ? " ↑" : " ↓";
  const sortBy = (k: string) => setFilter(x => ({ ...x, sort: sortKey === k ? `${k}-${sortDir === "asc" ? "desc" : "asc"}` : `${k}-desc` }));
  const totalsOf = [list.some(x => x.kind === "income") && <span key="i">Entradas <strong>{money(total("income"))}</strong></span>,
    list.some(x => x.kind === "expense") && <span key="e">Saídas <strong>{money(total("expense"))}</strong></span>].filter(Boolean);
  const find = (k: Kind, id: string) => payload[keyOf(k)].find(x => x.id === id);
  const remove = (k: Kind, id: string) => {
    const e = find(k, id), key = keyOf(k);
    if (e && !confirm(`Remover "${e.description}" (${money(e.amount)})?`)) return;
    if (editing?.id === id) setEditing(null);
    onChangeItem({ ...payload, [key]: payload[key].filter(x => x.id !== id) });
  };

  return <>
    <div className="b-list-bar">
      <span>{list.length === all ? `${all} ${all === 1 ? "lançamento" : "lançamentos"}` : `${list.length} de ${all} lançamentos`}</span>
      <span>{totalsOf.flatMap((x, i) => i ? [" · ", x] : [x])}</span>
    </div>
    <Table className="b-table">
      <thead><tr><th><SortButton label="Data" direction={sortKey === "date" ? arrow : null} onClick={() => sortBy("date")} /></th><th>Descrição</th><th className="b-left">Área</th><th><SortButton label="Valor" direction={sortKey === "amount" ? arrow : null} onClick={() => sortBy("amount")} /></th><th></th></tr></thead>
      <tbody>{shown.map(x => (
        <tr key={x.kind + x.id} className={editing?.kind === x.kind && editing.id === x.id ? "editing" : undefined}>
          <td>{isoBR(x.date)}</td>
          <td className="b-desc">{x.description}{x.installment && <> <span className="muted">{x.installment}</span></>}{isRecurring(x.id) && <> <span className="muted" title="Criado por um lançamento recorrente">recorrente</span></>}<PaymentMethodBadge m={x.method} /></td>
          <td className="b-left">{x.kind === "expense"
            ? <AreaSelect valor={x.area} onMudar={a => onChangeItem({ ...payload, expenses: payload.expenses.map(e => e.id === x.id ? { ...e, area: a } : e) })} />
            : <span className="b-kind">Entrada</span>}</td>
          <td className={x.kind === "income" ? "b-in" : undefined}>{x.kind === "income" ? "+ " : ""}{money(x.amount)}</td>
          <td style={{ whiteSpace: "nowrap" }}>
            {!isRecurring(x.id) && !x.installment && <IconButton title="Repetir todo mês (lançamento recorrente)" aria-label={`Repetir ${x.description} todo mês`} onClick={() => onRecurring(x)}>↻</IconButton>}
            <IconButton title="Criar regra para esta descrição" onClick={() => onRule({ match: x.description, description: "", area: x.kind === "expense" ? x.area ?? "" : "" })}>⇄</IconButton>
            <IconButton title="Editar" aria-label={`Editar ${x.description}`} onClick={() => { setEditing({ kind: x.kind, id: x.id }); setFormType(x.kind); requestFormFocus(); }}>✎</IconButton>
            <IconButton title="Remover" aria-label={`Remover ${x.description}`} onClick={() => remove(x.kind, x.id)}>×</IconButton>
          </td>
        </tr>
      ))}</tbody>
    </Table>
    {list.length > shown.length && <button type="button" className="b-more" onClick={() => setShowAll(true)}>Mostrar todos ({list.length})</button>}
  </>;
}

function EntryForm({ dados: payload, mes: month, tipoForm: kind, editando: editing, setEditando: setEditing, focoForm: formFocus, onMudar: onChangeItem, ultimaSaida: lastOutflow, setUltimaSaida: setLastOutflow }: Props & {
  ultimaSaida: { date: string; area: AreaId } | null; setUltimaSaida: (v: { date: string; area: AreaId }) => void;
}) {
  const isExpense = kind === "expense";
  const current = editing?.kind === kind ? payload[keyOf(kind)].find(x => x.id === editing.id) ?? null : null;
  const fallback = month === monthOf(new Date()) ? todayIso() : `${month}-01`;
  const initial = () => ({
    date: current?.date || (isExpense && lastOutflow?.date) || fallback,
    description: current?.description || "",
    area: (current?.area || lastOutflow?.area || "fixedCosts") as AreaId,
    method: current?.method || "",
    amount: current ? String(current.amount) : "",
  });
  const [v, setV] = useState(initial);
  const changes = (p: Partial<ReturnType<typeof initial>>) => setV(x => ({ ...x, ...p }));
  const ref = useFocusRequest<HTMLFormElement>(formFocus);

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const entry: Partial<Entry> = { date: v.date, description: v.description.trim(), amount: Math.round(Number(v.amount) * 100) / 100, method: v.method || undefined };
    if (isExpense) { entry.area = v.area; setLastOutflow({ date: v.date, area: v.area }); }
    if (!entry.description || !(entry.amount! > 0)) return;
    const key = keyOf(kind);
    const exists = current && payload[key].some(x => x.id === current.id);
    onChangeItem({ ...payload, [key]: exists ? payload[key].map(x => x.id === current.id ? { ...x, ...entry } : x) : [...payload[key], { id: newId(), ...entry } as Entry] });
    setEditing(null);
    // continua no formulário para o próximo lançamento, com a mesma data e área
    setV({ ...initial(), date: isExpense ? v.date : fallback, area: v.area, description: "", amount: "", method: "" });
    ref.current?.querySelector<HTMLInputElement>("[name=description]")?.focus();
  };

  return (
    <form className="w-add rf-form b-form" ref={ref} onSubmit={save}>
      <label>Data{isExpense ? " da compra" : ""}<Input name="date" type="date" required value={v.date} onChange={e => changes({ date: e.target.value })} /></label>
      <label>Descrição<Input name="description" maxLength={120} required placeholder={isExpense ? "Ex.: Supermercado" : "Ex.: Salário"} value={v.description} onChange={e => changes({ description: e.target.value })} /></label>
      {isExpense && <label>Área<Select name="area" value={v.area} onChange={e => changes({ area: e.target.value as AreaId })}>
        {MANUAL_AREAS.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></label>}
      <label>Meio<Select name="method" value={v.method} onChange={e => changes({ method: e.target.value })}><option value="">—</option>
        {Object.entries(PAYMENT_METHODS).map(([id, n]) => <option key={id} value={id}>{n}</option>)}</Select></label>
      <label>Valor (R$)<Input name="amount" type="number" step="0.01" min="0.01" required value={v.amount} onChange={e => changes({ amount: e.target.value })} /></label>
      <div className="pair">{current
        ? <><button className="primary" type="submit">Salvar alteração</button><button type="button" onClick={() => setEditing(null)}>Cancelar</button></>
        : <button className="primary" type="submit">Adicionar</button>}</div>
    </form>
  );
}
