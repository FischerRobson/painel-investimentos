// Lançamentos recorrentes (aluguel, assinaturas, salário...): a regra cria o lançamento em cada mês aberto, sem duplicar, e um
// lançamento apagado não volta. Mudar uma regra vale para os meses que ainda não foram criados.
import { useState } from "react";
import { money } from "../../lib/formato";
import { PAYMENT_METHODS, AREAS, MANUAL_AREAS, monthOf, type AreaId, type RecurringRule, type Kind } from "../../lib/orcamento";
import { useFocusRequest } from "./BudgetPage";
import { Input, Select } from "../../components/Fields";
import { IconButton } from "../../components/ui/IconButton";
import { Table } from "../../components/ui/Table";
import { Accordion } from "../../components/ui/Accordion";
import { newId } from "../../lib/newId";

export type RecurringDraft = { id: string | null; kind: Kind; description: string; amount: string; area: AreaId; method: string; day: string; start: string; end: string };

export const emptyDraft = (): RecurringDraft =>
  ({ id: null, kind: "expense", description: "", amount: "", area: "fixedCosts", method: "", day: "5", start: monthOf(new Date()), end: "" });

export const draftOf = (r: RecurringRule): RecurringDraft => ({
  id: r.id, kind: r.kind, description: r.description, amount: String(r.amount), area: r.area ?? "fixedCosts", method: r.method ?? "",
  day: String(r.day), start: r.start, end: r.end ?? "",
});

const areaName = (id?: string) => AREAS.find(a => a.id === id)?.name;
const validity = (r: RecurringRule) => `desde ${r.start.split("-").reverse().join("/")}${r.end ? ` até ${r.end.split("-").reverse().join("/")}` : ""}`;

export function RecurringEntries({ regras: rules, aberto: isOpen, setAberto: setIsOpen, rascunho: draft, setRascunho: setDraft, erro: error, foco: focus, onSalvar: onSave }: {
  regras: RecurringRule[]; aberto: boolean; setAberto: (v: boolean) => void;
  rascunho: RecurringDraft | null; setRascunho: (r: RecurringDraft | null) => void;
  erro: string | null; foco: number; onSalvar: (list: RecurringRule[]) => Promise<boolean>;
}) {
  const ref = useFocusRequest<HTMLFormElement>(focus, f => f.querySelector("[name=description]"));
  const [valid, setValid] = useState<string | null>(null);
  const d = draft ?? emptyDraft();
  const changes = (p: Partial<RecurringDraft>) => setDraft({ ...d, ...p });
  const list = [...rules].sort((a, b) => a.kind.localeCompare(b.kind) || a.description.localeCompare(b.description, "pt-BR"));
  const summary = rules.length ? `${rules.length} ${rules.length === 1 ? "regra" : "regras"}` : "aluguel, assinaturas, salário";

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Math.round(Number(d.amount) * 100) / 100, day = Math.round(Number(d.day));
    if (!d.description.trim() || !(amount > 0) || !(day >= 1 && day <= 31)) return;
    if (d.end && d.end < d.start) { setValid("O fim precisa ser depois do começo."); return; }
    setValid(null);
    const rule: RecurringRule = {
      id: d.id ?? newId().replace(/[^A-Za-z0-9]/g, ""), kind: d.kind, description: d.description.trim(), amount, day, start: d.start,
      ...(d.kind === "expense" ? { area: d.area } : {}), ...(d.method ? { method: d.method } : {}), ...(d.end ? { end: d.end } : {}),
    };
    const newOne = rules.some(r => r.id === rule.id) ? rules.map(r => r.id === rule.id ? rule : r) : [...rules, rule];
    if (await onSave(newOne)) setDraft(null);
  };
  const remove = (r: RecurringRule) => {
    if (!confirm(`Remover "${r.description}" dos recorrentes? Os lançamentos que ela já criou continuam como estão.`)) return;
    void onSave(rules.filter(x => x.id !== r.id));
  };

  return (
    <div className="panel"><Accordion open={isOpen} onOpenChange={setIsOpen} summary={<summary><span className="acc-t">Lançamentos recorrentes</span><span className="acc-s">{summary}</span></summary>}>
      <div className="hint">Aluguel, assinaturas, salário: a regra cria o lançamento em cada mês assim que você abre a página, no dia escolhido (mês curto usa o último dia).
        Se você apagar um lançamento criado por ela, ele não volta. Mudar o valor de uma regra vale para os próximos meses; ajuste o do mês aberto direto na tabela.</div>
      {list.length > 0 && <Table className="b-table">
        <thead><tr><th className="b-left">Descrição</th><th className="b-left">Tipo</th><th>Valor</th><th>Dia</th><th className="b-left">Vigência</th><th></th></tr></thead>
        <tbody>{list.map(r => (
          <tr key={r.id} className={draft?.id === r.id ? "editing" : undefined}>
            <td className="b-left b-desc">{r.description}</td>
            <td className="b-left">{r.kind === "income" ? <span className="b-kind">Entrada</span> : areaName(r.area)}</td>
            <td className={r.kind === "income" ? "b-in" : undefined}>{r.kind === "income" ? "+ " : ""}{money(r.amount)}</td>
            <td>{r.day}</td>
            <td className="b-left muted">{validity(r)}</td>
            <td style={{ whiteSpace: "nowrap" }}>
              <IconButton title="Editar" aria-label={`Editar recorrente ${r.description}`} onClick={() => { setDraft(draftOf(r)); setIsOpen(true); }}>✎</IconButton>
              <IconButton title="Remover" aria-label={`Remover recorrente ${r.description}`} onClick={() => remove(r)}>×</IconButton>
            </td>
          </tr>
        ))}</tbody></Table>}
      <form className="w-add rf-form b-rule-form" ref={ref} onSubmit={e => void save(e)}>
        <label>Tipo<Select name="kind" value={d.kind} onChange={e => changes({ kind: e.target.value as Kind })}>
          <option value="expense">Saída</option><option value="income">Entrada</option></Select></label>
        <label>Descrição<Input name="description" maxLength={120} required placeholder={d.kind === "income" ? "Ex.: Salário" : "Ex.: Aluguel"} value={d.description} onChange={e => changes({ description: e.target.value })} /></label>
        {d.kind === "expense" && <label>Área<Select name="area" value={d.area} onChange={e => changes({ area: e.target.value as AreaId })}>
          {MANUAL_AREAS.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></label>}
        <label>Meio<Select name="method" value={d.method} onChange={e => changes({ method: e.target.value })}><option value="">—</option>
          {Object.entries(PAYMENT_METHODS).map(([id, n]) => <option key={id} value={id}>{n}</option>)}</Select></label>
        <label>Valor (R$)<Input name="amount" type="number" step="0.01" min="0.01" required value={d.amount} onChange={e => changes({ amount: e.target.value })} /></label>
        <label>Dia do mês<Input name="day" type="number" min="1" max="31" required value={d.day} onChange={e => changes({ day: e.target.value })} /></label>
        <label>A partir de<Input name="start" type="month" required value={d.start} onChange={e => changes({ start: e.target.value })} /></label>
        <label>Até (opcional)<Input name="end" type="month" value={d.end} onChange={e => changes({ end: e.target.value })} /></label>
        <div className="b-rule-foot">
          <span />
          <span className="pair">
            {draft && <button type="button" onClick={() => { setDraft(null); setValid(null); }}>Cancelar</button>}
            <button className="primary" type="submit">{draft?.id ? "Salvar recorrente" : "Criar recorrente"}</button>
          </span>
        </div>
      </form>
      {(valid || error) && <div className="err" style={{ marginTop: 8 }}>{valid ?? error}</div>}
    </Accordion></div>
  );
}
