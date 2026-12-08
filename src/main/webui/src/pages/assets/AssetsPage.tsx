// The list is saved in the portfolio (preferencias.listaPainel) and in the URL (#BBDC4,KNRI11).
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ChartConfiguration } from "chart.js";
import { usePageTitle } from "../../lib/usePageTitle";
import { getJson } from "../../lib/api";
import { DEMO } from "../../lib/store";
import { portfolioStore, usePortfolio } from "../../lib/portfolio";
import { moneyC } from "../../lib/exchangeRates";
import { arrow, big, brl, fmtDate, nz, pct, signCls } from "../../lib/format";
import { color, crosshair, css, gridOpts, tickOpts, timeTicks, tooltipOpts } from "../../lib/charts";
import { ChartCanvas } from "../../components/ChartCanvas";
import { PortfolioError } from "../../components/PortfolioError";
import { parseTickers } from "../../lib/format";
import { CardsSkeleton } from "../../components/Skeletons";
import { Input } from "../../components/Fields";
import { ErrorPanel } from "../../components/ui/ErrorPanel";
import { AssetCard } from "./AssetCard";
import { Segmented } from "../../components/ui/Segmented";
import { useStoredState } from "../../lib/useStoredState";
import { pressable } from "../../lib/pressable";

export const DEFAULT_LIST = "BBDC4, EGIE3, ALUP11, SBSP3, VIVT3, KNRI11, VISC11, XPML11";
const RANGES: [string, string][] = [["1mo", "1M"], ["3mo", "3M"], ["6mo", "6M"], ["1y", "1A"], ["5y", "5A"], ["max", "Máx"]];
const RANGE_LABEL: Record<string, string> = { "1mo": "1 mês", "3mo": "3 meses", "6mo": "6 meses", "1y": "1 ano", "5y": "5 anos", "max": "todo o histórico" };

type Fund = Partial<Record<"roe" | "vacancia" | "imoveis" | "capRate" | "liquidez" | "margemLiq" | "evEbitda" | "divLiqPatrim" | "crescRec5a", number | null>>;
export type Asset = {
  ticker: string; symbol: string; error?: string; warnings?: string[]; type: string; industry?: string; sector?: string;
  name?: string; logo?: string; summary?: string; currency?: string; price: number; changePct: number;
  dy12m?: number | null; div12m?: number | null; pe?: number | null; pvp?: number | null; low52: number; high52: number;
  marketCap?: number | null; volume?: number | null; fund?: Fund | null; dividends?: { date: number; amount: number }[];
  points: [number, number][]; sources?: { grafico?: string; cotacao?: string; indicadores?: string };
};
export type Row = Asset & { idx: number; ret: number | null };

const periodReturn = (it: Asset) => {
  const p = it.points || [];
  return p.length < 2 ? null : (p[p.length - 1][1] / p[0][1] - 1) * 100;
};
const listOf = (doc: { preferencias?: Record<string, unknown> } | null) => {
  const l = doc?.preferencias?.listaPainel;
  return typeof l === "string" && l.trim() ? l : DEFAULT_LIST;
};

export function AssetsPage() {
  usePageTitle("Ativos");
  const portfolio = usePortfolio();
  const [text, setText] = useState<string | null>(null);
  const [list, setList] = useState<string | null>(null);
  const [range, setRange] = useStoredState("range", "1y");

  const load = (l: string, r = range) => {
    setList(l);
    if (r !== range) setRange(r);
    const doc = portfolioStore.get().doc;
    if (doc && l !== listOf(doc)) {
      portfolioStore.update(d => ({ ...d, preferencias: { ...(d.preferencias ?? {}), listaPainel: l } }));
    }
    history.replaceState(null, "", "#" + encodeURIComponent(l.replace(/\s+/g, "")));
    if (l === list && r === range) void q.refetch(); // same request: fetch again
  };
  // First list: the URL's (outside demo mode) or the one saved in the portfolio
  useEffect(() => {
    if (!portfolio.doc || text !== null) return;
    const initial = (!DEMO && decodeURIComponent(location.hash.slice(1)).replace(/,/g, ", ")) || listOf(portfolio.doc);
    setText(initial);
    load(initial);
  }, [portfolio.doc]);

  const shown = parseTickers(list ?? "");
  const q = useQuery({
    queryKey: ["data", range, shown.join(",")],
    enabled: list !== null,
    queryFn: () => getJson<{ items: Asset[] }>(`/api/data?range=${range}&symbols=${encodeURIComponent(shown.join(","))}`),
    placeholderData: prev => prev,
  });

  if (portfolio.error) return <PortfolioError message={portfolio.error} />;
  const byTicker = Object.fromEntries((q.data?.items ?? []).map(it => [it.ticker, it]));
  const data: Row[] = shown.filter(t => byTicker[t]).map((t, i) => ({ ...byTicker[t], idx: i, ret: periodReturn(byTicker[t]) }));
  const remove = (t: string) => {
    const l = (text ?? "").split(/[,\s;]+/).filter(s => s && s.toUpperCase() !== t).join(", ");
    setText(l);
    load(l);
  };

  return <>
    <div className="controls">
      <Input type="text" placeholder="Ex.: BBDC4, EGIE3, KNRI11" autoComplete="off" spellCheck={false} aria-label="Tickers"
        value={text ?? ""} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === "Enter") load(text ?? ""); }} />
      <button className="primary" onClick={() => load(text ?? "")}>Carregar</button>
      <Segmented label="Período" options={RANGES} value={range} onChange={r => load(text ?? "", r)} />
    </div>
    {q.isError ? <ErrorPanel>Não consegui carregar os dados. Recarregue a página em instantes.</ErrorPanel>
      : !q.data ? <CardsSkeleton count={4} text="Carregando os ativos…" />
      : <AssetsDashboard data={data} range={range} onRemove={remove} />}
  </>;
}

function AssetsDashboard({ data, range, onRemove }: { data: Row[]; range: string; onRemove: (t: string) => void }) {
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  if (!data.length) return <div className="panel muted">Digite alguns tickers acima.</div>;
  const ok = data.filter(d => !d.error), bad = data.filter(d => d.error);
  const warnings = [...new Set(ok.flatMap(d => d.warnings || []))];
  const toggle = (s: string) => setHidden(h => { const n = new Set(h); if (n.has(s)) n.delete(s); else n.add(s); return n; });

  return <>
    {bad.length > 0 && <ErrorPanel>Não encontrei: {bad.map(b => b.ticker).join(", ")}</ErrorPanel>}
    {warnings.length > 0 && <ErrorPanel>{warnings.map(a => <span key={a}>{a}<br /></span>)}<span className="muted">Usando o Yahoo como reserva para esses ativos.</span></ErrorPanel>}
    <div className="panel">
      <h2>Comparativo de desempenho</h2>
      <div className="hint">Variação do preço em {RANGE_LABEL[range]}, todos partindo de 0% (não inclui proventos). Clique na legenda para esconder/mostrar.</div>
      <div className="legend">
        {ok.map(it => (
          <span key={it.symbol} className={hidden.has(it.symbol) ? "off" : undefined} role="button" tabIndex={0} aria-pressed={!hidden.has(it.symbol)}
            onClick={() => toggle(it.symbol)} onKeyDown={pressable(() => toggle(it.symbol))}>
            <i style={{ background: color(it.idx) }} />{it.ticker} <b className={signCls(it.ret ?? 0)}>{pct(it.ret, 1)}</b>
          </span>
        ))}
      </div>
      <div className="cmp-box">
        <ChartCanvas deps={[range, ok.map(it => it.symbol + it.points.length).join(), [...hidden].join()]} config={() => comparisonChartConfig(ok, hidden)} />
      </div>
    </div>
    <div className="panel">
      <h2>Resumo</h2>
      <div className="hint">Clique no cabeçalho para ordenar. DY, P/L, P/VP e ROE vêm do Fundamentus (DY = proventos dos últimos 12 meses ÷ preço).</div>
      <AssetSummaryTable ok={ok} />
    </div>
    <div className="grid">{ok.map(it => <AssetCard key={it.symbol} item={it} onRemove={() => onRemove(it.ticker)} />)}</div>
  </>;
}

function comparisonChartConfig(ok: Row[], hidden: Set<string>): ChartConfiguration<"line"> | null {
  const all = ok.flatMap(it => it.points);
  if (!all.length) return null;
  const min = Math.min(...all.map(p => p[0])), max = Math.max(...all.map(p => p[0]));
  return {
    type: "line",
    data: {
      datasets: ok.map(it => {
        const base = it.points[0]?.[1];
        return {
          label: it.ticker, hidden: hidden.has(it.symbol), data: it.points.map(([t, c]) => ({ x: t, y: (c / base - 1) * 100 })),
          borderColor: color(it.idx), backgroundColor: color(it.idx), borderWidth: 2, pointRadius: 0, pointHoverRadius: 4,
          pointHoverBorderWidth: 2, pointHoverBorderColor: css("--surface"), tension: 0.15,
        };
      }),
    },
    options: {
      maintainAspectRatio: false, animation: false, parsing: false,
      interaction: { mode: "nearest", axis: "x", intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          ...tooltipOpts(), mode: "index", intersect: false, itemSort: (a, b) => (b.parsed.y ?? 0) - (a.parsed.y ?? 0),
          callbacks: { title: i => fmtDate(i[0].parsed.x ?? 0), label: c => ` ${c.dataset.label}: ${pct(c.parsed.y)}` },
        },
      },
      scales: {
        x: { type: "linear", min, max, grid: { display: false }, border: { color: css("--border") }, ticks: { ...tickOpts(), maxTicksLimit: 7, callback: timeTicks(min, max) } },
        y: { grid: gridOpts(), border: { display: false }, ticks: { ...tickOpts(), callback: v => v + "%" } },
      },
    },
    plugins: [crosshair],
  };
}

type Column = { key: string; label: string; render: (it: Row) => React.ReactNode; sortValue?: (it: Row) => number | string | null | undefined };
const COLS: Column[] = [
  { key: "ticker", label: "Ticker", render: it => <span className="tk"><span className="dot" style={{ background: color(it.idx) }} />{it.ticker}</span>, sortValue: it => it.ticker },
  { key: "type", label: "Tipo", render: it => <span className="muted">{it.type}{it.industry ? " · " + it.industry : ""}</span>, sortValue: it => it.type + (it.industry || "") },
  { key: "price", label: "Preço", render: it => moneyC(it.price, it.currency) },
  { key: "changePct", label: "Dia", render: it => <span className={signCls(it.changePct)}>{arrow(it.changePct)} {pct(it.changePct)}</span> },
  { key: "ret", label: "Período", render: it => <span className={signCls(it.ret ?? 0)}>{pct(it.ret)}</span> },
  { key: "dy12m", label: "DY 12m", render: it => it.dy12m ? brl(it.dy12m * 100) + "%" : "—" },
  { key: "roe", label: "ROE", render: it => nz(it.fund?.roe) != null ? brl(it.fund!.roe! * 100, 1) + "%" : "—", sortValue: it => nz(it.fund?.roe) },
  { key: "div12m", label: "Proventos 12m", render: it => it.div12m ? moneyC(it.div12m, it.currency) : "—" },
  { key: "pe", label: "P/L", render: it => it.type === "FII" || !it.pe ? "—" : brl(it.pe) },
  { key: "pvp", label: "P/VP", render: it => it.pvp ? brl(it.pvp) : "—" },
  { key: "pos52", label: "Mín–Máx 52s", render: it => `${brl(it.low52)} – ${brl(it.high52)}`, sortValue: it => it.high52 > it.low52 ? (it.price - it.low52) / (it.high52 - it.low52) : null },
  { key: "marketCap", label: "Valor de mercado", render: it => big(it.marketCap) },
  { key: "volume", label: "Volume", render: it => big(it.volume) },
];

// Sortable table (click a header; again to reverse). Text starts A to Z; numbers start with the largest.
function AssetSummaryTable({ ok }: { ok: Row[] }) {
  const [sortKey, setSortKey] = useState<string | null>(null), [sortAsc, setSortAsc] = useState(false);
  const rows = [...ok];
  if (sortKey) {
    const col = COLS.find(c => c.key === sortKey)!;
    const val = (it: Row) => col.sortValue ? col.sortValue(it) : (sortKey === "pe" && it.type === "FII" ? null : (it as unknown as Record<string, number | null>)[sortKey]);
    rows.sort((a, b) => {
      const x = val(a), y = val(b);
      if (x == null) return 1; if (y == null) return -1;
      const r = typeof x === "string" ? x.localeCompare(String(y)) : x - (y as number);
      return sortAsc ? r : -r;
    });
  }
  const sortBy = (k: string) => {
    if (sortKey === k) setSortAsc(!sortAsc); else { setSortKey(k); setSortAsc(k === "ticker" || k === "type"); }
  };
  return (
    <div className="table-wrap"><table>
      <thead><tr>{COLS.map(c => (
        <th key={c.key} className={c.key === sortKey ? "sorted" + (sortAsc ? " asc" : "") : undefined} tabIndex={0} aria-sort={c.key === sortKey ? (sortAsc ? "ascending" : "descending") : undefined}
          onClick={() => sortBy(c.key)} onKeyDown={pressable(() => sortBy(c.key))}>{c.label}</th>
      ))}</tr></thead>
      <tbody>{rows.map(it => <tr key={it.symbol}>{COLS.map(c => <td key={c.key}>{c.render(it)}</td>)}</tr>)}</tbody>
    </table></div>
  );
}
