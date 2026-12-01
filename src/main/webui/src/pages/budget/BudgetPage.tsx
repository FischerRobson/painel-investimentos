import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import type { ChartConfiguration } from "chart.js";
import { usePageTitle } from "../../lib/usePageTitle";
import { big, brl, money, signCls } from "../../lib/format";
import { css, gridOpts, tickOpts, tooltipOpts } from "../../lib/charts";
import { ChartCanvas } from "../../components/ChartCanvas";
import { useMealVoucher } from "../../lib/mealVoucher";
import { useTrades } from "../../lib/trades";
import { TYPE_NAME, tradeAmount, type Trade } from "../../engine";
import { isoBR } from "../../lib/marketData";
import { DEMO } from "../../lib/store";
import {
  DEFAULT_FILTER, VALID_MONTH, api, applyRule, spendingAlerts, generateForMonth, monthWriter, ruleFor, shortMonth, monthOf, reference, addMonthsTo, monthInvestments, monthTitle, totalsOf, areaValues, type AreaId, type Notice, type RecurringDoc, type Filter, type ListItem, type Month, type Targets, type Reference, type RecurringRule, type Rule, type MonthSummary, type Kind, type AreaValue
} from "../../lib/budget";
import { Entries } from "./Entries";
import { StatementImport, ImportButton, LastImportLine, ImportStatus, type ImportState } from "./StatementImport";
import { AreaGoals, Rules, type RuleDraft } from "./BudgetSettings";
import { BudgetTabs } from "./BudgetTabs";
import { RecurringEntries, emptyDraft, type RecurringDraft } from "./RecurringEntries";
import { Upcoming } from "./Upcoming";
import { PanelSkeleton } from "../../components/Skeletons";
import { Input, Legend } from "../../components/Fields";
import { ChartBox } from "../../components/ui/ChartBox";
import { ErrorPanel } from "../../components/ui/ErrorPanel";
import { Table } from "../../components/ui/Table";
import { Tile, Tiles } from "../../components/ui/Tiles";
import { Accordion } from "../../components/ui/Accordion";
import { MonthNavigator } from "../../components/ui/MonthNavigator";
import { todayIso } from "../../lib/todayIso";

type ViewMode = { month: string; data: Month; summary: MonthSummary[] };
export type Editing = { kind: Kind; id: string } | null;

const monthFromUrl = () => VALID_MONTH.test(location.hash.slice(1)) ? location.hash.slice(1) : monthOf(new Date());

export function BudgetPage() {
  usePageTitle("Orçamento");
  const qc = useQueryClient();
  const [month, setMonth] = useState(monthFromUrl);
  const [viewMode, setViewMode] = useState<ViewMode | null>(null);
  const [targets, setTargets] = useState<Targets | null>(null);
  const [rules, setRules] = useState<Rule[] | null>(null); // null: sem regras (o painel não aparece)
  const [recurring, setRecurring] = useState<RecurringDoc | null>(null); // null: não carregou (sem painel e sem criar lançamentos)
  const [recurringOpen, setRecurringOpen] = useState(false);
  const [recurringDraft, setRecurringDraft] = useState<RecurringDraft | null>(null);
  const [recurringError, setRecurringError] = useState<string | null>(null);
  const vr = useMealVoucher();
  const { operacoes: trades } = useTrades();
  const recurringRef = useRef(recurring);
  recurringRef.current = recurring;
  const creating = useRef<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  const [editing, setEditing] = useState<Editing>(null);
  const [formType, setFormType] = useState<Kind>("expense");
  const [filter, setFilter] = useState<Filter>(DEFAULT_FILTER);
  const [showAll, setShowAll] = useState(false);
  const [importData, setImportData] = useState<ImportState | null>(null);
  const [didImport, setDidImport] = useState<string | null>(null);
  const [entriesOpen, setEntriesOpen] = useState(true);
  const [targetsOpen, setTargetsOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [ruleDraft, setRuleDraft] = useState<RuleDraft | null>(null);
  const [rulesError, setRulesError] = useState<string | null>(null);
  const [focus, setFocus] = useState<{ alvo: "regra" | "renda" | "form" | "importacao" | "recorrente"; n: number } | null>(null);

  // Mês, resumo de 12 meses, metas e regras (metas e regras só na primeira vez). Passa pelo TanStack Query para o
  // "Atualizado às" do cabeçalho, mas o estado fica aqui (ETag e edições).
  useEffect(() => {
    let alive = true;
    const m = month;
    void qc.fetchQuery({
      queryKey: ["orcamento", m, reload], staleTime: 0, gcTime: 0, retry: false,
      queryFn: () => Promise.all([
        targets ? null : api.getTargets(), api.getMonth(m), api.getSummary(m), rules ? null : api.getRules().catch(() => null),
        recurring ? null : api.getRecurring().catch(() => null),
      ]),
    }).then(([newTargets, payload, summary, newRules, newRecurring]) => {
      if (!alive) return;
      if (newTargets) setTargets(newTargets);
      if (newRules) setRules(newRules.rules);
      if (newRecurring) setRecurring(newRecurring);
      setViewMode({ month: m, data: payload, summary });
      setError(null);
    }).catch(e => { if (alive) setError(e instanceof Error ? e.message : String(e)); });
    return () => { alive = false; };
  }, [month, reload]);
  // Lançamentos recorrentes: ao abrir o mês (atual ou anterior), cria os que faltam. O mês é gravado antes de marcar as regras
  // como criadas; se a gravação falhar, nada é marcado e a próxima abertura tenta de novo.
  useEffect(() => {
    if (!viewMode || !recurring) return;
    const m = viewMode.month, r = generateForMonth(m, viewMode.data, recurring, todayIso());
    if (!r.created && r.rules.length === (recurring.generated[m]?.length ?? 0)) return;
    if (creating.current === m) return;
    creating.current = m;
    void (async () => {
      try {
        if (r.created) {
          setViewMode(v => v && v.month === m ? { ...v, data: r.month } : v);
          monthWriter.agendar(m, r.month);
          if ((await monthWriter.descarregar()) !== true) return;
        }
        const current = recurringRef.current ?? recurring;
        const doc: RecurringDoc = { rules: current.rules, generated: { ...current.generated, [m]: r.rules } };
        // na demonstração nada é gravado: sem a marca, o mês criado de novo ao voltar a ele, como no resto da demonstração
        if (!(await api.saveRecurring(doc)) && !DEMO) { setRecurring(doc); void qc.invalidateQueries({ queryKey: ["orcamento-futuro"] }); }
      } finally { creating.current = null; }
    })();
  }, [viewMode?.month, recurring]);
  // O Planejador (Ferramentas) usa o resumo do orçamento: ao sair daqui ele busca de novo
  useEffect(() => () => { void monthWriter.descarregar(); void qc.invalidateQueries({ queryKey: ["planejador-orcamento"] }); }, []);

  if (error) return <><BudgetTabs /><ErrorPanel>{error}</ErrorPanel></>;
  if (!viewMode || !targets) return <><BudgetTabs /><PanelSkeleton tiles={4} chart rows={6} text="Carregando o orçamento…" /></>;
  const { data: payload } = viewMode;

  const changeData = (newItem: Month) => {
    setViewMode(v => v && { ...v, data: newItem });
    monthWriter.agendar(viewMode.month, newItem);
  };
  const goToMonth = async (k: string) => {
    await monthWriter.descarregar();
    setEditing(null);
    setFilter(f => ({ ...f, from: "", to: "" }));
    setShowAll(false);
    history.replaceState(null, "", "#" + k);
    if (k === month) setReload(n => n + 1); else setMonth(k);
  };
  const saveTargets = async (patch: Partial<Targets>) => {
    const next = { ...targets, ...patch };
    if (await api.saveTargets(next)) { setTargets(next); return true; }
    return false;
  };
  const openRule = (d: Omit<RuleDraft, "id" | "apply"> & { id?: string | null }) => {
    if (!rules) return;
    setRuleDraft({ id: null, apply: true, ...d });
    setRulesOpen(true);
    setRulesError(null);
    setFocus({ alvo: "regra", n: Date.now() });
  };
  const saveRules = async (list: Rule[]) => {
    setRulesError(null);
    const e = await api.saveRules(list);
    if (e) { setRulesError(e); return false; }
    setRules(list);
    setRuleDraft(null);
    return true;
  };
  const saveRecurring = async (list: RecurringRule[]) => {
    if (!recurring) return false;
    setRecurringError(null);
    const doc: RecurringDoc = { rules: list, generated: recurring.generated };
    const e = await api.saveRecurring(doc);
    if (e) { setRecurringError(e); return false; }
    setRecurring(doc);
    return true;
  };
  // ↻ numa linha: abre o formulário com os dados do lançamento. A regra começa no mês seguinte, porque este lançamento já existe.
  const repeatMonthly = (x: ListItem) => {
    if (!recurring) return;
    setRecurringDraft({
      ...emptyDraft(), kind: x.kind, description: x.description, amount: String(x.amount), area: (x.area ?? "fixedCosts") as AreaId,
      method: x.method ?? "", day: String(Number(x.date.slice(8))), start: addMonthsTo(viewMode!.month, 1),
    });
    setRecurringOpen(true);
    setRecurringError(null);
    setFocus({ alvo: "recorrente", n: Date.now() });
  };
  // Nova regra: renomeia os itens da importação em revisão e, se pedido, os lançamentos já salvos do mês
  const applySavedRule = (rule: Rule, inMonth: boolean) => {
    if (importData?.items) {
      setImportData({
        ...importData, items: importData.items.map(i => {
          const original = i.originalDescription || i.description;
          if (!ruleFor(original, [rule])) return i;
          return { ...i, originalDescription: original, description: rule.description, ...(rule.area && i.type === "expense" ? { area: rule.area } : {}) };
        }),
      });
    }
    if (inMonth) {
      const { month: newItem, changed } = applyRule(payload, rule);
      if (changed) changeData(newItem);
    }
  };

  const t = totalsOf(payload), balance = t.income - t.expenses;
  const ref = reference(t, targets, viewMode.summary, viewMode.month), areas = areaValues(t, ref, targets);
  const refNote = ref.source === "history" ? ` de ${shortMonth(ref.month!)}` : ref.source === "setting" ? " de referência" : "";
  const current = viewMode.month === monthOf(new Date());
  const count = (n: number) => `${n} ${n === 1 ? "lançamento" : "lançamentos"}`;
  const series = viewMode.summary.map(s => s.month === viewMode.month ? { ...s, income: t.income, expenses: t.expenses } : s);
  const hasHistory = series.some(s => s.income || s.expenses);
  const warnings = spendingAlerts(areas, ref, todayIso(), viewMode.month);
  // Gasto pago com VR no mês (líquido de estornos): informativo, fora das metas
  const inVoucher = vr.doc?.contas.length ? vr.doc.movimentos.filter(m => m.data.startsWith(viewMode.month) && (m.tipo === "gasto" || m.tipo === "estorno")) : null;
  const voucherSpending = inVoucher ? inVoucher.reduce((s, m) => s + (m.tipo === "gasto" ? m.valor : -m.valor), 0) : 0;
  const inv = monthInvestments(trades, viewMode.month);
  const bonds = new Map<string, string>(trades.filter(o => o.titulo).map(o => [o.ativo, o.titulo!.nome]));
  const assetName = (o: Trade) => o.classe === "rf" ? bonds.get(o.ativo) ?? "título" : o.ativo;

  return <>
    <BudgetTabs />
    <div className="panel">
      <div className="w-head">
        <div><h2>Orçamento</h2><div className="hint" style={{ margin: 0 }}>Entradas, saídas e investimentos do mês. Gastos do cartão entram no mês da fatura; a data mostrada é a da compra. <Link to={`/orcamento/${viewMode.month}/fechamento`}>Ver o fechamento do mês</Link></div></div>
        <MonthNavigator label={monthTitle(viewMode.month)} onPrevious={() => void goToMonth(addMonthsTo(month, -1))} onNext={() => void goToMonth(addMonthsTo(month, 1))}>
          {!current && <button type="button" onClick={() => void goToMonth(monthOf(new Date()))}>Mês atual</button>}
        </MonthNavigator>
      </div>
      <Tiles>
        <Tile label="Entradas" value={money(t.income)} detail={count(payload.incomes.length)} />
        <Tile label="Saídas" value={money(t.expenses)} detail={<>{count(payload.expenses.length)}{ref.income ? ` · ${brl(t.expenses / ref.income * 100, 1)}% da renda${refNote}` : ""}</>} />
        <Tile label="Saldo" value={money(balance)} tone={signCls(balance)} detail={balance >= 0 ? "sobrou no mês" : "faltou no mês"} />
        {inv.items.length > 0 && <Tile label="Investido" value={money(inv.net)} detail={<>aportes − resgates · <Link to="/operacoes">ver operações</Link></>} />}
        {inVoucher && <Tile label="Pago com VR" value={money(voucherSpending)} detail={<>fora das metas · <Link to="/orcamento/vr">ver VR</Link></>} />}
      </Tiles>
    </div>

    {warnings.length > 0 && <div className="panel">
      <h2>Avisos do mês</h2>
      <div className="b-avisos" role="status">{warnings.map(a => <SpendingAlert key={a.area} notice={a} />)}</div>
    </div>}

    <div className="panel">
      <h2>Meta × realizado</h2>
      <div className="hint">{ref.income ? "Cada ponta da estrela é uma área. A linha tracejada é a meta (100%); a área azul é o realizado. Pontas vermelhas passaram da meta." : "As metas são uma porcentagem da renda. Informe a sua renda para ver os valores em reais e o gráfico."}</div>
      <ReferenceNotice reference={ref} month={viewMode.month} onSave={v => void saveTargets({ referenceIncome: v })}
        onEdit={() => { setTargetsOpen(true); setFocus({ alvo: "renda", n: Date.now() }); }} />
      <div className={"b-meta" + (ref.income ? "" : " solo")}>
        {ref.income > 0 && <div>
          <div className="legend"><span><i className="dash" />Meta</span><span><i style={{ background: "var(--s1)" }} />Realizado</span></div>
          <div className="b-radar">
            <ChartCanvas label={"Meta e realizado por área: " + areas.map(v => `${v.area.name} ${money(v.spent)} de ${money(v.goal)}`).join("; ")}
              deps={[JSON.stringify(areas.map(v => [v.goal, v.spent]))]} config={() => radarChartConfig(areas)} />
          </div>
        </div>}
        <div className="b-areas">{areas.map(v => <AreaBar key={v.area.id} areaValue={v} reference={ref} />)}</div>
      </div>
    </div>

    {importData?.preview && <StatementImport importState={importData} setImportState={setImportData} month={viewMode.month} focus={focus?.alvo === "importacao" ? focus.n : 0}
      onRule={openRule}
      onDone={async (res) => {
        setImportData(null);
        void qc.invalidateQueries({ queryKey: ["budget-import-last"] });
        setDidImport(`${res.imported} ${res.imported === 1 ? "lançamento importado" : "lançamentos importados"}`
          + (res.months.length ? ` em ${res.months.map(shortMonth).join(", ")}` : "")
          + (res.skipped ? ` (${res.skipped} já existiam)` : "") + ".");
        const target = res.months.includes(viewMode.month) || !res.months.length ? viewMode.month : res.months[0];
        await goToMonth(target);
      }} />}

    <div className="panel"><Accordion open={entriesOpen} onOpenChange={setEntriesOpen} summary={<summary><span role="heading" aria-level={2} className="acc-t">Lançamentos</span>
        <span className="acc-s">{count(payload.incomes.length + payload.expenses.length)} · Entradas {money(t.income)} · Saídas {money(t.expenses)}</span></summary>}>
      <div className="w-head">
        <div className="hint" style={{ margin: 0 }}>Entradas e saídas do mês. Troque a área direto na tabela; clique em Data ou Valor para ordenar.</div>
        <ImportButton importState={importData} onFile={async f => {
          setDidImport(null);
          const r = await StatementImport.ler(f, setImportData);
          if (r) setFocus({ alvo: "importacao", n: Date.now() });
        }} />
      </div>
      <LastImportLine />
      <ImportStatus importState={importData} didImport={didImport} />
      <Entries data={payload} month={viewMode.month} filter={filter} setFilter={setFilter} showAll={showAll} setShowAll={setShowAll}
        editing={editing} setEditing={setEditing} formType={formType} setFormType={setFormType}
        formFocus={focus?.alvo === "form" ? focus.n : 0} requestFormFocus={() => setFocus({ alvo: "form", n: Date.now() })}
        onChange={changeData} onRule={openRule} onRecurring={repeatMonthly} />
    </Accordion></div>

    {inv.items.length > 0 && <div className="panel">
      <div className="w-head">
        <div><h2>Investimentos</h2><div className="hint" style={{ margin: 0 }}>Compras, aplicações, vendas e resgates lançados em Operações. Para corrigir, estorne lá.</div></div>
        <Link to="/operacoes">Abrir Operações</Link>
      </div>
      <div className="b-list-bar">
        <span>{inv.items.length === 1 ? "1 operação" : `${inv.items.length} operações`}</span>
        <span>Aportes <strong>{money(inv.contributions)}</strong> · Resgates <strong>{money(inv.redemptions)}</strong></span>
      </div>
      <Table className="b-table">
        <thead><tr><th>Data</th><th>Operação</th><th>Valor</th></tr></thead>
        <tbody>{inv.items.map(o => {
          const cameIn = o.tipo === "venda" || o.tipo === "resgate";
          return (
            <tr key={o.id}>
              <td>{isoBR(o.data)}</td>
              <td className="b-desc">{TYPE_NAME[o.tipo]} <span className="tk">{assetName(o)}</span></td>
              <td className={cameIn ? "b-in" : undefined}>{cameIn ? "+ " : "− "}{money(tradeAmount(o))}</td>
            </tr>
          );
        })}</tbody>
      </Table>
    </div>}

    {hasHistory && <div className="panel">
      <h2>Últimos 12 meses</h2>
      <Legend items={[["Entradas", "var(--s3)"], ["Saídas", "var(--s2)"]]} />
      <ChartBox deps={[JSON.stringify(series)]} config={() => historyChartConfig(series)} />
    </div>}

    {recurring && <Upcoming doc={recurring} />}

    {recurring && <RecurringEntries rules={recurring.rules} open={recurringOpen} setOpen={setRecurringOpen}
      draft={recurringDraft} setDraft={setRecurringDraft} error={recurringError}
      focus={focus?.alvo === "recorrente" ? focus.n : 0} onSave={saveRecurring} />}

    <AreaGoals targets={targets} open={targetsOpen} setOpen={setTargetsOpen} focus={focus?.alvo === "renda" ? focus.n : 0} onSave={saveTargets} />
    {rules && <Rules rules={rules} month={viewMode.month} open={rulesOpen} setOpen={setRulesOpen}
      draft={ruleDraft} setDraft={setRuleDraft} error={rulesError} setError={setRulesError}
      focus={focus?.alvo === "regra" ? focus.n : 0}
      onSave={saveRules} onUse={applySavedRule} />}
  </>;
}

function SpendingAlert({ notice: a }: { notice: Notice }) {
  return <div className={"b-aviso " + a.level}>{a.text}</div>;
}

function ReferenceNotice({ reference: ref, month, onSave, onEdit }: { reference: Reference; month: string; onSave: (v: number) => void; onEdit: () => void }) {
  const [income, setIncome] = useState("");
  const m = <strong>{monthTitle(month)}</strong>;
  if (ref.source === "setting") return (
    <div className="b-ref">Nenhuma entrada em {m}. As metas usam a sua renda de referência de <strong>{money(ref.income)}</strong>. <button type="button" className="link" onClick={onEdit}>Alterar</button></div>
  );
  if (ref.source === "history") return (
    <div className="b-ref">Nenhuma entrada em {m}. As metas usam a renda de <strong>{monthTitle(ref.month!)}</strong> ({money(ref.income)}). <button type="button" className="link" onClick={onEdit}>Definir uma renda fixa de referência</button></div>
  );
  if (ref.source) return null;
  return (
    <form className="b-ref b-ref-form" onSubmit={e => { e.preventDefault(); const v = Math.round(Number(income) * 100) / 100; if (v > 0) onSave(v); }}>
      <div><strong>Qual é a sua renda mensal líquida?</strong> Ela vira a base das metas em reais nos meses sem entradas lançadas, e fica salva. Você pode mudar depois em Metas por área.</div>
      <div className="b-ref-row"><Input name="income" type="number" min="1" step="0.01" required placeholder="Ex.: 8500" aria-label="Renda mensal líquida (R$)" value={income} onChange={e => setIncome(e.target.value)} /><button className="primary" type="submit">Usar como referência</button></div>
    </form>
  );
}

function AreaBar({ areaValue: { area, target, goal, spent }, reference: ref }: { areaValue: AreaValue; reference: Reference }) {
  const head = <span className="b-area-name"><i style={{ background: `var(${area.color})` }} />{area.name}</span>;
  if (!ref.income) return (
    <div className="b-area">
      <div className="b-area-head">{head}<span className="b-area-val">{area.automatic ? "" : money(spent)}</span></div>
      <div className="uso-bar"><span className="none" style={{ width: 0 }} /></div>
      <div className="b-area-foot"><span>Meta {brl(target, 0)}% da renda</span><span>informe a renda acima</span></div>
    </div>
  );
  const fill = goal > 0 ? Math.min(100, spent / goal * 100) : 0;
  const share = `${brl(spent / ref.income * 100, 1)}% da renda`;
  let status: React.ReactNode, over = false;
  if (area.automatic) status = spent >= goal ? <span className="up">Meta atingida</span> : <span>Faltam {money(goal - spent)}</span>;
  else {
    over = spent > goal;
    status = over ? <span className="down">{money(spent - goal)} acima da meta</span> : <span className="up">Sobram {money(goal - spent)}</span>;
  }
  return (
    <div className="b-area">
      <div className="b-area-head">{head}<span className="b-area-val">{money(spent)} <span className="muted">de {money(goal)}</span></span></div>
      <div className="uso-bar" role="meter" aria-label={area.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fill)}>
        <span className={over ? "over" : undefined} style={{ width: `${fill}%`, ...(over ? {} : { background: `var(${area.color})` }) }} /></div>
      <div className="b-area-foot"><span>{area.automatic ? "Sobra do mês (entradas − saídas)" : share} · meta {brl(target, 0)}%</span>{status}</div>
    </div>
  );
}

function historyChartConfig(series: MonthSummary[]): ChartConfiguration<"bar"> {
  const bar = (label: string, values: number[], color: string) => ({ label, data: values, backgroundColor: css(color), borderRadius: { topLeft: 4, topRight: 4 }, borderSkipped: "bottom" as const, maxBarThickness: 18 });
  return {
    type: "bar",
    data: { labels: series.map(s => shortMonth(s.month)), datasets: [bar("Entradas", series.map(s => s.income), "--s3"), bar("Saídas", series.map(s => s.expenses), "--s2")] },
    options: {
      maintainAspectRatio: false, animation: false,
      plugins: { legend: { display: false }, tooltip: { ...tooltipOpts(), callbacks: { label: i => `${i.dataset.label}: ${money(i.parsed.y)}` } } },
      scales: {
        x: { grid: { display: false }, border: { color: css("--border") }, ticks: { ...tickOpts(), maxRotation: 0, autoSkip: true, maxTicksLimit: 12 } },
        y: { grid: gridOpts(), border: { display: false }, beginAtZero: true, ticks: { ...tickOpts(), maxTicksLimit: 4, callback: v => "R$ " + big(Number(v)) } },
      },
    },
  };
}

// Estrela: meta = 100% em cada área; realizado em % da meta (até 200%)
function radarChartConfig(values: AreaValue[]): ChartConfiguration<"radar"> {
  const CAP = 200;
  const pctOf = (v: AreaValue) => v.goal > 0 ? v.spent / v.goal * 100 : 0;
  const shown = values.map(v => Math.min(CAP, pctOf(v)));
  const max = Math.min(CAP, Math.max(150, Math.ceil(Math.max(...shown) / 50) * 50));
  const isOver = (v: AreaValue) => !v.area.automatic && v.spent > v.goal;
  const real = css("--s1"), goal = css("--s4"), bad = css("--bad"), surface = css("--surface");
  return {
    type: "radar",
    data: {
      labels: values.map(v => v.area.name),
      datasets: [
        { label: "Meta", data: values.map(() => 100), borderColor: goal, borderWidth: 2, borderDash: [6, 4], fill: false, pointRadius: 0, pointHitRadius: 0 },
        {
          label: "Realizado", data: shown, borderColor: real, backgroundColor: real + "2e", borderWidth: 2, fill: true,
          pointRadius: 5, pointHoverRadius: 7, pointHitRadius: 16, pointBorderColor: surface, pointBorderWidth: 2,
          pointBackgroundColor: values.map(v => isOver(v) ? bad : real),
        },
      ],
    },
    options: {
      maintainAspectRatio: false, animation: false, layout: { padding: 4 },
      plugins: {
        legend: { display: false },
        tooltip: {
          ...tooltipOpts(), filter: i => i.datasetIndex === 1, callbacks: {
            title: items => values[items[0].dataIndex].area.name,
            label: i => {
              const v = values[i.dataIndex];
              return [`Meta: ${money(v.goal)} (${brl(v.target, 0)}% da renda)`,
                `${v.area.automatic ? "Sobra do mês" : "Realizado"}: ${money(v.spent)} (${brl(pctOf(v), 0)}% da meta)`];
            },
          },
        },
      },
      scales: {
        r: {
          min: 0, max, beginAtZero: true, ticks: { display: false, stepSize: 50 },
          grid: { color: css("--grid") }, angleLines: { color: css("--grid") },
          pointLabels: {
            color: css("--text-2"), font: { size: 11 }, padding: 6,
            callback: (label: string, i: number) => [label === "Liberdade financeira" ? "Liberdade fin." : label, `R$ ${big(values[i].spent)} / ${big(values[i].goal)}`],
          },
        },
      },
    },
  };
}

// Rola até o elemento e foca o campo quando `n` muda (n = 0: nada)
export function useFocusRequest<T extends HTMLElement>(n: number, field?: (el: T) => HTMLElement | null) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!n || !ref.current) return;
    const target = field ? field(ref.current) : ref.current;
    target?.scrollIntoView?.({ behavior: "smooth", block: "center" });
    target?.focus?.();
  }, [n]);
  return ref;
}
