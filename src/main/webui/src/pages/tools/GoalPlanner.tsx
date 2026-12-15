import { useQuery } from "@tanstack/react-query";
import { formatTerm, monthYear, useFixedIncome } from "../../lib/marketData";
import { usePreference } from "../../lib/usePreference";
import { apiFetch } from "../../lib/api";
import { brl, money } from "../../lib/format";
import { monthlyContribution } from "../../engine";
import { NumberField, TextField } from "../../components/Fields";
import { PanelSkeleton } from "../../components/Skeletons";
import { ErrorPanel } from "../../components/ui/ErrorPanel";
import { Tile, Tiles } from "../../components/ui/Tiles";

type MonthSummaryData = { month: string; income: number; expenses: number; areas?: Record<string, number> };
type Budget = { months: MonthSummaryData[]; settings: { referenceIncome?: number | null } };
type Config = { nome?: string | null; alvo?: number | null; atual?: number | null; meses?: number | null; taxa?: number | null };
import { monthInvestments } from "../../lib/budget";
import { useTrades } from "../../lib/trades";
import type { Trade } from "../../engine";

// AUVP, Module 2: "Metas (15%)" is the share of income for specific goals, apart from financial freedom (25%, long-term investing)
const TARGETS_SHARE = 0.15;
const currentMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };

async function loadBudget(): Promise<Budget> {
  const [sum, set] = await Promise.all([apiFetch(`/api/budget/summary?to=${currentMonth()}&months=12`), apiFetch("/api/budget/settings")]);
  if (!sum.ok || !set.ok) throw new Error("Não foi possível ler o orçamento agora.");
  return { months: await sum.json(), settings: await set.json() };
}

// Monthly averages over months with activity: income (months with income), expenses, leftover and financial freedom contributions.
function averages(summaries: MonthSummaryData[], settings: Budget["settings"], trades: Trade[]) {
  // Financial freedom is what was invested in each month (Trades), not budget entries
  const months = summaries.map(m => ({ ...m, areas: { ...m.areas, financialFreedom: monthInvestments(trades, m.month).contributions } }));
  const assets = months.filter(m => m.income > 0 || m.expenses > 0 || (m.areas?.financialFreedom ?? 0) > 0);
  const average = (list: MonthSummaryData[], f: (m: MonthSummaryData) => number) => list.length ? list.reduce((a, m) => a + f(m), 0) / list.length : null;
  const income = average(months.filter(m => m.income > 0), m => m.income) ?? settings?.referenceIncome ?? null;
  const expensesList = average(assets, m => m.expenses);
  const contributionHistory = average(assets, m => m.areas?.financialFreedom ?? 0);
  return { income, spending: expensesList, contributionHistory, months: assets.length, leftover: income != null && expensesList != null ? income - expensesList : null };
}

export function GoalPlanner() {
  const budget = useQuery({ queryKey: ["planejador-orcamento"], queryFn: loadBudget, retry: false });
  const { current: cur } = useFixedIncome();
  const { trades } = useTrades();
  const [plannerConfig, setPlannerConfig] = usePreference<Config>("planejador", {});
  // "Atualizar orçamento" goes back to loading
  if (budget.isPending || budget.isFetching) return <PanelSkeleton fields={4} tiles={3} chart text="Carregando o seu orçamento…" />;
  if (budget.isError) return <ErrorPanel>{budget.error.message || "Falha ao ler o orçamento."}</ErrorPanel>;

  const def = { nome: "Minha meta", alvo: 100000, atual: 0, meses: 60, taxa: cur ? +cur.cdi.toFixed(2) : 12 };
  const cfg = { ...def };
  for (const k of Object.keys(def) as (keyof typeof def)[]) if (plannerConfig[k] != null) (cfg as Record<string, unknown>)[k] = plannerConfig[k];
  const med = averages(budget.data.months, budget.data.settings, trades);
  const hist = med.contributionHistory ?? 0;
  const contribution = cfg.alvo > 0 ? monthlyContribution({ target: cfg.alvo, current: cfg.atual, months: cfg.meses, annualRate: cfg.taxa }) : null;
  const incomePct = med.income && contribution != null ? contribution / med.income * 100 : null;
  const targets = med.income != null ? med.income * TARGETS_SHARE : null;

  let verdictText = "Informe a meta e o prazo para ver o aporte necessário.", assetClass = "muted";
  if (contribution === 0) { verdictText = "O patrimônio que você já tem para essa meta basta. Não precisa aportar."; assetClass = "up"; }
  else if (contribution != null && targets != null && contribution <= targets) { verdictText = `Cabe na fatia de Metas: o AUVP sugere separar 15% da renda (${money(targets)}/mês) para objetivos como este.`; assetClass = "up"; }
  else if (contribution != null && med.leftover != null && contribution <= med.leftover) {
    verdictText = `Passa dos 15% de Metas (${money(targets)}/mês), mas cabe na sobra do orçamento (${money(med.leftover)}/mês): a diferença de ${money(contribution - (targets ?? 0))}/mês sairia de outras áreas.`;
    assetClass = "muted";
  }
  else if (contribution != null && med.leftover != null) { verdictText = `Não cabe no orçamento atual. Mesmo usando toda a sobra (${money(med.leftover)}/mês), faltam ${money(contribution - med.leftover)}/mês.`; assetClass = "down"; }
  else if (contribution != null) { verdictText = "Não há renda e despesas registradas no orçamento para comparar."; }

  const terms = [6, 12, 24, 36, 60, 120].map(p => ({ p, a: monthlyContribution({ target: cfg.alvo, current: cfg.atual, months: p, annualRate: cfg.taxa }) }));
  const averagesText = med.months
    ? `Médias dos últimos 12 meses com movimento (${med.months} ${med.months > 1 ? "meses" : "mês"}): renda ${money(med.income)}, despesas ${money(med.spending)}, sobra ${money(med.leftover)}, aporte em liberdade financeira ${money(hist)}.`
    : "Ainda não há lançamentos no orçamento dos últimos 12 meses. Lance renda e despesas no Orçamento para a comparação.";
  const field = (n: keyof Config) => (v: number | null) => setPlannerConfig({ [n]: v });

  return (
    <div className="panel">
      <h2>Planejador de metas</h2>
      <div className="hint">Quanto aportar todo mês para chegar na sua meta, e se isso cabe no seu orçamento. As contas são brutas: sem IR e com rentabilidade constante.
        {" "}Pelo AUVP, o dinheiro de metas (viagem, compra planejada) é separado do aporte de longo prazo e fica no Tesouro Selic, que permite resgatar sem perdas.</div>
      <form className="w-add proj-form" onSubmit={e => e.preventDefault()}>
        <TextField label="Nome da meta" maxLength={60} value={cfg.nome} onValue={v => setPlannerConfig({ nome: v })} />
        <NumberField label="Valor da meta (R$)" min="0" step="1000" value={cfg.alvo} onValue={field("alvo")} />
        <NumberField label="Já guardado para ela (R$)" min="0" step="100" value={cfg.atual} onValue={field("atual")} />
        <NumberField label="Prazo (meses)" min="1" max="600" step="1" value={cfg.meses} onValue={field("meses")} />
        <NumberField label="Rentabilidade (% a.a.)" min="0" step="0.1" value={cfg.taxa} onValue={field("taxa")} />
        <div className="quick">
          <button type="button" title="Volta a rentabilidade para o CDI atual" onClick={() => setPlannerConfig({ taxa: null })}>Usar CDI atual</button>
          <button type="button" title="Lê o orçamento de novo" onClick={() => void budget.refetch()}>Atualizar orçamento</button>
        </div>
      </form>
      <div className={"status " + assetClass} style={{ margin: "12px 0" }}>{verdictText}</div>
      <Tiles>
        <Tile label="Aporte mensal necessário" value={contribution != null ? money(contribution) : "—"} detail={incomePct != null ? brl(incomePct, 1) + "% da renda média" : "—"} />
        <Tile label="Fatia de Metas (15% da renda)" value={targets != null ? money(targets) : "—"} detail="sugestão do AUVP para objetivos de curto e médio prazo" />
        <Tile label="Sobra do orçamento" value={med.leftover != null ? money(med.leftover) : "—"} detail="renda média menos despesas médias" />
      </Tiles>
      <div className="table-wrap" style={{ marginTop: 12 }}><table className="w-table">
        <thead><tr><th>Prazo</th><th>Quando</th><th>Aporte mensal</th><th>% da renda</th></tr></thead>
        <tbody>{terms.map(({ p, a }) => (
          <tr key={p}><td>{formatTerm(p)}</td><td>{monthYear(p)}</td><td><b>{money(a)}</b></td><td>{a != null && med.income ? brl(a / med.income * 100, 1) + "%" : "—"}</td></tr>
        ))}</tbody>
      </table></div>
      <div className="status">{averagesText}</div>
    </div>
  );
}
