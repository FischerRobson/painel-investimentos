import { useState } from "react";
import { Link } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { usePageTitle } from "../../lib/usePageTitle";
import { brl, money, signCls } from "../../lib/format";
import { useMealVoucher } from "../../lib/mealVoucher";
import { useTrades } from "../../lib/trades";
import {
  DEFAULT_FILTER, api, applyRule, spendingAlerts, monthWriter, ruleFor, shortMonth, monthOf, reference, addMonthsTo, monthInvestments, monthTitle, totalsOf, areaValues, type AreaId, type RecurringDoc, type Filter, type ListItem, type Month, type Targets, type RecurringRule, type Rule, type Kind
} from "../../lib/budget";
import { Entries } from "./Entries";
import { StatementImport, readStatement, ImportButton, LastImportLine, ImportStatus, type ImportState } from "./StatementImport";
import { AreaGoals, Rules, type RuleDraft } from "./BudgetSettings";
import { BudgetTabs } from "./BudgetTabs";
import { RecurringEntries, emptyDraft, type RecurringDraft } from "./RecurringEntries";
import { Upcoming } from "./Upcoming";
import { useBudgetData } from "./useBudgetData";
import { SpendingAlerts, TargetsPanel } from "./TargetsPanel";
import { ContributionsDetail } from "./ContributionsDetail";
import { MonthInvestments } from "./MonthInvestments";
import { BudgetHistory } from "./BudgetHistory";
import { PanelSkeleton } from "../../components/Skeletons";
import { ErrorPanel } from "../../components/ui/ErrorPanel";
import { Tile, Tiles } from "../../components/ui/Tiles";
import { Accordion } from "../../components/ui/Accordion";
import { MonthNavigator } from "../../components/ui/MonthNavigator";
import { PanelHeader } from "../../components/ui/PanelHeader";
import { todayIso } from "../../lib/todayIso";

export type Editing = { kind: Kind; id: string } | null;
type FocusTarget = "rule" | "income" | "form" | "import" | "recurring";

export function BudgetPage() {
  usePageTitle("Orçamento");
  const qc = useQueryClient();
  const { month, openMonth, viewMode, setViewMode, targets, setTargets, rules, setRules, recurring, setRecurring, error } = useBudgetData();
  const [recurringOpen, setRecurringOpen] = useState(false);
  const [recurringDraft, setRecurringDraft] = useState<RecurringDraft | null>(null);
  const [recurringError, setRecurringError] = useState<string | null>(null);
  const vr = useMealVoucher();
  const { trades } = useTrades();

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
  const [focus, setFocus] = useState<{ target: FocusTarget; n: number } | null>(null);
  const requestFocus = (target: FocusTarget) => setFocus({ target, n: Date.now() });
  const focusOn = (target: FocusTarget) => focus?.target === target ? focus.n : 0;

  if (error) return <><BudgetTabs /><ErrorPanel>{error}</ErrorPanel></>;
  if (!viewMode || !targets) return <><BudgetTabs /><PanelSkeleton tiles={4} chart rows={6} text="Carregando o orçamento…" /></>;
  const { data: payload } = viewMode;

  const changeData = (next: Month) => {
    setViewMode(v => v && { ...v, data: next });
    monthWriter.schedule(viewMode.month, next);
  };
  const goToMonth = async (k: string) => {
    await monthWriter.flush();
    setEditing(null);
    setFilter(f => ({ ...f, from: "", to: "" }));
    setShowAll(false);
    openMonth(k);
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
    requestFocus("rule");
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
  // ↻ on a row opens the form with the entry's data. The rule starts next month, because this entry already exists.
  const repeatMonthly = (x: ListItem) => {
    if (!recurring) return;
    setRecurringDraft({
      ...emptyDraft(), kind: x.kind, description: x.description, amount: String(x.amount), area: (x.area ?? "fixedCosts") as AreaId,
      method: x.method ?? "", day: String(Number(x.date.slice(8))), start: addMonthsTo(viewMode!.month, 1),
    });
    setRecurringOpen(true);
    setRecurringError(null);
    requestFocus("recurring");
  };
  // New rule: renames the items of the import under review and, if asked, the month's saved entries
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
      const { month: updated, changed } = applyRule(payload, rule);
      if (changed) changeData(updated);
    }
  };

  const t = totalsOf(payload), balance = t.income - t.expenses;
  const ref = reference(t, targets, viewMode.summary, viewMode.month), inv = monthInvestments(trades, viewMode.month);
  const areas = areaValues(t, ref, targets, inv.contributions);
  const refNote = ref.source === "history" ? ` de ${shortMonth(ref.month!)}` : ref.source === "setting" ? " de referência" : "";
  const current = viewMode.month === monthOf(new Date());
  const count = (n: number) => `${n} ${n === 1 ? "lançamento" : "lançamentos"}`;
  const series = viewMode.summary.map(s => s.month === viewMode.month ? { ...s, income: t.income, expenses: t.expenses } : s);
  const warnings = spendingAlerts(areas, ref, todayIso(), viewMode.month);
  // Spending paid with the meal voucher in the month (net of refunds): informational, outside the targets
  const inVoucher = vr.doc?.contas.length ? vr.doc.movimentos.filter(m => m.data.startsWith(viewMode.month) && (m.tipo === "gasto" || m.tipo === "estorno")) : null;
  const voucherSpending = inVoucher ? inVoucher.reduce((s, m) => s + (m.tipo === "gasto" ? m.valor : -m.valor), 0) : 0;

  return <>
    <BudgetTabs />
    <div className="panel">
      <PanelHeader title="Orçamento" description={<>Entradas, saídas e investimentos do mês. Gastos do cartão entram no mês da fatura; a data mostrada é a da compra. <Link to={`/orcamento/${viewMode.month}/fechamento`}>Ver o fechamento do mês</Link></>}>
        <MonthNavigator label={monthTitle(viewMode.month)} onPrevious={() => void goToMonth(addMonthsTo(month, -1))} onNext={() => void goToMonth(addMonthsTo(month, 1))}>
          {!current && <button type="button" onClick={() => void goToMonth(monthOf(new Date()))}>Mês atual</button>}
        </MonthNavigator>
      </PanelHeader>
      <Tiles>
        <Tile label="Entradas" value={money(t.income)} detail={count(payload.incomes.length)} />
        <Tile label="Saídas" value={money(t.expenses)} detail={<>{count(payload.expenses.length)}{ref.income ? ` · ${brl(t.expenses / ref.income * 100, 1)}% da renda${refNote}` : ""}</>} />
        <Tile label="Saldo" value={money(balance)} tone={signCls(balance)} detail={balance >= 0 ? "sobrou no mês" : "faltou no mês"} />
        {inv.items.length > 0 && <Tile label="Investido" value={money(inv.net)} detail={<>aportes − resgates · <Link to="/operacoes">ver operações</Link></>} />}
        {inVoucher && <Tile label="Pago com VR" value={money(voucherSpending)} detail={<>fora das metas · <Link to="/orcamento/vr">ver VR</Link></>} />}
      </Tiles>
    </div>

    <SpendingAlerts warnings={warnings} />

    <TargetsPanel areas={areas} reference={ref} month={viewMode.month} onSaveIncome={v => void saveTargets({ referenceIncome: v })}
      contributionsDetail={<ContributionsDetail investments={inv} trades={trades} />}
      onEditIncome={() => { setTargetsOpen(true); requestFocus("income"); }} />

    {importData?.preview && <StatementImport importState={importData} setImportState={setImportData} focus={focusOn("import")}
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
      <PanelHeader description="Entradas e saídas do mês. Troque a área direto na tabela; clique em Data ou Valor para ordenar.">
        <ImportButton importState={importData} onFile={async f => {
          setDidImport(null);
          const r = await readStatement(f, setImportData);
          if (r) requestFocus("import");
        }} />
      </PanelHeader>
      <LastImportLine />
      <ImportStatus importState={importData} didImport={didImport} />
      <Entries data={payload} month={viewMode.month} filter={filter} setFilter={setFilter} showAll={showAll} setShowAll={setShowAll}
        editing={editing} setEditing={setEditing} formType={formType} setFormType={setFormType}
        formFocus={focusOn("form")} requestFormFocus={() => requestFocus("form")}
        onChange={changeData} onRule={openRule} onRecurring={repeatMonthly} />
    </Accordion></div>

    <MonthInvestments investments={inv} trades={trades} />

    <BudgetHistory series={series} />

    {recurring && <Upcoming doc={recurring} />}

    {recurring && <RecurringEntries rules={recurring.rules} open={recurringOpen} setOpen={setRecurringOpen}
      draft={recurringDraft} setDraft={setRecurringDraft} error={recurringError}
      focus={focusOn("recurring")} onSave={saveRecurring} />}

    <AreaGoals targets={targets} open={targetsOpen} setOpen={setTargetsOpen} focus={focusOn("income")} onSave={saveTargets} />
    {rules && <Rules rules={rules} month={viewMode.month} open={rulesOpen} setOpen={setRulesOpen}
      draft={ruleDraft} setDraft={setRuleDraft} error={rulesError} setError={setRulesError}
      focus={focusOn("rule")}
      onSave={saveRules} onUse={applySavedRule} />}
  </>;
}
