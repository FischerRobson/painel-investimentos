import { useState } from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, useLocation, useParams } from "react-router";
import type { ChartConfiguration } from "chart.js";
import { usePageTitle } from "../../lib/usePageTitle";
import { apiFetch, getJson, errorText } from "../../lib/api";
import { usePortfolio } from "../../lib/portfolio";
import { isoBR, usePositionDates, useHistory, type DayPositionsData } from "../../lib/marketData";
import { api, AREAS, VALID_MONTH, shortMonth, reference, addMonthsTo, monthTitle, totalsOf, areaValues, type Month, type Targets, type MonthSummary } from "../../lib/budget";
import { big, brl, money, pct, signCls, signedMoney } from "../../lib/format";
import { css, gridOpts, tickOpts, tooltipOpts } from "../../lib/charts";
import { DEMO } from "../../lib/store";
import {
  contributions, daysBetween, cdiFactor, investedInMonth, COMPARISON_MONTHS, netWorthBridge, monthSavings,
  type Contribution, type MonthSnapshot, type BudgetMonthData, type Bridge, type Savings, type Dividend, type FixedIncomeHolding,
} from "../../engine";
import { PortfolioError } from "../../components/PortfolioError";
import type { HealthPrefs } from "../../lib/health";
import { RowsSkeleton, PanelSkeleton } from "../../components/Skeletons";
import { ChartBox } from "../../components/ui/ChartBox";
import { Table } from "../../components/ui/Table";
import { Tile, Tiles } from "../../components/ui/Tiles";
import { Legend } from "../../components/Fields";
import { todayIso } from "../../lib/todayIso";
import { PanelHeader } from "../../components/ui/PanelHeader";

const areaName = (id: string) => AREAS.find(a => a.id === id)?.name ?? id;
// share of a sum: always signed, zero included
const installment = (v: number) => (v <= -0.005 ? "− " : "+ ") + money(Math.abs(v));
const percentValue = (v: number) => brl(v, 1) + "%";
const RECENT_MONTHS = 12;

async function fetchBudget(month: string): Promise<{ summaries: BudgetMonthData[]; targets: Targets; data: Month }> {
  const [r, targets, payload] = await Promise.all([
    getJson<BudgetMonthData[]>(`/api/budget/summary?to=${month}&months=${COMPARISON_MONTHS + 1}`),
    getJson<Targets>("/api/budget/settings"),
    api.readMonth(month),
  ]);
  return { summaries: r, targets, data: payload };
}

// Old URL (/fechamento#YYYY-MM): redirects to the month inside the Budget. Without a month, opens the last closed month.
export function LegacyClosingRedirect() {
  const { hash } = useLocation();
  const currentMonth = todayIso().slice(0, 7);
  const requested = hash.slice(1);
  const month = VALID_MONTH.test(requested) && requested <= currentMonth ? requested : addMonthsTo(currentMonth, -1);
  return <Navigate to={`/orcamento/${month}/fechamento`} replace />;
}

export function MonthlyClosing() {
  usePageTitle("Fechamento do mês");
  const { mes: month = "" } = useParams();
  const today = todayIso(), currentMonth = today.slice(0, 7);
  const portfolio = usePortfolio();
  const hist = useHistory();
  const qc = useQueryClient();
  const [recalculating, setRecalculating] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  if (!VALID_MONTH.test(month) || month > currentMonth) return <Navigate to="/orcamento" replace />;
  const snapshots = (hist.data ?? {}) as unknown as Record<string, MonthSnapshot>;
  const partial = month === currentMonth;

  const reprocess = async () => {
    if (!confirm(`Recalcular as posições com as operações lançadas? Só o que as operações mudaram é recalculado, a partir de ${monthTitle(month)}.`)) return;
    setRecalculating(true);
    setResult(null);
    try {
      const r = await apiFetch(`/api/positions/reprocess?from=${month}-01`, { method: "POST" });
      if (!r.ok) throw new Error(await errorText(r));
      const s = (await r.json()) as { days: number; changed: number };
      setResult({ ok: true, text: s.days === 0 ? "Não há posições salvas a partir deste mês." : s.changed
        ? `${s.changed} de ${s.days} dias recalculados.` : `Nenhum dos ${s.days} dias mudou.` });
      await Promise.all([qc.invalidateQueries({ queryKey: ["historico"] }), qc.invalidateQueries({ queryKey: ["positions"] })]);
    } catch (e) {
      setResult({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setRecalculating(false);
    }
  };

  if (portfolio.error) return <PortfolioError message={portfolio.error} />;
  if (!portfolio.doc) return <><PanelSkeleton tiles={4} chart text="Montando o fechamento…" /><PanelSkeleton tiles={0} rows={5} /></>;

  return <>
    <div className="panel">
      <PanelHeader title={<>Fechamento de {monthTitle(month)}</>}
        description={<>O que aconteceu com o seu dinheiro: o que veio de aporte, o que veio dos investimentos e para onde foi a renda.{partial && " Este mês ainda não terminou: os números são parciais."} <Link to={`/orcamento#${month}`}>Voltar ao Orçamento</Link></>} />
      <div className="status" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
        <span>Lançou operações com data deste mês? Reprocesse as posições para o fechamento e os dias seguintes refletirem elas.</span>
        <button type="button" onClick={() => void reprocess()} disabled={recalculating || DEMO}
          title={DEMO ? "Indisponível no modo demonstração" : undefined}>{recalculating ? "Recalculando…" : "Reprocessar posições"}</button>
        {result && <span className={result.ok ? "" : "down"} role="status">{result.text}</span>}
      </div>
    </div>
    <ClosingContent key={month} month={month} snapshots={snapshots} historyFailed={hist.isError} today={today} />
  </>;
}

function ClosingContent({ month, snapshots, historyFailed, today }: { month: string; snapshots: Record<string, MonthSnapshot>; historyFailed: boolean; today: string }) {
  const doc = usePortfolio().doc!;
  const trades = doc.operacoes ?? [], dividends = doc.proventos ?? [], fixedIncome = (doc.rendaFixa ?? []) as FixedIncomeHolding[];
  const partial = month === today.slice(0, 7);
  const bridge = netWorthBridge({ snapshots, month, trades, dividends, fixedIncome });

  const budget = useQuery({ queryKey: ["fechamento-orcamento", month], queryFn: () => fetchBudget(month), retry: false, staleTime: 0 });
  const series = useQuery({
    queryKey: ["fechamento-serie", month], retry: false, staleTime: 0,
    queryFn: async () => (await getJson<BudgetMonthData[]>(`/api/budget/summary?to=${month}&months=${RECENT_MONTHS}`)).sort((a, b) => a.month.localeCompare(b.month)),
  });
  const cdi = useQuery({
    queryKey: ["fechamento-cdi", bridge?.start, bridge?.end], enabled: !!bridge && bridge.twr != null, retry: false, staleTime: Infinity,
    queryFn: async () => {
      const j = await getJson<{ cdi?: [string, number][] }>(`/api/rates?from=${bridge!.start}`);
      return j.cdi?.length ? (cdiFactor(j.cdi, bridge!.start, bridge!.end) - 1) * 100 : null;
    },
  });

  const savings = budget.data ? monthSavings(budget.data.summaries, month) : null;
  const hasBudget = !!savings && (savings.income > 0 || savings.spending > 0);
  const ofMonth = dividends.filter(p => p.data.startsWith(month));
  const health = ((doc.preferencias?.saude ?? {}) as Partial<HealthPrefs>).hist ?? {};
  const highlights = buildHighlights({ bridge, cdi: cdi.data ?? null, savings: hasBudget ? savings : null, budget: budget.data, month, partial, fixedIncome, today,
    health: health[month]?.geral ?? null, healthBefore: health[addMonthsTo(month, -1)]?.geral ?? null });

  // The 12 months ending in `month`: each source's share of the wealth change (months without snapshots or trades are left out)
  const months = Array.from({ length: RECENT_MONTHS }, (_, i) => addMonthsTo(month, i - RECENT_MONTHS + 1));
  const monthlyNetWorth = months.map(m => netWorthBridge({ snapshots, month: m, trades, dividends, fixedIncome }));

  return <>
    {highlights.length > 0 && <div className="panel">
      <h2>Destaques</h2>
      <ul className="saude-lista">{highlights.map(d => <li key={d.id}><b>{d.title}</b> <span className="muted">{d.detail}</span>{d.link && <> <Link to={d.link.to}>{d.link.text}</Link></>}</li>)}</ul>
    </div>}

    <div className="panel">
      <h2>Patrimônio investido</h2>
      {historyFailed ? <div className="status down">Não consegui o histórico do patrimônio agora.</div>
        : !bridge ? <div className="hint" style={{ margin: 0 }}>Sem fotos suficientes para este mês. O painel tira uma foto dos investimentos às 18h nos dias de pregão, e o fechamento precisa de pelo menos duas.</div>
        : <NetWorthBridgePanel bridge={bridge} cdi={cdi.data ?? null} />}
    </div>

    {!historyFailed && <div className="panel">
      <h2>Aportes, valorização e proventos</h2>
      <div className="hint" style={{ margin: 0 }}>Cada mês dos últimos 12. Barras acima de zero somam o patrimônio; abaixo, tiram dele. Meses sem fotos ou sem operações ficam de fora.</div>
      {monthlyNetWorth.every(p => !p?.separable) ? <div className="status">Sem operações lançadas nestes meses: não dá para separar aporte de rendimento.</div> : <>
        <Legend items={[["Aportes líquidos", "var(--s1)"], ["Valorização", "var(--good)"], ["Proventos", "var(--s3)"]]} />
        <ChartBox label={"Aportes, valorização e proventos dos últimos 12 meses"}
            deps={[JSON.stringify(months.map((m, i) => [m, monthlyNetWorth[i]?.contributions, monthlyNetWorth[i]?.withdrawals, monthlyNetWorth[i]?.appreciation, monthlyNetWorth[i]?.dividends]))]}
            config={() => netWorthChartConfig(months, monthlyNetWorth)} />
      </>}
    </div>}

    {bridge && <ResultDrivers start={bridge.start} end={bridge.end} snapshotCount={bridge.dates.length} />}

    <div className="panel">
      <h2>Renda e gastos</h2>
      {budget.isPending ? <RowsSkeleton n={4} text="Lendo o orçamento…" />
        : budget.isError ? <div className="status down">Não consegui ler o orçamento agora.</div>
        : !hasBudget ? <div className="hint" style={{ margin: 0 }}>Sem lançamentos neste mês. <Link to={`/orcamento#${month}`}>Abrir o Orçamento</Link></div>
        : <IncomeAndSpending bridge={savings!} invested={investedInMonth(trades, month)} hasTrades={trades.length > 0} data={budget.data.data} month={month} partial={partial} />}
    </div>

    {series.data && series.data.some(s => s.income > 0 || s.expenses > 0) && <div className="panel">
      <h2>Entradas e saídas, 12 meses</h2>
      <Legend items={[["Entradas", "var(--s3)"], ["Saídas", "var(--s2)"]]} />
      <ChartBox label="Entradas e saídas dos últimos 12 meses"
          deps={[JSON.stringify(series.data)]} config={() => cashInOutChartConfig(series.data!)} />
    </div>}

    <div className="panel">
      <h2>Proventos recebidos</h2>
      <MonthDividends dividends={ofMonth} />
    </div>
  </>;
}

const bar = (label: string, values: (number | null)[], color: string) => ({
  label, data: values, backgroundColor: css(color), borderRadius: 3, maxBarThickness: 18,
});

// Net contributions, price change and dividends stacked by month (a negative price change goes below zero)
function netWorthChartConfig(months: string[], bridges: (Bridge | null)[]): ChartConfiguration<"bar"> {
  const sep = bridges.map(p => p?.separable ? p : null);
  return {
    type: "bar",
    data: {
      labels: months.map(shortMonth),
      datasets: [
        bar("Aportes líquidos", sep.map(p => p ? p.contributions - p.withdrawals : null), "--s1"),
        bar("Valorização", sep.map(p => p ? p.appreciation : null), "--good"),
        bar("Proventos", sep.map(p => p ? p.dividends : null), "--s3"),
      ],
    },
    options: {
      maintainAspectRatio: false, animation: false,
      plugins: { legend: { display: false }, tooltip: { ...tooltipOpts(), callbacks: { label: i => `${i.dataset.label}: ${signedMoney(i.parsed.y ?? 0)}` } } },
      scales: {
        x: { stacked: true, grid: { display: false }, border: { color: css("--border") }, ticks: { ...tickOpts(), maxRotation: 0, autoSkip: true } },
        y: { stacked: true, grid: gridOpts(), border: { display: false }, ticks: { ...tickOpts(), maxTicksLimit: 5, callback: v => big(Number(v)) } },
      },
    },
  };
}

function cashInOutChartConfig(series: BudgetMonthData[]): ChartConfiguration<"bar"> {
  return {
    type: "bar",
    data: { labels: series.map(s => shortMonth(s.month)), datasets: [bar("Entradas", series.map(s => s.income), "--s3"), bar("Saídas", series.map(s => s.expenses), "--s2")] },
    options: {
      maintainAspectRatio: false, animation: false,
      plugins: { legend: { display: false }, tooltip: { ...tooltipOpts(), callbacks: { label: i => `${i.dataset.label}: ${money(i.parsed.y ?? 0)}` } } },
      scales: {
        x: { grid: { display: false }, border: { color: css("--border") }, ticks: { ...tickOpts(), maxRotation: 0, autoSkip: true } },
        y: { grid: gridOpts(), border: { display: false }, beginAtZero: true, ticks: { ...tickOpts(), maxTicksLimit: 5, callback: v => big(Number(v)) } },
      },
    },
  };
}

function NetWorthBridgePanel({ bridge: p, cdi }: { bridge: Bridge; cdi: number | null }) {
  const variation = p.endValue - p.startValue, netValue = p.contributions - p.withdrawals;
  const bars = [
    { name: "Aportes líquidos", value: netValue, detail: `aportes ${money(p.contributions)} − retiradas ${money(p.withdrawals)}`, color: "var(--s1)" },
    { name: "Valorização", value: p.appreciation, detail: "variação de preços e juros, já descontados aportes e retiradas", color: p.appreciation >= 0 ? "var(--good)" : "var(--bad)" },
    { name: "Proventos", value: p.dividends, detail: "recebidos em dinheiro: não estão no valor final", color: "var(--s3)" },
  ];
  const scale = Math.max(...bars.map(b => Math.abs(b.value)), 1);
  const hasNegative = bars.some(b => b.value < 0);
  return <>
    <Tiles>
      <Tile label={isoBR(p.start)} value={money(p.startValue)} detail={p.startsInMonth ? "primeiro registro do mês" : "início"} />
      <Tile label={isoBR(p.end)} value={money(p.endValue)} detail={<><span className={signCls(variation)}>{signedMoney(variation)}</span> no período</>} />
      {p.separable && <Tile label="Os investimentos renderam" value={signedMoney(p.yieldValue)} tone={signCls(p.yieldValue)} detail="valorização + proventos" />}
      {p.twr != null && <Tile label="Rentabilidade sem aportes" value={pct(p.twr)} tone={signCls(p.twr)} detail={cdi != null ? `CDI no período: ${pct(cdi)}${cdi > 0 ? ` (${brl(p.twr / cdi * 100, 0)}% do CDI)` : ""}` : "sem o CDI agora"} />}
    </Tiles>
    {!p.separable ? <div className="hint">Sem operações lançadas não dá para separar o que foi aporte do que foi rendimento. <Link to="/operacoes">Lançar operações</Link></div> : <>
      <h3>O que mudou</h3>
      <div className={"f-barras" + (hasNegative ? " com-negativo" : "")}>
        {bars.map(b => (
          <div key={b.name} className="f-linha" title={b.detail}>
            <span className="f-nome">{b.name}</span>
            <span className="f-trilho" aria-hidden>{Math.abs(b.value) >= 0.005 && <i className={b.value < 0 ? "neg" : ""} style={{ width: `${Math.abs(b.value) / scale * (hasNegative ? 50 : 100)}%`, background: b.color }} />}</span>
            <span className="f-valor">{signedMoney(b.value)}</span>
            <span className="f-detalhe">{b.detail}</span>
          </div>
        ))}
      </div>
      <div className="status">Conta: {money(p.startValue)} {installment(netValue)} de aportes líquidos {installment(p.appreciation)} de valorização = {money(p.endValue)}. Bens ficam de fora.</div>
    </>}
    {p.alerts.map(a => <div key={a} className="status" role="status">⚠ {a}</div>)}
  </>;
}

function Contributions({ contributions: c, withData, total }: { contributions: { gains: Contribution[]; losses: Contribution[] }; withData: number; total: number }) {
  const list = (title: string, items: Contribution[], empty: string) => (
    <div>
      <h3>{title}</h3>
      {!items.length ? <div className="status">{empty}</div> : <table className="w-table"><tbody>{items.map(i => (
        <tr key={i.key}><td className="txt-sm"><span className="tk">{i.asset}</span></td><td className={signCls(i.pnl)}>{signedMoney(i.pnl)}</td></tr>
      ))}</tbody></table>}
    </div>
  );
  return <>
    <div className="f-duas">{list("Maiores ganhos", c.gains, "Nenhum ativo subiu.")}{list("Maiores perdas", c.losses, "Nenhum ativo caiu.")}</div>
    <div className="status">Soma da variação diária de preço de cada ativo (compras, vendas e proventos não entram){withData < total ? `. Há posições de ${withData} dos ${total} dias do período, então a soma é parcial` : ""}.</div>
  </>;
}

function IncomeAndSpending({ bridge: p, invested: investedAmount, hasTrades, data: payload, month, partial }: {
  bridge: Savings; invested: number; hasTrades: boolean; data: Month; month: string; partial: boolean;
}) {
  const largest = [...payload.expenses].sort((a, b) => b.amount - a.amount).slice(0, 5);
  const ratesData = p.series.filter(s => s.rate != null);
  const scale = Math.max(...ratesData.map(s => Math.abs(s.rate!)), 1);
  const anyNegative = ratesData.some(s => s.rate! < 0);
  return <>
    <Tiles>
      <Tile label="Entradas" value={money(p.income)} />
      <Tile label="Saídas" value={money(p.spending)} detail={p.comparisonData ? `média anterior: ${money(p.comparisonData.spending)}` : "sem meses anteriores para comparar"} />
      <Tile label={<>Poupança{partial ? " até agora" : ""}</>} value={p.rate != null ? percentValue(p.rate) : "—"} tone={signCls(p.leftover)} detail={<>{signedMoney(p.leftover)}{p.comparisonData?.rate != null ? ` · média anterior: ${percentValue(p.comparisonData.rate)}` : ""}</>} />
      {hasTrades && <Tile label="Investido no mês" value={signedMoney(investedAmount)} detail="compras e aplicações menos vendas e resgates" />}
    </Tiles>
    {ratesData.length > 1 && <>
      <h3>Taxa de poupança</h3>
      <div className={"f-barras" + (anyNegative ? " com-negativo" : "")}>
        {ratesData.map(s => (
          <div key={s.month} className="f-linha curta">
            <span className="f-nome">{s.month === month ? <b>{shortMonth(s.month)}</b> : shortMonth(s.month)}</span>
            <span className="f-trilho" aria-hidden><i className={s.rate! < 0 ? "neg" : ""} style={{ width: `${Math.abs(s.rate!) / scale * (anyNegative ? 50 : 100)}%`, background: s.rate! < 0 ? "var(--bad)" : "var(--s1)", opacity: s.month === month ? 1 : .55 }} /></span>
            <span className="f-valor">{percentValue(s.rate!)}</span>
          </div>
        ))}
      </div>
    </>}
    <div className="f-duas">
      <div>
        <h3>Gastos por área</h3>
        <Table>
          <thead><tr><th className="txt-sm">Área</th><th>No mês</th><th>Média anterior</th></tr></thead>
          <tbody>{p.areas.map(a => (
            <tr key={a.area}><td className="txt-sm">{areaName(a.area)}</td><td className={a.above ? "down" : ""}><b>{money(a.spent)}</b>{a.above && <span className="sr-only"> acima da média</span>}{a.above && " ▲"}</td><td>{money(a.average)}</td></tr>
          ))}</tbody>
        </Table>
      </div>
      <div>
        <h3>Maiores gastos</h3>
        {!largest.length ? <div className="status">Nenhuma saída lançada.</div> : <Table><tbody>{largest.map(e => (
          <tr key={e.id}><td className="txt-sm">{e.description}{e.installment && <span className="muted"> {e.installment}</span>}</td><td>{money(e.amount)}</td></tr>
        ))}</tbody></Table>}
      </div>
    </div>
    <div className="status">A média usa até {COMPARISON_MONTHS} meses anteriores com lançamentos{p.comparisonData ? ` (aqui, ${p.comparisonData.months})` : ""}. ▲ marca área pelo menos 20% e R$ 100 acima dela. O que é pago com VR fica de fora. <Link to={`/orcamento#${month}`}>Abrir o Orçamento deste mês</Link></div>
  </>;
}

function MonthDividends({ dividends }: { dividends: Dividend[] }) {
  if (!dividends.length) return <div className="hint" style={{ margin: 0 }}>Nenhum provento lançado neste mês. <Link to="/operacoes">Lançar em Operações</Link></div>;
  const byAsset = new Map<string, number>();
  for (const p of dividends) byAsset.set(p.ativo, (byAsset.get(p.ativo) ?? 0) + p.valor);
  const total = dividends.reduce((s, p) => s + p.valor, 0);
  return <>
    <Table><tbody>{[...byAsset].sort((a, b) => b[1] - a[1]).map(([asset, v]) => (
      <tr key={asset}><td className="txt-sm"><span className="tk">{asset}</span></td><td>{money(v)}</td></tr>
    ))}</tbody><tfoot><tr><th className="txt-sm">Total do mês</th><th>{money(total)}</th></tr></tfoot></Table>
  </>;
}

type Highlight = { id: string; title: string; detail: string; link?: { to: string; text: string } };

function buildHighlights({ bridge, cdi, savings, budget, month, partial, fixedIncome, today, health, healthBefore }: {
  bridge: Bridge | null; cdi: number | null; savings: Savings | null; budget?: { summaries: BudgetMonthData[]; targets: Targets; data: Month };
  month: string; partial: boolean; fixedIncome: FixedIncomeHolding[]; today: string; health: number | null; healthBefore: number | null;
}): Highlight[] {
  const out: Highlight[] = [];
  if (bridge?.separable) {
    const netValue = bridge.contributions - bridge.withdrawals, variation = bridge.endValue - bridge.startValue;
    if (variation > 0 && netValue > 0 && bridge.appreciation > 0) {
      out.push({ id: "origem", title: `De cada R$ 100 que o patrimônio cresceu, R$ ${Math.round(netValue / variation * 100)} vieram de aporte.`, detail: `O resto, ${money(bridge.appreciation)}, veio da valorização.` });
    } else if (variation > 0 && bridge.appreciation <= 0) {
      out.push({ id: "origem", title: "O patrimônio cresceu só com aporte.", detail: `Os preços tiraram ${money(Math.abs(bridge.appreciation))} no período.` });
    }
    if (bridge.twr != null && cdi != null) {
      const diff = bridge.twr - cdi;
      out.push({ id: "cdi", title: Math.abs(diff) < 0.05 ? "A carteira empatou com o CDI." : `A carteira ficou ${brl(Math.abs(diff), 2)} p.p. ${diff > 0 ? "acima" : "abaixo"} do CDI.`,
        detail: `${pct(bridge.twr)} contra ${pct(cdi)}, de ${isoBR(bridge.start)} a ${isoBR(bridge.end)}. Um mês só diz pouco sobre a carteira.` });
    }
  }
  if (savings?.rate != null) {
    const average = savings.comparisonData?.rate;
    // the month in progress will still change: no comparison with closed months
    if (!partial && average != null && Math.abs(savings.rate - average) >= 1) {
      out.push({ id: "poupanca", title: `Você poupou ${percentValue(savings.rate)} da renda, ${savings.rate > average ? "acima" : "abaixo"} da sua média de ${percentValue(average)}.`, detail: `${savings.leftover >= 0 ? "Sobraram" : "Faltaram"} ${money(Math.abs(savings.leftover))}.` });
    }
    const above = savings.areas.filter(a => a.above);
    if (above.length) out.push({ id: "areas", title: `Gastos acima do padrão: ${above.map(a => areaName(a.area)).join(", ")}.`,
      detail: above.map(a => `${areaName(a.area)}: ${money(a.spent)} contra média de ${money(a.average)}`).join("; ") + "." });
  }
  if (savings && budget) {
    const t = totalsOf(budget.data);
    const ref = reference(t, budget.targets, budget.summaries as MonthSummary[], month);
    const overBudget = ref.income > 0 ? areaValues(t, ref, budget.targets).filter(v => !v.area.automatic && v.goal > 0 && v.spent > v.goal) : [];
    if (overBudget.length) out.push({ id: "metas", title: `Passou da meta do orçamento: ${overBudget.map(v => v.area.name).join(", ")}.`,
      detail: overBudget.map(v => `${money(v.spent - v.goal)} acima em ${v.area.name}`).join("; ") + ".", link: { to: `/orcamento#${month}`, text: "Ver orçamento" } });
  }
  if (health != null) out.push({ id: "saude", title: `Nota de saúde da carteira: ${health}${healthBefore != null && healthBefore !== health ? ` (era ${healthBefore} no mês anterior)` : ""}.`,
    detail: "É a última nota registrada no mês.", link: { to: "/saude", text: "Ver saúde" } });
  // Maturities look ahead from today, so they only show in the two most recent months
  if (month >= addMonthsTo(today.slice(0, 7), -1)) {
    const maturing = fixedIncome.filter(t => t.venc && t.venc >= today && daysBetween(today, t.venc) <= 90).sort((a, b) => a.venc!.localeCompare(b.venc!));
    if (maturing.length) out.push({ id: "vencimentos", title: `${maturing.length === 1 ? "Um título vence" : `${maturing.length} títulos vencem`} nos próximos 90 dias.`,
      detail: maturing.map(t => `${t.nome} em ${isoBR(t.venc)}`).join("; ") + "." });
  }
  return out;
}

// Each asset's share of the month's result, summed from the daily position files between the first and last snapshot
function ResultDrivers({ start, end, snapshotCount }: { start: string; end: string; snapshotCount: number }) {
  const positionDates = usePositionDates();
  const days = (positionDates.data ?? []).filter(d => d > start && d <= end);
  const positions = useQueries({
    queries: days.map(d => ({ queryKey: ["positions", d], retry: false, staleTime: Infinity, queryFn: () => getJson<DayPositionsData>(`/api/positions/${d}`) })),
  });
  const loaded = positions.flatMap(p => p.data ? [p.data] : []);
  const ready = !positionDates.isPending && positions.every(p => !p.isPending);
  return (
    <div className="panel">
      <h2>Quem puxou o resultado</h2>
      {!ready ? <RowsSkeleton n={5} text="Somando as posições de cada dia…" />
        : !loaded.length ? <div className="hint" style={{ margin: 0 }}>Não há posições por ativo salvas neste período.</div>
        : <Contributions contributions={contributions(loaded)} withData={loaded.length} total={snapshotCount - 1} />}
    </div>
  );
}
