import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ChartConfiguration } from "chart.js";
import { usePageTitle } from "../../lib/usePageTitle";
import { brl, big, money, signCls, signedMoney } from "../../lib/formato";
import { isoBR } from "../../lib/dados";
import { css, gridOpts, tickOpts, tooltipOpts } from "../../lib/graficos";
import { useMealVoucher, voucherStore, type VoucherDoc } from "../../lib/vr";
import { shortMonth, addMonthsTo, monthTitle } from "../../lib/orcamento";
import {
  adjustmentForBalance, pendingCredit, effect, statement, monthlySummary, monthPace, balance,
  type VoucherAccountData, type VoucherMovement, type VoucherMonthSummary, type MovementType,
} from "../../motor";
import { BudgetTabs } from "./BudgetTabs";
import { PanelSkeleton } from "../../components/Skeletons";
import { Input, Field, Legend } from "../../components/Fields";
import { ChartBox } from "../../components/ui/ChartBox";
import { ErrorPanel } from "../../components/ui/ErrorPanel";
import { IconButton } from "../../components/ui/IconButton";
import { Table } from "../../components/ui/Table";
import { Tile, Tiles } from "../../components/ui/Tiles";
import { Accordion } from "../../components/ui/Accordion";
import { Segmented } from "../../components/ui/Segmented";
import { MonthNavigator } from "../../components/ui/MonthNavigator";
import { SignedMoney } from "../../components/ui/SignedMoney";
import { newId } from "../../lib/newId";
import { todayIso } from "../../lib/todayIso";

const TYPES: [MovementType, string][] = [["gasto", "Gasto"], ["credito", "Crédito"], ["estorno", "Estorno"], ["ajuste", "Ajuste"]];
const CATEGORIES = ["Restaurante", "Mercado", "Padaria", "Delivery", "Lanche", "Outro"];

export function MealVoucher() {
  usePageTitle("VR");
  const { doc, erro: error } = useMealVoucher();
  // passa pelo TanStack Query só para o "Atualizado às" do cabeçalho
  useQuery({ queryKey: ["vr"], queryFn: () => voucherStore.carregar().then(() => true), staleTime: Infinity });
  const [accountId, setAccountId] = useState<string | null>(null);

  if (error) return <><BudgetTabs /><ErrorPanel>Não consegui carregar o VR ({error}). Recarregue a página em instantes.</ErrorPanel></>;
  if (!doc) return <><BudgetTabs /><PanelSkeleton tiles={3} linhas={4} texto="Carregando o VR…" /></>;
  if (!doc.contas.length) return <><BudgetTabs /><NewAccountForm primeira /></>;
  const account = doc.contas.find(c => c.id === accountId) ?? doc.contas[0];
  return <>
    <BudgetTabs />
    <VoucherAccount key={account.id} conta={account} doc={doc} contas={doc.contas} onConta={setAccountId} />
  </>;
}

function VoucherAccount({ conta: account, doc, contas: accounts, onConta: onAccount }: { conta: VoucherAccountData; doc: VoucherDoc; contas: VoucherAccountData[]; onConta: (id: string) => void }) {
  const today = todayIso();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [editing, setEditing] = useState<VoucherMovement | null>(null);
  const [inApp, setInApp] = useState("");
  const ms = doc.movimentos;
  const current = balance(account, ms);
  const pace = monthPace(account, ms, today);
  const pending = pendingCredit(account, ms, today);
  const ext = statement(account, ms, month);
  const summary = monthlySummary(account, ms, today.slice(0, 7));
  const lastOnes = summary.slice(-12);
  const average = (xs: VoucherMonthSummary[]) => xs.length ? xs.reduce((s, x) => s + x.gastos - x.estornos, 0) / xs.length : 0;
  const closed = summary.filter(r => r.mes < today.slice(0, 7)).slice(-3);

  const post = (m: VoucherMovement) => voucherStore.atualizar(d => ({ ...d, movimentos: d.movimentos.some(x => x.id === m.id) ? d.movimentos.map(x => x.id === m.id ? m : x) : [...d.movimentos, m] }));
  const remove = (m: VoucherMovement) => {
    if (!confirm(`Remover "${m.descricao || TYPES.find(t => t[0] === m.tipo)![1]}" (${money(m.valor)}) de ${isoBR(m.data)}?`)) return;
    if (editing?.id === m.id) setEditing(null);
    voucherStore.atualizar(d => ({ ...d, movimentos: d.movimentos.filter(x => x.id !== m.id) }));
  };
  const check = (e: React.FormEvent) => {
    e.preventDefault();
    const v = adjustmentForBalance(current, Number(inApp));
    if (inApp === "" || !v) { setInApp(""); return; }
    post({ id: newId(), conta: account.id, data: today, tipo: "ajuste", descricao: "Ajuste para bater com o app", valor: v });
    setInApp("");
  };

  return <>
    <div className="panel">
      <div className="w-head">
        <div><h2>{account.nome}</h2><div className="hint" style={{ margin: 0 }}>Controle do cartão como conta: o que não é gasto no mês fica de saldo para os próximos.</div></div>
        {accounts.length > 1 && <Segmented label="Cartão" options={accounts.map(c => [c.id, c.nome] as const)} value={account.id} onChange={onAccount} />}
      </div>
      <Tiles>
        <Tile label="Saldo atual" value={money(current)} detail={closed.length ? `gasto médio de ${money(average(closed))} por mês` : `desde ${isoBR(account.dataInicio)}`} />
        <Tile label="Neste mês" value={signedMoney(pace.sobra)} tone={signCls(pace.sobra)} detail={<>entrou {money(pace.entrou)} · gastou {money(pace.gastou)}</>} />
        {pace.porDia != null && <Tile label={<>Por dia até {isoBR(pace.proximo)}</>} value={money(pace.porDia)} detail={<>{pace.dias} {pace.dias === 1 ? "dia" : "dias"}, sem mexer no saldo dos meses anteriores</>} />}
      </Tiles>
      {pending && account.creditoMensal && (
        <div className="vr-pendente" role="status">
          <span>O crédito de {monthTitle(pending.slice(0, 7)).toLowerCase()} ({money(account.creditoMensal)}, dia {Number(pending.slice(8))}) ainda não foi lançado.</span>
          <button className="primary" onClick={() => post({ id: newId(), conta: account.id, data: pending, tipo: "credito", descricao: "Crédito do benefício", valor: account.creditoMensal! })}>Lançar crédito</button>
        </div>
      )}
      <form className="w-add" style={{ marginTop: 12 }} onSubmit={check}>
        <Field inline rotulo="Conferir com o app: saldo lá"><Input type="number" step="0.01" aria-label="Saldo no app do cartão" placeholder={brl(current)} value={inApp} onChange={e => setInApp(e.target.value)} /></Field>
        <button type="submit" disabled={inApp === ""}>Ajustar</button>
        {inApp !== "" && adjustmentForBalance(current, Number(inApp)) !== 0 && <span className="status">vai lançar um ajuste de <SignedMoney value={adjustmentForBalance(current, Number(inApp))} /></span>}
      </form>
    </div>

    <div className="panel">
      <div className="w-head">
        <h2>Extrato</h2>
        <MonthNavigator label={monthTitle(month)} nextDisabled={month >= today.slice(0, 7)} onPrevious={() => setMonth(addMonthsTo(month, -1))} onNext={() => setMonth(addMonthsTo(month, 1))} />
      </div>
      <div className="b-list-bar"><span>Saldo no início do mês: <strong>{money(ext.inicial)}</strong></span><span>No fim: <strong>{money(ext.final)}</strong></span></div>
      {ext.linhas.length ? <Table className="b-table">
        <thead><tr><th>Data</th><th>Descrição</th><th className="b-left">Categoria</th><th>Valor</th><th>Saldo</th><th></th></tr></thead>
        <tbody>{[...ext.linhas].reverse().map(l => (
          <tr key={l.id} className={editing?.id === l.id ? "editing" : undefined}>
            <td>{isoBR(l.data)}</td>
            <td className="b-desc">{l.descricao || TYPES.find(t => t[0] === l.tipo)![1]}{l.tipo !== "gasto" && <> <span className="muted">{TYPES.find(t => t[0] === l.tipo)![1].toLowerCase()}</span></>}</td>
            <td className="b-left">{l.categoria || <span className="muted">—</span>}</td>
            <td><SignedMoney value={effect(l)} /></td>
            <td>{money(l.saldo)}</td>
            <td style={{ whiteSpace: "nowrap" }}>
              <IconButton title="Editar" aria-label={`Editar ${l.descricao ?? l.tipo}`} onClick={() => setEditing(l)}>✎</IconButton>
              <IconButton title="Remover" aria-label={`Remover ${l.descricao ?? l.tipo}`} onClick={() => remove(l)}>×</IconButton>
            </td>
          </tr>
        ))}</tbody>
      </Table> : <div className="hint" style={{ marginTop: 8 }}>Nenhum lançamento em {monthTitle(month).toLowerCase()}.</div>}
      <h3>{editing ? "Editar lançamento" : "Novo lançamento"}</h3>
      <MovementForm key={editing?.id ?? "novo"} conta={account} editando={editing} categorias={[...new Set([...CATEGORIES, ...ms.map(m => m.categoria).filter((c): c is string => !!c)])]}
        onSalvar={m => { post(m); setEditing(null); }} onCancelar={() => setEditing(null)} />
    </div>

    {lastOnes.length > 1 && <div className="panel">
      <h2>Últimos meses</h2>
      <Legend itens={[["Créditos", "var(--s3)"], ["Gastos", "var(--s2)"], ["Saldo no fim do mês", "var(--s1)"]]} />
      <ChartBox deps={[JSON.stringify(lastOnes)]} config={() => monthsChartConfig(lastOnes)} rotulo="Créditos, gastos e saldo por mês" />
      <Table>
        <thead><tr><th>Mês</th><th>Créditos</th><th>Gastos</th><th>Estornos e ajustes</th><th>Sobrou</th><th>Saldo</th></tr></thead>
        <tbody>{[...lastOnes].reverse().map(r => (
          <tr key={r.mes}><td>{monthTitle(r.mes)}</td><td>{money(r.creditos)}</td><td>{money(r.gastos)}</td><td><SignedMoney value={r.estornos + r.ajustes} /></td>
            <td><SignedMoney value={r.creditos + r.estornos + r.ajustes - r.gastos} /></td><td>{money(r.saldo)}</td></tr>
        ))}</tbody>
      </Table>
    </div>}

    <AccountSettings conta={account} />
    <NewAccountForm />
  </>;
}

function MovementForm({ conta: account, editando: editing, categorias: categories, onSalvar: onSave, onCancelar: onCancel }: {
  conta: VoucherAccountData; editando: VoucherMovement | null; categorias: string[]; onSalvar: (m: VoucherMovement) => void; onCancelar: () => void;
}) {
  const empty = { tipo: "gasto" as MovementType, data: todayIso(), descricao: "", categoria: "", valor: "" };
  const [f, setF] = useState(() => editing
    ? { tipo: editing.tipo, data: editing.data, descricao: editing.descricao ?? "", categoria: editing.categoria ?? "", valor: String(editing.valor) }
    : empty);
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Math.round(Number(f.valor) * 100) / 100;
    if (!amount || (f.tipo !== "ajuste" && amount <= 0)) return;
    onSave({
      id: editing?.id ?? newId(), conta: account.id, data: f.data, tipo: f.tipo, valor: amount,
      ...(f.descricao.trim() ? { descricao: f.descricao.trim() } : {}), ...(f.tipo === "gasto" && f.categoria.trim() ? { categoria: f.categoria.trim() } : {}),
    });
    if (!editing) setF({ ...empty, tipo: f.tipo, data: f.data, categoria: f.categoria });
  };
  return <>
    <Segmented label="Tipo do lançamento" options={TYPES} value={f.tipo} onChange={kind => setF({ ...f, tipo: kind })} />
    <form className="w-add rf-form b-form" onSubmit={save}>
      <label>Data<Input name="date" type="date" required max={todayIso()} value={f.data} onChange={e => setF({ ...f, data: e.target.value })} /></label>
      <label>Descrição<Input name="description" maxLength={120} placeholder={f.tipo === "gasto" ? "Ex.: Restaurante" : f.tipo === "ajuste" ? "Ex.: Saldo do app" : "Opcional"}
        required={f.tipo === "gasto"} value={f.descricao} onChange={e => setF({ ...f, descricao: e.target.value })} /></label>
      {f.tipo === "gasto" && <label>Categoria<Input name="categoria" list="vr-categorias" maxLength={40} placeholder="Ex.: Mercado" value={f.categoria} onChange={e => setF({ ...f, categoria: e.target.value })} />
        <datalist id="vr-categorias">{categories.map(c => <option key={c} value={c} />)}</datalist></label>}
      <label>{f.tipo === "ajuste" ? "Valor (R$, negativo tira do saldo)" : "Valor (R$)"}
        <Input name="amount" type="number" step="0.01" {...(f.tipo === "ajuste" ? {} : { min: "0.01" })} required value={f.valor} onChange={e => setF({ ...f, valor: e.target.value })} /></label>
      <div className="pair">{editing
        ? <><button className="primary" type="submit">Salvar alteração</button><button type="button" onClick={onCancel}>Cancelar</button></>
        : <button className="primary" type="submit">Lançar</button>}</div>
    </form>
  </>;
}

type AccountFields = { nome: string; creditoMensal: string; diaCredito: string; saldoInicial: string; dataInicio: string };

// Primeira conta (ou mais uma: VA, outro cartão). Saldo inicial = o que está no app hoje.
function NewAccountForm({ primeira: first = false }: { primeira?: boolean }) {
  const [isOpen, setIsOpen] = useState(first);
  const [f, setF] = useState<AccountFields>({ nome: first ? "VR" : "", creditoMensal: "", diaCredito: "1", saldoInicial: "", dataInicio: todayIso() });
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const account: VoucherAccountData = {
      id: newId(), nome: f.nome.trim() || "VR", saldoInicial: Number(f.saldoInicial) || 0, dataInicio: f.dataInicio,
      ...(Number(f.creditoMensal) > 0 ? { creditoMensal: Number(f.creditoMensal), diaCredito: Math.min(31, Math.max(1, Number(f.diaCredito) || 1)) } : {}),
    };
    voucherStore.atualizar(d => ({ ...d, contas: [...d.contas, account] }));
    setIsOpen(false);
  };
  const form = (
    <form className="w-add rf-form" onSubmit={save}>
      <label>Nome<Input name="nome" maxLength={40} required placeholder="Ex.: VR, VA, Flash" value={f.nome} onChange={e => setF({ ...f, nome: e.target.value })} /></label>
      <label>Crédito mensal (R$)<Input name="creditoMensal" type="number" step="0.01" min="0" placeholder="Ex.: 1100" value={f.creditoMensal} onChange={e => setF({ ...f, creditoMensal: e.target.value })} /></label>
      <label>Dia do crédito<Input name="diaCredito" type="number" min="1" max="31" value={f.diaCredito} onChange={e => setF({ ...f, diaCredito: e.target.value })} /></label>
      <label>Saldo hoje (R$)<Input name="saldoInicial" type="number" step="0.01" required value={f.saldoInicial} onChange={e => setF({ ...f, saldoInicial: e.target.value })} /></label>
      <label>A partir de<Input name="dataInicio" type="date" required max={todayIso()} value={f.dataInicio} onChange={e => setF({ ...f, dataInicio: e.target.value })} /></label>
      <button className="primary" type="submit">{first ? "Começar" : "Adicionar cartão"}</button>
    </form>
  );
  if (first) return (
    <div className="panel">
      <h2>VR</h2>
      <div className="hint">Controle o vale-refeição (ou o vale-alimentação) como uma conta: o crédito de cada mês entra, os gastos saem e o que sobra fica de saldo. Comece pelo saldo que o app do cartão mostra hoje.</div>
      {form}
    </div>
  );
  return (
    <div className="panel"><Accordion open={isOpen} onOpenChange={setIsOpen} summary={<summary><span className="acc-t">Adicionar outro cartão</span><span className="acc-s">VA, Flash, Caju…</span></summary>}>
      {form}
    </Accordion></div>
  );
}

function AccountSettings({ conta: account }: { conta: VoucherAccountData }) {
  const [isOpen, setIsOpen] = useState(false);
  const [f, setF] = useState<AccountFields>({
    nome: account.nome, creditoMensal: account.creditoMensal ? String(account.creditoMensal) : "", diaCredito: String(account.diaCredito ?? 1),
    saldoInicial: String(account.saldoInicial), dataInicio: account.dataInicio,
  });
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const newOne: VoucherAccountData = {
      id: account.id, nome: f.nome.trim() || account.nome, saldoInicial: Number(f.saldoInicial) || 0, dataInicio: f.dataInicio,
      ...(Number(f.creditoMensal) > 0 ? { creditoMensal: Number(f.creditoMensal), diaCredito: Math.min(31, Math.max(1, Number(f.diaCredito) || 1)) } : {}),
    };
    voucherStore.atualizar(d => ({ ...d, contas: d.contas.map(c => c.id === account.id ? newOne : c) }));
  };
  const remove = () => {
    if (!confirm(`Remover o cartão "${account.nome}" e todos os lançamentos dele?`)) return;
    voucherStore.atualizar(d => ({ contas: d.contas.filter(c => c.id !== account.id), movimentos: d.movimentos.filter(m => m.conta !== account.id) }));
  };
  return (
    <div className="panel"><Accordion open={isOpen} onOpenChange={setIsOpen} summary={<summary><span className="acc-t">Configurações de {account.nome}</span>
        <span className="acc-s">{account.creditoMensal ? `${money(account.creditoMensal)} todo dia ${account.diaCredito}` : "sem crédito mensal"} · saldo inicial {money(account.saldoInicial)} em {isoBR(account.dataInicio)}</span></summary>}>
      <form className="w-add rf-form" onSubmit={save}>
        <label>Nome<Input name="nome" maxLength={40} required value={f.nome} onChange={e => setF({ ...f, nome: e.target.value })} /></label>
        <label>Crédito mensal (R$)<Input name="creditoMensal" type="number" step="0.01" min="0" value={f.creditoMensal} onChange={e => setF({ ...f, creditoMensal: e.target.value })} /></label>
        <label>Dia do crédito<Input name="diaCredito" type="number" min="1" max="31" value={f.diaCredito} onChange={e => setF({ ...f, diaCredito: e.target.value })} /></label>
        <label>Saldo inicial (R$)<Input name="saldoInicial" type="number" step="0.01" required value={f.saldoInicial} onChange={e => setF({ ...f, saldoInicial: e.target.value })} /></label>
        <label>Data do saldo inicial<Input name="dataInicio" type="date" required value={f.dataInicio} onChange={e => setF({ ...f, dataInicio: e.target.value })} /></label>
        <span className="pair"><button className="primary" type="submit">Salvar</button><button type="button" onClick={remove}>Remover cartão</button></span>
      </form>
      <div className="status" style={{ marginTop: 6 }}>Lançamentos antes da data do saldo inicial não entram no saldo.</div>
    </Accordion></div>
  );
}

function monthsChartConfig(r: VoucherMonthSummary[]): ChartConfiguration<"bar"> {
  const bar = (label: string, data: number[], color: string) => ({ type: "bar" as const, label, data, backgroundColor: css(color), borderRadius: { topLeft: 4, topRight: 4 }, borderSkipped: "bottom" as const, maxBarThickness: 18, order: 2 });
  return {
    type: "bar",
    data: {
      labels: r.map(x => shortMonth(x.mes)),
      datasets: [
        bar("Créditos", r.map(x => x.creditos), "--s3"), bar("Gastos", r.map(x => x.gastos), "--s2"),
        { type: "line", label: "Saldo", data: r.map(x => x.saldo), borderColor: css("--s1"), backgroundColor: css("--s1"), borderWidth: 2, pointRadius: 3, tension: 0.2, order: 1 },
      ] as ChartConfiguration<"bar">["data"]["datasets"],
    },
    options: {
      maintainAspectRatio: false, animation: false,
      plugins: { legend: { display: false }, tooltip: { ...tooltipOpts(), callbacks: { label: i => `${i.dataset.label}: ${money(i.parsed.y)}` } } },
      scales: {
        x: { grid: { display: false }, border: { color: css("--border") }, ticks: { ...tickOpts(), maxRotation: 0 } },
        y: { grid: gridOpts(), border: { display: false }, beginAtZero: true, ticks: { ...tickOpts(), maxTicksLimit: 4, callback: v => "R$ " + big(Number(v)) } },
      },
    },
  };
}
