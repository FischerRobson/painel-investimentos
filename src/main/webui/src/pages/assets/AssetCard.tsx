import { useState, type ReactNode } from "react";
import type { ChartConfiguration } from "chart.js";
import { moneyC } from "../../lib/exchangeRates";
import { arrow, big, brl, fmtDate, nz, pct, signCls } from "../../lib/format";
import { color, crosshair, css, gridOpts, tickOpts, timeTicks, tooltipOpts } from "../../lib/charts";
import { ChartCanvas } from "../../components/ChartCanvas";
import { IconButton } from "../../components/ui/IconButton";
import type { Row } from "./AssetsPage";

export function AssetCard({ item: it, onRemove }: { item: Row; onRemove: () => void }) {
  const [noLogo, setNoLogo] = useState(false);
  const [dividendsOpen, setDividendsOpen] = useState(false);
  const c = color(it.idx);
  const position = it.high52 > it.low52 ? Math.min(100, Math.max(0, (it.price - it.low52) / (it.high52 - it.low52) * 100)) : 50;
  const dividendList = it.dividends || [];
  const isFII = it.type === "FII";
  const stats = assetStats(it);
  const pts = it.points.map(([x, y]) => ({ x, y }));

  return (
    <div className="card">
      <div className="card-head">
        <div style={{ minWidth: 0 }}>
          <div className="tk" style={{ fontSize: 17 }}>
            {it.logo && !noLogo && <img className="logo" src={it.logo} alt="" onError={() => setNoLogo(true)} />}
            <span className="dot" style={{ background: c }} />{it.ticker} <span className="badge">{it.type}</span>
          </div>
          <div className="name" title={it.name}>{it.name}</div>
          <div className="name muted">{it.sector || ""}{it.industry ? (it.sector ? " · " : "") + it.industry : ""}</div>
        </div>
        <div style={{ display: "flex", alignItems: "flex-start" }}>
          <div>
            <div className="price">{moneyC(it.price, it.currency)}</div>
            <div className={"chg " + signCls(it.changePct)}>{arrow(it.changePct)} {pct(it.changePct)} hoje</div>
          </div>
          <IconButton title="Remover" aria-label={`Remover ${it.ticker}`} onClick={onRemove}>×</IconButton>
        </div>
      </div>
      <div className="mini">{pts.length > 0 && <ChartCanvas deps={[it.symbol, pts.length, pts[pts.length - 1].y]} config={canvas => priceChartConfig(canvas, pts, c, it.currency)} />}</div>
      <div>
        <div className="range52">Faixa de 52 semanas</div>
        <div className="bar52"><b style={{ left: `${position}%` }} /></div>
        <div className="range52 bar52-l"><span>{moneyC(it.low52, it.currency)}</span><span>{moneyC(it.high52, it.currency)}</span></div>
      </div>
      <div className="stats">{stats.map(([k, v]) => <div className="stat" key={k}><div className="k">{k}</div><div className="v">{v}</div></div>)}</div>
      {dividendList.length > 0 && (
        <details className="divs" onToggle={e => { if (e.currentTarget.open) setDividendsOpen(true); }}>
          <summary>Proventos (últimos 2 anos · {dividendList.length} pagamentos)</summary>
          {/* the chart is only created the first time it opens */}
          <div className="divbox">{dividendsOpen && <ChartCanvas deps={[it.symbol, dividendList.length]} config={() => dividendsChartConfig(dividendList, c, it.currency)} />}</div>
        </details>
      )}
      {it.summary && <details><summary>{isFII ? "Sobre o fundo" : "Sobre a empresa"}</summary><div className="about">{it.summary}</div></details>}
      <div className="range52">Gráfico: {it.sources?.grafico || "—"} · cotação: {it.sources?.cotacao || "—"} · indicadores: {it.sources?.indicadores || "—"}</div>
    </div>
  );
}

// The indicator grid: FIIs and stocks show different ones
function assetStats(it: Row): [string, ReactNode][] {
  const dividendList = it.dividends || [];
  const last = dividendList[dividendList.length - 1];
  const f = it.fund || {};
  const isFII = it.type === "FII";
  const pctv = (v: number | null | undefined, d = 1) => nz(v) != null ? brl(v! * 100, d) + "%" : "—";
  const period = <span className={signCls(it.ret ?? 0)}>{pct(it.ret)}</span>;
  return isFII ? [
    ["DY 12m", it.dy12m ? brl(it.dy12m * 100) + "%" : "—"],
    ["P/VP", it.pvp ? brl(it.pvp) : "—"],
    ["Último provento", last ? moneyC(last.amount, it.currency) : "—"],
    ["Vacância", f.vacancia != null ? brl(f.vacancia * 100, 1) + "%" : "—"],
    ["Nº de imóveis", nz(f.imoveis) != null ? brl(f.imoveis!, 0) : "—"],
    ["Cap rate", pctv(f.capRate)],
    ["No período", period],
    ["Valor de mercado", big(it.marketCap)],
    ["Liquidez diária", nz(f.liquidez) != null ? "R$ " + big(f.liquidez) : big(it.volume)],
  ] : [
    ["DY 12m", it.dy12m ? brl(it.dy12m * 100) + "%" : "—"],
    ["P/L", it.pe ? brl(it.pe) : "—"],
    ["P/VP", it.pvp ? brl(it.pvp) : "—"],
    ["ROE", pctv(f.roe)],
    ["Margem líquida", pctv(f.margemLiq)],
    ["EV/EBITDA", nz(f.evEbitda) != null ? brl(f.evEbitda!) : "—"],
    ["No período", period],
    ["Dív. líq./Patrim.", nz(f.divLiqPatrim) != null ? brl(f.divLiqPatrim!) : "—"],
    ["Último provento", last ? moneyC(last.amount, it.currency) : "—"],
    ["Valor de mercado", big(it.marketCap)],
    ["Volume (ações)", big(it.volume)],
    ["Cresc. receita 5a", pctv(f.crescRec5a)],
  ];
}

function priceChartConfig(canvas: HTMLCanvasElement, pts: { x: number; y: number }[], c: string, cur?: string): ChartConfiguration<"line"> {
  const min = pts[0].x, max = pts[pts.length - 1].x;
  const gradient = canvas.getContext("2d")?.createLinearGradient(0, 0, 0, 150);
  gradient?.addColorStop(0, c + "33"); gradient?.addColorStop(1, c + "00");
  return {
    type: "line",
    data: { datasets: [{ data: pts, borderColor: c, backgroundColor: gradient ?? c, fill: true, borderWidth: 2, pointRadius: 0, pointHoverRadius: 4, pointHoverBackgroundColor: c, pointHoverBorderColor: css("--surface"), pointHoverBorderWidth: 2, tension: 0.15 }] },
    options: {
      maintainAspectRatio: false, animation: false, parsing: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          ...tooltipOpts(), displayColors: false,
          callbacks: { title: i => fmtDate(i[0].parsed.x ?? 0), label: i => moneyC(i.parsed.y, cur) + "  (" + pct(((i.parsed.y ?? 0) / pts[0].y - 1) * 100) + " no período)" },
        },
      },
      scales: {
        x: { type: "linear", min, max, grid: { display: false }, border: { display: false }, ticks: { ...tickOpts(), maxTicksLimit: 4, callback: timeTicks(min, max) } },
        y: { position: "right", grid: gridOpts(), border: { display: false }, ticks: { ...tickOpts(), maxTicksLimit: 4, callback: v => brl(Number(v)) } },
      },
    },
    plugins: [crosshair],
  };
}

function dividendsChartConfig(dividendList: { date: number; amount: number }[], c: string, cur?: string): ChartConfiguration<"bar"> {
  return {
    type: "bar",
    data: { labels: dividendList.map(d => fmtDate(d.date)), datasets: [{ data: dividendList.map(d => d.amount), backgroundColor: c, borderRadius: { topLeft: 4, topRight: 4 }, borderSkipped: "bottom", maxBarThickness: 18, categoryPercentage: .85, barPercentage: .9 }] },
    options: {
      maintainAspectRatio: false, animation: false,
      plugins: { legend: { display: false }, tooltip: { ...tooltipOpts(), displayColors: false, callbacks: { label: i => moneyC(i.parsed.y, cur) + " por cota/ação" } } },
      scales: {
        x: { grid: { display: false }, border: { color: css("--border") }, ticks: { ...tickOpts(), maxTicksLimit: 6, maxRotation: 0 } },
        y: { grid: gridOpts(), border: { display: false }, ticks: { ...tickOpts(), maxTicksLimit: 4, callback: v => brl(Number(v), 2) } },
      },
    },
  };
}
