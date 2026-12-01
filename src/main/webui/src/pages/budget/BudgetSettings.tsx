import { useState } from "react";
import { brl, money } from "../../lib/formato";
import { AREAS, MANUAL_AREAS, normText, targetsTotal, monthTitle, type AreaId, type Targets, type Rule } from "../../lib/orcamento";
import { useFocusRequest } from "./BudgetPage";
import { Input, Select } from "../../components/Fields";
import { IconButton } from "../../components/ui/IconButton";
import { Table } from "../../components/ui/Table";
import { Accordion } from "../../components/ui/Accordion";
import { newId } from "../../lib/newId";

export type RuleDraft = { id: string | null; match: string; description: string; area: string; apply: boolean };

export function AreaGoals({ metas: targets, aberto: isOpen, setAberto: setIsOpen, foco: focus, onSalvar: onSave }: {
  metas: Targets; aberto: boolean; setAberto: (v: boolean) => void; foco: number; onSalvar: (p: Partial<Targets>) => Promise<boolean>;
}) {
  // Rascunho do que está nos campos (texto), até salvar
  const [draft, setDraft] = useState<Record<string, string> | null>(null);
  const [income, setIncome] = useState<string | null>(null);
  const ref = useFocusRequest<HTMLFormElement>(focus, f => f.querySelector("[name=referenceIncome]"));
  const amount = (id: AreaId) => draft?.[id] ?? String(targets.targets[id] ?? 0);
  const readOnes = Object.fromEntries(AREAS.map(a => [a.id, Number(amount(a.id)) || 0])) as Record<AreaId, number>;
  const total = targetsTotal(readOnes), ok = Math.abs(total - 100) < 0.01;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const v = Math.round(Number(income ?? targets.referenceIncome ?? "") * 100) / 100;
    setIncome(null);
    if (await onSave({ targets: readOnes, referenceIncome: v > 0 ? v : undefined })) setDraft(null);
  };
  return (
    <div className="panel"><Accordion open={isOpen} onOpenChange={setIsOpen} summary={<summary><span className="acc-t">Metas por área</span>
        <span className="acc-s">{AREAS.map(a => `${brl(targets.targets[a.id] || 0, 0)}%`).join(" · ")}{targets.referenceIncome ? ` · renda ${money(targets.referenceIncome)}` : ""}</span></summary>}>
      <div className="hint">Quanto da renda líquida (tudo que entrou no mês) vai para cada área. A soma precisa dar 100%. A renda de referência vale nos meses sem entradas lançadas; deixe em branco para usar a do último mês com entradas.</div>
      <form className="w-add rf-form" ref={ref} onSubmit={e => void save(e)}>
        {AREAS.map(a => (
          <label key={a.id}>{a.name} (%)<Input name={a.id} type="number" min="0" max="100" step="0.5" required value={amount(a.id)}
            onChange={e => setDraft({ ...Object.fromEntries(AREAS.map(x => [x.id, amount(x.id)])), [a.id]: e.target.value })} /></label>
        ))}
        <label>Renda de referência (R$)<Input name="referenceIncome" type="number" min="1" step="0.01" placeholder="Opcional"
          value={income ?? targets.referenceIncome ?? ""} onChange={e => setIncome(e.target.value)} /></label>
        <div className="b-targets-foot">
          <span className={ok ? "muted" : "err"}>{ok ? "Soma: 100%" : `Soma: ${brl(total, 1)}% (precisa dar 100%)`}</span>
          <button className="primary" type="submit" disabled={!ok}>Salvar metas</button>
        </div>
      </form>
    </Accordion></div>
  );
}

const EMPTY_ONE: RuleDraft = { id: null, match: "", description: "", area: "", apply: true };

export function Rules({ regras: rules, mes: month, aberto: isOpen, setAberto: setIsOpen, rascunho: draft, setRascunho: setDraft, erro: error, setErro: setError, foco: focus, onSalvar: onSave, onUsar: onUse }: {
  regras: Rule[]; mes: string; aberto: boolean; setAberto: (v: boolean) => void;
  rascunho: RuleDraft | null; setRascunho: (r: RuleDraft | null) => void; erro: string | null; setErro: (e: string | null) => void;
  foco: number; onSalvar: (r: Rule[]) => Promise<boolean>; onUsar: (r: Rule, inMonth: boolean) => void;
}) {
  const ref = useFocusRequest<HTMLFormElement>(focus, f => f.querySelector("[name=description]"));
  const list = [...rules].sort((a, b) => a.description.localeCompare(b.description, "pt-BR") || a.match.localeCompare(b.match, "pt-BR"));
  const d = draft ?? EMPTY_ONE;
  const changes = (p: Partial<RuleDraft>) => setDraft({ ...d, ...p });
  const areaName = (id: string) => AREAS.find(a => a.id === id)?.name;
  const edit = (r: Rule) => { setDraft({ id: r.id, match: r.match, description: r.description, area: r.area || "", apply: true }); setIsOpen(true); setError(null); };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const match = d.match.trim(), description = d.description.trim();
    if (normText(match).length < 3 || !description) return;
    const id = d.id || newId();
    const rule: Rule = { id, match, description, ...(d.area ? { area: d.area as AreaId } : {}) };
    const newOne = rules.some(r => r.id === id) ? rules.map(r => r.id === id ? rule : r) : [...rules, rule];
    if (await onSave(newOne)) onUse(rule, d.apply);
  };
  const remove = (r: Rule) => {
    if (!confirm(`Remover a regra "${r.match}" → "${r.description}"? Os lançamentos já renomeados continuam como estão.`)) return;
    void onSave(rules.filter(x => x.id !== r.id));
  };

  return (
    <div className="panel"><Accordion open={isOpen} onOpenChange={setIsOpen} summary={<summary><span className="acc-t">Regras de descrição</span><span className="acc-s">{list.length ? `${list.length} ${list.length === 1 ? "regra" : "regras"}` : "de → para"}</span></summary>}>
      <div className="hint">Quando a descrição contém o trecho (sem diferenciar maiúsculas e acentos), ela é trocada pelo novo nome e, se você escolher, vai para uma área fixa. Vale para as importações e, ao salvar, para os lançamentos do mês aberto. Use ⇄ em qualquer lançamento para criar uma regra.</div>
      {list.length > 0 && <Table className="b-table b-rules-table">
        <thead><tr><th className="b-left">Quando contém</th><th className="b-left">Vira</th><th className="b-left">Área</th><th></th></tr></thead>
        <tbody>{list.map(r => (
          <tr key={r.id} className={draft?.id === r.id ? "editing" : undefined}>
            <td className="b-left b-desc">{r.match}</td><td className="b-left b-desc">{r.description}</td>
            <td className="b-left">{r.area ? areaName(r.area) : <span className="muted">sugerida</span>}</td>
            <td style={{ whiteSpace: "nowrap" }}>
              <IconButton title="Editar" aria-label={`Editar regra ${r.match}`} onClick={() => edit(r)}>✎</IconButton>
              <IconButton title="Remover" aria-label={`Remover regra ${r.match}`} onClick={() => remove(r)}>×</IconButton>
            </td>
          </tr>
        ))}</tbody></Table>}
      <form className="w-add rf-form b-rule-form" ref={ref} onSubmit={e => void save(e)}>
        <label>Quando a descrição contém<Input name="match" maxLength={80} required minLength={3} placeholder="Ex.: Auto Posto Major" value={d.match} onChange={e => changes({ match: e.target.value })} /></label>
        <label>Trocar por<Input name="description" maxLength={120} required placeholder="Ex.: Combustível" value={d.description} onChange={e => changes({ description: e.target.value })} /></label>
        <label>Área<Select name="area" value={d.area} onChange={e => changes({ area: e.target.value })}><option value="">Manter a sugerida</option>
          {MANUAL_AREAS.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></label>
        <div className="b-rule-foot">
          <label><Input type="checkbox" name="apply" checked={d.apply} onChange={e => changes({ apply: e.target.checked })} />Aplicar também aos lançamentos já salvos de {monthTitle(month)}</label>
          <span className="pair">
            {(draft?.id || draft?.match) && <button type="button" onClick={() => { setDraft(null); setError(null); }}>Cancelar</button>}
            <button className="primary" type="submit">{draft?.id ? "Salvar regra" : "Criar regra"}</button>
          </span>
        </div>
      </form>
      {error && <div className="err" style={{ marginTop: 8 }}>{error}</div>}
    </Accordion></div>
  );
}
