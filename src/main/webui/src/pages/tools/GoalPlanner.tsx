import { useQuery } from "@tanstack/react-query";
import { formatTerm, monthYear, useFixedIncome } from "../../lib/dados";
import { usePreference } from "../../lib/usePreference";
import { apiFetch } from "../../lib/api";
import { brl, money } from "../../lib/formato";
import { monthlyContribution } from "../../motor";
import { NumberField, TextField } from "../../components/Fields";
import { PanelSkeleton } from "../../components/Skeletons";
import { ErrorPanel } from "../../components/ui/ErrorPanel";
import { Tile, Tiles } from "../../components/ui/Tiles";

type MonthSummaryData = { income: number; expenses: number; areas?: Record<string, number> };
type Budget = { meses: MonthSummaryData[]; settings: { referenceIncome?: number | null } };
type Config = { nome?: string | null; alvo?: number | null; atual?: number | null; meses?: number | null; taxa?: number | null };

// AUVP, Módulo 2: "Metas (15%)" é a fatia da renda para objetivos específicos, separada da liberdade financeira (25%, aporte de longo prazo)
const TARGETS_SHARE = 0.15;
const currentMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };

async function loadBudget(): Promise<Budget> {
  const [sum, set] = await Promise.all([apiFetch(`/api/budget/summary?to=${currentMonth()}&months=12`), apiFetch("/api/budget/settings")]);
  if (!sum.ok || !set.ok) throw new Error("Não foi possível ler o orçamento agora.");
  return { meses: await sum.json(), settings: await set.json() };
}

// Médias mensais dos meses com movimento: renda (meses com entrada), despesas, sobra e aporte em liberdade financeira.
function averages(months: MonthSummaryData[], settings: Budget["settings"]) {
  const assets = months.filter(m => m.income > 0 || m.expenses > 0 || (m.areas?.financialFreedom ?? 0) > 0);
  const average = (list: MonthSummaryData[], f: (m: MonthSummaryData) => number) => list.length ? list.reduce((a, m) => a + f(m), 0) / list.length : null;
  const income = average(months.filter(m => m.income > 0), m => m.income) ?? settings?.referenceIncome ?? null;
  const expensesList = average(assets, m => m.expenses);
  const contributionHistory = average(assets, m => m.areas?.financialFreedom ?? 0);
  return { renda: income, despesas: expensesList, aporteHist: contributionHistory, meses: assets.length, sobra: income != null && expensesList != null ? income - expensesList : null };
}

export function GoalPlanner() {
  const budget = useQuery({ queryKey: ["planejador-orcamento"], queryFn: loadBudget, retry: false });
  const { atuais: cur } = useFixedIncome();
  const [plannerConfig, setPlannerConfig] = usePreference<Config>("planejador", {});
  // "Atualizar orçamento" volta para o carregando
  if (budget.isPending || budget.isFetching) return <PanelSkeleton campos={4} tiles={3} grafico texto="Carregando o seu orçamento…" />;
  if (budget.isError) return <ErrorPanel>{budget.error.message || "Falha ao ler o orçamento."}</ErrorPanel>;

  const def = { nome: "Minha meta", alvo: 100000, atual: 0, meses: 60, taxa: cur ? +cur.cdi.toFixed(2) : 12 };
  const cfg = { ...def };
  for (const k of Object.keys(def) as (keyof typeof def)[]) if (plannerConfig[k] != null) (cfg as Record<string, unknown>)[k] = plannerConfig[k];
  const med = averages(budget.data.meses, budget.data.settings);
  const hist = med.aporteHist ?? 0;
  const contribution = cfg.alvo > 0 ? monthlyContribution({ alvo: cfg.alvo, atual: cfg.atual, meses: cfg.meses, taxaAa: cfg.taxa }) : null;
  const incomePct = med.renda && contribution != null ? contribution / med.renda * 100 : null;
  const targets = med.renda != null ? med.renda * TARGETS_SHARE : null;

  let verdictText = "Informe a meta e o prazo para ver o aporte necessário.", assetClass = "muted";
  if (contribution === 0) { verdictText = "O patrimônio que você já tem para essa meta basta. Não precisa aportar."; assetClass = "up"; }
  else if (contribution != null && targets != null && contribution <= targets) { verdictText = `Cabe na fatia de Metas: o AUVP sugere separar 15% da renda (${money(targets)}/mês) para objetivos como este.`; assetClass = "up"; }
  else if (contribution != null && med.sobra != null && contribution <= med.sobra) {
    verdictText = `Passa dos 15% de Metas (${money(targets)}/mês), mas cabe na sobra do orçamento (${money(med.sobra)}/mês): a diferença de ${money(contribution - (targets ?? 0))}/mês sairia de outras áreas.`;
    assetClass = "muted";
  }
  else if (contribution != null && med.sobra != null) { verdictText = `Não cabe no orçamento atual. Mesmo usando toda a sobra (${money(med.sobra)}/mês), faltam ${money(contribution - med.sobra)}/mês.`; assetClass = "down"; }
  else if (contribution != null) { verdictText = "Não há renda e despesas registradas no orçamento para comparar."; }

  const terms = [6, 12, 24, 36, 60, 120].map(p => ({ p, a: monthlyContribution({ alvo: cfg.alvo, atual: cfg.atual, meses: p, taxaAa: cfg.taxa }) }));
  const movementItem = med.meses
    ? `Médias dos últimos 12 meses com movimento (${med.meses} ${med.meses > 1 ? "meses" : "mês"}): renda ${money(med.renda)}, despesas ${money(med.despesas)}, sobra ${money(med.sobra)}, aporte em liberdade financeira ${money(hist)}.`
    : "Ainda não há lançamentos no orçamento dos últimos 12 meses. Lance renda e despesas no Orçamento para a comparação.";
  const field = (n: keyof Config) => (v: number | null) => setPlannerConfig({ [n]: v });

  return (
    <div className="panel">
      <h2>Planejador de metas</h2>
      <div className="hint">Quanto aportar todo mês para chegar na sua meta, e se isso cabe no seu orçamento. As contas são brutas: sem IR e com rentabilidade constante.
        {" "}Pelo AUVP, o dinheiro de metas (viagem, compra planejada) é separado do aporte de longo prazo e fica no Tesouro Selic, que permite resgatar sem perdas.</div>
      <form className="w-add proj-form" onSubmit={e => e.preventDefault()}>
        <TextField rotulo="Nome da meta" maxLength={60} valor={cfg.nome} onValor={v => setPlannerConfig({ nome: v })} />
        <NumberField rotulo="Valor da meta (R$)" min="0" step="1000" valor={cfg.alvo} onValor={field("alvo")} />
        <NumberField rotulo="Já guardado para ela (R$)" min="0" step="100" valor={cfg.atual} onValor={field("atual")} />
        <NumberField rotulo="Prazo (meses)" min="1" max="600" step="1" valor={cfg.meses} onValor={field("meses")} />
        <NumberField rotulo="Rentabilidade (% a.a.)" min="0" step="0.1" valor={cfg.taxa} onValor={field("taxa")} />
        <div className="quick">
          <button type="button" title="Volta a rentabilidade para o CDI atual" onClick={() => setPlannerConfig({ taxa: null })}>Usar CDI atual</button>
          <button type="button" title="Lê o orçamento de novo" onClick={() => void budget.refetch()}>Atualizar orçamento</button>
        </div>
      </form>
      <div className={"status " + assetClass} style={{ margin: "12px 0" }}>{verdictText}</div>
      <Tiles>
        <Tile label="Aporte mensal necessário" value={contribution != null ? money(contribution) : "—"} detail={incomePct != null ? brl(incomePct, 1) + "% da renda média" : "—"} />
        <Tile label="Fatia de Metas (15% da renda)" value={targets != null ? money(targets) : "—"} detail="sugestão do AUVP para objetivos de curto e médio prazo" />
        <Tile label="Sobra do orçamento" value={med.sobra != null ? money(med.sobra) : "—"} detail="renda média menos despesas médias" />
      </Tiles>
      <div className="table-wrap" style={{ marginTop: 12 }}><table className="w-table">
        <thead><tr><th>Prazo</th><th>Quando</th><th>Aporte mensal</th><th>% da renda</th></tr></thead>
        <tbody>{terms.map(({ p, a }) => (
          <tr key={p}><td>{formatTerm(p)}</td><td>{monthYear(p)}</td><td><b>{money(a)}</b></td><td>{a != null && med.renda ? brl(a / med.renda * 100, 1) + "%" : "—"}</td></tr>
        ))}</tbody>
      </table></div>
      <div className="status">{movementItem}</div>
    </div>
  );
}
