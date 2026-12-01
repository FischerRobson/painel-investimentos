import { useState } from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, useLocation, useParams } from "react-router";
import type { ChartConfiguration } from "chart.js";
import { usePageTitle } from "../../lib/usePageTitle";
import { apiFetch, getJson, errorText } from "../../lib/api";
import { usePortfolio } from "../../lib/carteira";
import { isoBR, usePositionDates, useHistory, type DayPositionsData } from "../../lib/dados";
import { api, AREAS, VALID_MONTH, shortMonth, reference, addMonthsTo, monthTitle, totalsOf, areaValues, type Month, type Targets, type MonthSummary } from "../../lib/orcamento";
import { big, brl, money, pct, signCls, signedMoney } from "../../lib/formato";
import { css, gridOpts, tickOpts, tooltipOpts } from "../../lib/graficos";
import { DEMO } from "../../lib/store";
import {
  contributions, daysBetween, cdiFactor, investedInMonth, COMPARISON_MONTHS, netWorthBridge, monthSavings,
  type Contribution, type MonthSnapshot, type BudgetMonthData, type Bridge, type Savings, type Dividend, type FixedIncomeHolding,
} from "../../motor";
import { PortfolioError } from "../../components/PortfolioError";
import type { HealthPrefs } from "../../lib/saude";
import { RowsSkeleton, PanelSkeleton } from "../../components/Skeletons";
import { ChartBox } from "../../components/ui/ChartBox";
import { Table } from "../../components/ui/Table";
import { Tile, Tiles } from "../../components/ui/Tiles";
import { Legend } from "../../components/Fields";
import { todayIso } from "../../lib/todayIso";

const areaName = (id: string) => AREAS.find(a => a.id === id)?.name ?? id;
// parcela de uma soma: sempre com o sinal, inclusive no zero
const installment = (v: number) => (v <= -0.005 ? "− " : "+ ") + money(Math.abs(v));
const percentValue = (v: number) => brl(v, 1) + "%";
const RECENT_MONTHS = 12;

async function fetchBudget(month: string): Promise<{ resumos: BudgetMonthData[]; metas: Targets; dados: Month }> {
  const [r, targets, payload] = await Promise.all([
    getJson<BudgetMonthData[]>(`/api/budget/summary?to=${month}&months=${COMPARISON_MONTHS + 1}`),
    getJson<Targets>("/api/budget/settings"),
    api.lerMes(month),
  ]);
  return { resumos: r, metas: targets, dados: payload };
}

// Endereço antigo (/fechamento#AAAA-MM): leva para o mês dentro do Orçamento. Sem mês, abre o último mês fechado.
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
  const [result, setResult] = useState<{ ok: boolean; texto: string } | null>(null);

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
      setResult({ ok: true, texto: s.days === 0 ? "Não há posições salvas a partir deste mês." : s.changed
        ? `${s.changed} de ${s.days} dias recalculados.` : `Nenhum dos ${s.days} dias mudou.` });
      await Promise.all([qc.invalidateQueries({ queryKey: ["historico"] }), qc.invalidateQueries({ queryKey: ["positions"] })]);
    } catch (e) {
      setResult({ ok: false, texto: e instanceof Error ? e.message : String(e) });
    } finally {
      setRecalculating(false);
    }
  };

  if (portfolio.erro) return <PortfolioError msg={portfolio.erro} />;
  if (!portfolio.doc) return <><PanelSkeleton tiles={4} grafico texto="Montando o fechamento…" /><PanelSkeleton tiles={0} linhas={5} /></>;

  return <>
    <div className="panel">
      <div className="w-head">
        <div><h2>Fechamento de {monthTitle(month)}</h2>
          <div className="hint" style={{ margin: 0 }}>O que aconteceu com o seu dinheiro: o que veio de aporte, o que veio dos investimentos e para onde foi a renda.{partial && " Este mês ainda não terminou: os números são parciais."} <Link to={`/orcamento#${month}`}>Voltar ao Orçamento</Link></div></div>
      </div>
      <div className="status" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
        <span>Lançou operações com data deste mês? Reprocesse as posições para o fechamento e os dias seguintes refletirem elas.</span>
        <button type="button" onClick={() => void reprocess()} disabled={recalculating || DEMO}
          title={DEMO ? "Indisponível no modo demonstração" : undefined}>{recalculating ? "Recalculando…" : "Reprocessar posições"}</button>
        {result && <span className={result.ok ? "" : "down"} role="status">{result.texto}</span>}
      </div>
    </div>
    <ClosingContent key={month} mes={month} fotos={snapshots} historicoFalhou={hist.isError} hoje={today} />
  </>;
}

function ClosingContent({ mes: month, fotos: snapshots, historicoFalhou: historyFailed, hoje: today }: { mes: string; fotos: Record<string, MonthSnapshot>; historicoFalhou: boolean; hoje: string }) {
  const doc = usePortfolio().doc!;
  const trades = doc.operacoes ?? [], dividends = doc.proventos ?? [], fixedIncome = (doc.rendaFixa ?? []) as FixedIncomeHolding[];
  const partial = month === today.slice(0, 7);
  const bridge = netWorthBridge({ fotos: snapshots, mes: month, operacoes: trades, proventos: dividends, rendaFixa: fixedIncome });

  const budget = useQuery({ queryKey: ["fechamento-orcamento", month], queryFn: () => fetchBudget(month), retry: false, staleTime: 0 });
  const series = useQuery({
    queryKey: ["fechamento-serie", month], retry: false, staleTime: 0,
    queryFn: async () => (await getJson<BudgetMonthData[]>(`/api/budget/summary?to=${month}&months=${RECENT_MONTHS}`)).sort((a, b) => a.month.localeCompare(b.month)),
  });
  const cdi = useQuery({
    queryKey: ["fechamento-cdi", bridge?.inicio, bridge?.fim], enabled: !!bridge && bridge.twr != null, retry: false, staleTime: Infinity,
    queryFn: async () => {
      const j = await getJson<{ cdi?: [string, number][] }>(`/api/rates?from=${bridge!.inicio}`);
      return j.cdi?.length ? (cdiFactor(j.cdi, bridge!.inicio, bridge!.fim) - 1) * 100 : null;
    },
  });
  const positionDates = usePositionDates();
  const days = bridge ? (positionDates.data ?? []).filter(d => d > bridge.inicio && d <= bridge.fim) : [];
  const positions = useQueries({
    queries: days.map(d => ({ queryKey: ["positions", d], retry: false, staleTime: Infinity, queryFn: () => getJson<DayPositionsData>(`/api/positions/${d}`) })),
  });
  const loadedItems = positions.flatMap(p => p.data ? [p.data] : []);
  const readyPositions = !positionDates.isPending && positions.every(p => !p.isPending);

  const savings = budget.data ? monthSavings(budget.data.resumos, month) : null;
  const hasBudget = !!savings && (savings.renda > 0 || savings.despesas > 0);
  const ofMonth = dividends.filter(p => p.data.startsWith(month));
  const health = ((doc.preferencias?.saude ?? {}) as Partial<HealthPrefs>).hist ?? {};
  const highlights = buildHighlights({ ponte: bridge, cdi: cdi.data ?? null, poupanca: hasBudget ? savings : null, orc: budget.data, mes: month, parcial: partial, rendaFixa: fixedIncome, hoje: today,
    saude: health[month]?.geral ?? null, saudeAntes: health[addMonthsTo(month, -1)]?.geral ?? null });

  // Os 12 meses terminando em `mes`: a parte de cada origem do patrimônio (meses sem fotos ou sem operações ficam de fora)
  const months = Array.from({ length: RECENT_MONTHS }, (_, i) => addMonthsTo(month, i - RECENT_MONTHS + 1));
  const monthlyNetWorth = months.map(m => netWorthBridge({ fotos: snapshots, mes: m, operacoes: trades, proventos: dividends, rendaFixa: fixedIncome }));

  return <>
    {highlights.length > 0 && <div className="panel">
      <h2>Destaques</h2>
      <ul className="saude-lista">{highlights.map(d => <li key={d.id}><b>{d.titulo}</b> <span className="muted">{d.detalhe}</span>{d.link && <> <Link to={d.link.para}>{d.link.texto}</Link></>}</li>)}</ul>
    </div>}

    <div className="panel">
      <h2>Patrimônio investido</h2>
      {historyFailed ? <div className="status down">Não consegui o histórico do patrimônio agora.</div>
        : !bridge ? <div className="hint" style={{ margin: 0 }}>Sem fotos suficientes para este mês. O painel tira uma foto dos investimentos às 18h nos dias de pregão, e o fechamento precisa de pelo menos duas.</div>
        : <NetWorthBridgePanel p={bridge} cdi={cdi.data ?? null} />}
    </div>

    {!historyFailed && <div className="panel">
      <h2>Aportes, valorização e proventos</h2>
      <div className="hint" style={{ margin: 0 }}>Cada mês dos últimos 12. Barras acima de zero somam o patrimônio; abaixo, tiram dele. Meses sem fotos ou sem operações ficam de fora.</div>
      {monthlyNetWorth.every(p => !p?.separavel) ? <div className="status">Sem operações lançadas nestes meses: não dá para separar aporte de rendimento.</div> : <>
        <Legend itens={[["Aportes líquidos", "var(--s1)"], ["Valorização", "var(--good)"], ["Proventos", "var(--s3)"]]} />
        <ChartBox rotulo={"Aportes, valorização e proventos dos últimos 12 meses"}
            deps={[JSON.stringify(months.map((m, i) => [m, monthlyNetWorth[i]?.aportes, monthlyNetWorth[i]?.retiradas, monthlyNetWorth[i]?.valorizacao, monthlyNetWorth[i]?.proventos]))]}
            config={() => netWorthChartConfig(months, monthlyNetWorth)} />
      </>}
    </div>}

    {bridge && <div className="panel">
      <h2>Quem puxou o resultado</h2>
      {!readyPositions ? <RowsSkeleton n={5} texto="Somando as posições de cada dia…" />
        : !loadedItems.length ? <div className="hint" style={{ margin: 0 }}>Não há posições por ativo salvas neste período.</div>
        : <Contributions c={contributions(loadedItems)} comDados={loadedItems.length} total={bridge.datas.length - 1} />}
    </div>}

    <div className="panel">
      <h2>Renda e gastos</h2>
      {budget.isPending ? <RowsSkeleton n={4} texto="Lendo o orçamento…" />
        : budget.isError ? <div className="status down">Não consegui ler o orçamento agora.</div>
        : !hasBudget ? <div className="hint" style={{ margin: 0 }}>Sem lançamentos neste mês. <Link to={`/orcamento#${month}`}>Abrir o Orçamento</Link></div>
        : <IncomeAndSpending p={savings!} investido={investedInMonth(trades, month)} temOperacoes={trades.length > 0} dados={budget.data.dados} mes={month} parcial={partial} />}
    </div>

    {series.data && series.data.some(s => s.income > 0 || s.expenses > 0) && <div className="panel">
      <h2>Entradas e saídas, 12 meses</h2>
      <Legend itens={[["Entradas", "var(--s3)"], ["Saídas", "var(--s2)"]]} />
      <ChartBox rotulo="Entradas e saídas dos últimos 12 meses"
          deps={[JSON.stringify(series.data)]} config={() => cashInOutChartConfig(series.data!)} />
    </div>}

    <div className="panel">
      <h2>Proventos recebidos</h2>
      <MonthDividends proventos={ofMonth} />
    </div>
  </>;
}

const bar = (label: string, values: (number | null)[], color: string) => ({
  label, data: values, backgroundColor: css(color), borderRadius: 3, maxBarThickness: 18,
});

// Aportes líquidos, valorização e proventos empilhados por mês (valorização negativa desce abaixo de zero)
function netWorthChartConfig(months: string[], bridges: (Bridge | null)[]): ChartConfiguration<"bar"> {
  const sep = bridges.map(p => p?.separavel ? p : null);
  return {
    type: "bar",
    data: {
      labels: months.map(shortMonth),
      datasets: [
        bar("Aportes líquidos", sep.map(p => p ? p.aportes - p.retiradas : null), "--s1"),
        bar("Valorização", sep.map(p => p ? p.valorizacao : null), "--good"),
        bar("Proventos", sep.map(p => p ? p.proventos : null), "--s3"),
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

function NetWorthBridgePanel({ p, cdi }: { p: Bridge; cdi: number | null }) {
  const variation = p.valorFim - p.valorInicio, netValue = p.aportes - p.retiradas;
  const bars = [
    { nome: "Aportes líquidos", valor: netValue, detalhe: `aportes ${money(p.aportes)} − retiradas ${money(p.retiradas)}`, cor: "var(--s1)" },
    { nome: "Valorização", valor: p.valorizacao, detalhe: "variação de preços e juros, já descontados aportes e retiradas", cor: p.valorizacao >= 0 ? "var(--good)" : "var(--bad)" },
    { nome: "Proventos", valor: p.proventos, detalhe: "recebidos em dinheiro: não estão no valor final", cor: "var(--s3)" },
  ];
  const scale = Math.max(...bars.map(b => Math.abs(b.valor)), 1);
  const hasNegative = bars.some(b => b.valor < 0);
  return <>
    <Tiles>
      <Tile label={isoBR(p.inicio)} value={money(p.valorInicio)} detail={p.comecaNoMes ? "primeiro registro do mês" : "início"} />
      <Tile label={isoBR(p.fim)} value={money(p.valorFim)} detail={<><span className={signCls(variation)}>{signedMoney(variation)}</span> no período</>} />
      {p.separavel && <Tile label="Os investimentos renderam" value={signedMoney(p.rendimento)} tone={signCls(p.rendimento)} detail="valorização + proventos" />}
      {p.twr != null && <Tile label="Rentabilidade sem aportes" value={pct(p.twr)} tone={signCls(p.twr)} detail={cdi != null ? `CDI no período: ${pct(cdi)}${cdi > 0 ? ` (${brl(p.twr / cdi * 100, 0)}% do CDI)` : ""}` : "sem o CDI agora"} />}
    </Tiles>
    {!p.separavel ? <div className="hint">Sem operações lançadas não dá para separar o que foi aporte do que foi rendimento. <Link to="/operacoes">Lançar operações</Link></div> : <>
      <h3>O que mudou</h3>
      <div className={"f-barras" + (hasNegative ? " com-negativo" : "")}>
        {bars.map(b => (
          <div key={b.nome} className="f-linha" title={b.detalhe}>
            <span className="f-nome">{b.nome}</span>
            <span className="f-trilho" aria-hidden>{Math.abs(b.valor) >= 0.005 && <i className={b.valor < 0 ? "neg" : ""} style={{ width: `${Math.abs(b.valor) / scale * (hasNegative ? 50 : 100)}%`, background: b.cor }} />}</span>
            <span className="f-valor">{signedMoney(b.valor)}</span>
            <span className="f-detalhe">{b.detalhe}</span>
          </div>
        ))}
      </div>
      <div className="status">Conta: {money(p.valorInicio)} {installment(netValue)} de aportes líquidos {installment(p.valorizacao)} de valorização = {money(p.valorFim)}. Bens ficam de fora.</div>
    </>}
    {p.alertas.map(a => <div key={a} className="status" role="status">⚠ {a}</div>)}
  </>;
}

function Contributions({ c, comDados: withData, total }: { c: { altas: Contribution[]; baixas: Contribution[] }; comDados: number; total: number }) {
  const list = (title: string, items: Contribution[], empty: string) => (
    <div>
      <h3>{title}</h3>
      {!items.length ? <div className="status">{empty}</div> : <table className="w-table"><tbody>{items.map(i => (
        <tr key={i.key}><td className="txt-sm"><span className="tk">{i.ativo}</span></td><td className={signCls(i.pnl)}>{signedMoney(i.pnl)}</td></tr>
      ))}</tbody></table>}
    </div>
  );
  return <>
    <div className="f-duas">{list("Maiores ganhos", c.altas, "Nenhum ativo subiu.")}{list("Maiores perdas", c.baixas, "Nenhum ativo caiu.")}</div>
    <div className="status">Soma da variação diária de preço de cada ativo (compras, vendas e proventos não entram){withData < total ? `. Há posições de ${withData} dos ${total} dias do período, então a soma é parcial` : ""}.</div>
  </>;
}

function IncomeAndSpending({ p, investido: investedAmount, temOperacoes: hasTrades, dados: payload, mes: month, parcial: partial }: {
  p: Savings; investido: number; temOperacoes: boolean; dados: Month; mes: string; parcial: boolean;
}) {
  const largest = [...payload.expenses].sort((a, b) => b.amount - a.amount).slice(0, 5);
  const ratesData = p.serie.filter(s => s.taxa != null);
  const scale = Math.max(...ratesData.map(s => Math.abs(s.taxa!)), 1);
  const anyNegative = ratesData.some(s => s.taxa! < 0);
  return <>
    <Tiles>
      <Tile label="Entradas" value={money(p.renda)} />
      <Tile label="Saídas" value={money(p.despesas)} detail={p.comparacao ? `média anterior: ${money(p.comparacao.despesas)}` : "sem meses anteriores para comparar"} />
      <Tile label={<>Poupança{partial ? " até agora" : ""}</>} value={p.taxa != null ? percentValue(p.taxa) : "—"} tone={signCls(p.sobra)} detail={<>{signedMoney(p.sobra)}{p.comparacao?.taxa != null ? ` · média anterior: ${percentValue(p.comparacao.taxa)}` : ""}</>} />
      {hasTrades && <Tile label="Investido no mês" value={signedMoney(investedAmount)} detail="compras e aplicações menos vendas e resgates" />}
    </Tiles>
    {ratesData.length > 1 && <>
      <h3>Taxa de poupança</h3>
      <div className={"f-barras" + (anyNegative ? " com-negativo" : "")}>
        {ratesData.map(s => (
          <div key={s.mes} className="f-linha curta">
            <span className="f-nome">{s.mes === month ? <b>{shortMonth(s.mes)}</b> : shortMonth(s.mes)}</span>
            <span className="f-trilho" aria-hidden><i className={s.taxa! < 0 ? "neg" : ""} style={{ width: `${Math.abs(s.taxa!) / scale * (anyNegative ? 50 : 100)}%`, background: s.taxa! < 0 ? "var(--bad)" : "var(--s1)", opacity: s.mes === month ? 1 : .55 }} /></span>
            <span className="f-valor">{percentValue(s.taxa!)}</span>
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
            <tr key={a.area}><td className="txt-sm">{areaName(a.area)}</td><td className={a.acima ? "down" : ""}><b>{money(a.gasto)}</b>{a.acima && <span className="sr-only"> acima da média</span>}{a.acima && " ▲"}</td><td>{money(a.media)}</td></tr>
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
    <div className="status">A média usa até {COMPARISON_MONTHS} meses anteriores com lançamentos{p.comparacao ? ` (aqui, ${p.comparacao.meses})` : ""}. ▲ marca área pelo menos 20% e R$ 100 acima dela. O que é pago com VR fica de fora. <Link to={`/orcamento#${month}`}>Abrir o Orçamento deste mês</Link></div>
  </>;
}

function MonthDividends({ proventos: dividends }: { proventos: Dividend[] }) {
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

type Highlight = { id: string; titulo: string; detalhe: string; link?: { para: string; texto: string } };

function buildHighlights({ ponte: bridge, cdi, poupanca: savings, orc: budget, mes: month, parcial: partial, rendaFixa: fixedIncome, hoje: today, saude: health, saudeAntes: healthBefore }: {
  ponte: Bridge | null; cdi: number | null; poupanca: Savings | null; orc?: { resumos: BudgetMonthData[]; metas: Targets; dados: Month };
  mes: string; parcial: boolean; rendaFixa: FixedIncomeHolding[]; hoje: string; saude: number | null; saudeAntes: number | null;
}): Highlight[] {
  const out: Highlight[] = [];
  if (bridge?.separavel) {
    const netValue = bridge.aportes - bridge.retiradas, variation = bridge.valorFim - bridge.valorInicio;
    if (variation > 0 && netValue > 0 && bridge.valorizacao > 0) {
      out.push({ id: "origem", titulo: `De cada R$ 100 que o patrimônio cresceu, R$ ${Math.round(netValue / variation * 100)} vieram de aporte.`, detalhe: `O resto, ${money(bridge.valorizacao)}, veio da valorização.` });
    } else if (variation > 0 && bridge.valorizacao <= 0) {
      out.push({ id: "origem", titulo: "O patrimônio cresceu só com aporte.", detalhe: `Os preços tiraram ${money(Math.abs(bridge.valorizacao))} no período.` });
    }
    if (bridge.twr != null && cdi != null) {
      const diff = bridge.twr - cdi;
      out.push({ id: "cdi", titulo: Math.abs(diff) < 0.05 ? "A carteira empatou com o CDI." : `A carteira ficou ${brl(Math.abs(diff), 2)} p.p. ${diff > 0 ? "acima" : "abaixo"} do CDI.`,
        detalhe: `${pct(bridge.twr)} contra ${pct(cdi)}, de ${isoBR(bridge.inicio)} a ${isoBR(bridge.fim)}. Um mês só diz pouco sobre a carteira.` });
    }
  }
  if (savings?.taxa != null) {
    const average = savings.comparacao?.taxa;
    // no mês em andamento a taxa ainda vai mudar: não compara com meses fechados
    if (!partial && average != null && Math.abs(savings.taxa - average) >= 1) {
      out.push({ id: "poupanca", titulo: `Você poupou ${percentValue(savings.taxa)} da renda, ${savings.taxa > average ? "acima" : "abaixo"} da sua média de ${percentValue(average)}.`, detalhe: `${savings.sobra >= 0 ? "Sobraram" : "Faltaram"} ${money(Math.abs(savings.sobra))}.` });
    }
    const above = savings.areas.filter(a => a.acima);
    if (above.length) out.push({ id: "areas", titulo: `Gastos acima do padrão: ${above.map(a => areaName(a.area)).join(", ")}.`,
      detalhe: above.map(a => `${areaName(a.area)}: ${money(a.gasto)} contra média de ${money(a.media)}`).join("; ") + "." });
  }
  if (savings && budget) {
    const t = totalsOf(budget.dados);
    const ref = reference(t, budget.metas, budget.resumos as MonthSummary[], month);
    const overBudget = ref.income > 0 ? areaValues(t, ref, budget.metas).filter(v => !v.area.automatic && v.goal > 0 && v.spent > v.goal) : [];
    if (overBudget.length) out.push({ id: "metas", titulo: `Passou da meta do orçamento: ${overBudget.map(v => v.area.name).join(", ")}.`,
      detalhe: overBudget.map(v => `${money(v.spent - v.goal)} acima em ${v.area.name}`).join("; ") + ".", link: { para: `/orcamento#${month}`, texto: "Ver orçamento" } });
  }
  if (health != null) out.push({ id: "saude", titulo: `Nota de saúde da carteira: ${health}${healthBefore != null && healthBefore !== health ? ` (era ${healthBefore} no mês anterior)` : ""}.`,
    detalhe: "É a última nota registrada no mês.", link: { para: "/saude", texto: "Ver saúde" } });
  // Vencimentos olham para a frente a partir de hoje, então só aparecem nos dois meses mais recentes
  if (month >= addMonthsTo(today.slice(0, 7), -1)) {
    const maturing = fixedIncome.filter(t => t.venc && t.venc >= today && daysBetween(today, t.venc) <= 90).sort((a, b) => a.venc!.localeCompare(b.venc!));
    if (maturing.length) out.push({ id: "vencimentos", titulo: `${maturing.length === 1 ? "Um título vence" : `${maturing.length} títulos vencem`} nos próximos 90 dias.`,
      detalhe: maturing.map(t => `${t.nome} em ${isoBR(t.venc)}`).join("; ") + "." });
  }
  return out;
}
