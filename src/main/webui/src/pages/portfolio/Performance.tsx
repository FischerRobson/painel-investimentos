import { useState } from "react";
import type { ChartConfiguration } from "chart.js";
import { fmtDate, pct, signCls } from "../../lib/format";
import { color, crosshair, css, gridOpts, tickOpts, timeTicks, tooltipOpts } from "../../lib/charts";
import { ChartCanvas } from "../../components/ChartCanvas";
import type { SeriesClass, Comparison, AssetSeries } from "../../lib/comparison";
import { ChartSkeleton } from "../../components/Skeletons";

export const SERIES_NAME: Record<SeriesClass, string> = { acao: "Ação", fii: "FII", exterior: "Exterior", rf: "Renda fixa", cripto: "Cripto", moeda: "Moeda" };
const TOTAL = "Total investido";

type Row = AssetSeries & { color: number };
// The palette has 8 colors; from the 9th asset on the dash changes so two lines of the same color are not confused
const dash = (i: number) => i < 8 ? [] : i < 16 ? [6, 4] : [2, 3];

export function Performance({ d, error, version }: { d: Comparison | null; error: string | null; version: string }) {
  const [hiddenItems, setHiddenItems] = useState<Set<string>>(() => new Set());
  return (
    <div className="panel">
      <h2>Desempenho dos seus ativos</h2>
      <div className="hint">Variação nos últimos 30 dias, todos partindo de 0%. A linha grossa é a régua: o seu total investido, sem bens. Clique num nome para esconder ou mostrar.</div>
      {error ? <div className="err">{error}</div>
        : !d ? <ChartSkeleton height={300} text="Buscando os históricos…" />
        : d.isEmpty || !d.series.carteira.length ? <div className="hint">Sem histórico para desenhar neste período.</div>
        : <PerformanceBody d={d} hidden={hiddenItems} version={version}
          onToggle={id => setHiddenItems(h => { const n = new Set(h); if (!n.delete(id)) n.add(id); return n; })}
          onSetAll={hide => setHiddenItems(() => new Set(hide ? [TOTAL, ...rowIds(d)] : []))} />}
    </div>
  );
}

// ids of every line in the chart (assets), without the baseline
const rowIds = (d: Comparison) => d.assets.map(a => a.id);

function PerformanceBody({ d, hidden: hiddenItems, version, onToggle: toggle, onSetAll: setAll }: { d: Comparison; hidden: Set<string>; version: string;
  onToggle: (id: string) => void; onSetAll: (hide: boolean) => void }) {
  // the color follows the asset: hiding another one does not change it
  const rows: Row[] = d.assets.map((a, i) => ({ ...a, color: i }));
  const total = d.ret.carteira!;
  const above = rows.filter(l => l.ret > total).length;
  // "Esconder todos" removes the baseline and every asset; then each one turns on by name
  const allHidden = [TOTAL, ...rows.map(l => l.id)].every(id => hiddenItems.has(id));
  return <>
    <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 4 }}>
      <button type="button" onClick={() => setAll(!allHidden)}>{allHidden ? "Mostrar todos" : "Esconder todos"}</button>
    </div>
    <div className="legend leg-ativos">
      <button type="button" className={hiddenItems.has(TOTAL) ? "off" : undefined} aria-pressed={!hiddenItems.has(TOTAL)} onClick={() => toggle(TOTAL)}>
        <i className="regua" /><b>{TOTAL}</b> <b className={signCls(total)}>{pct(total, 1)}</b>
      </button>
      {rows.map(l => (
        <button key={l.id} type="button" className={hiddenItems.has(l.id) ? "off" : undefined} aria-pressed={!hiddenItems.has(l.id)} onClick={() => toggle(l.id)}>
          <i style={{ background: dash(l.color).length ? `repeating-linear-gradient(90deg, ${color(l.color)} 0 4px, transparent 4px 6px)` : color(l.color) }} />{l.name} <b className={signCls(l.ret)}>{pct(l.ret, 1)}</b>
        </button>
      ))}
    </div>
    <div className="cmp-box">
      <ChartCanvas label="Desempenho de cada ativo e do total investido" deps={[version, [...hiddenItems].join()]}
        config={() => performanceChartConfig(d.series.carteira, rows.filter(l => !hiddenItems.has(l.id)), !hiddenItems.has(TOTAL))} />
    </div>
    <div className="status">{rows.length > 0 && `${above} de ${rows.length} ${rows.length === 1 ? "ativo ficou" : "ativos ficaram"} acima do total investido. `}
      É a sua composição de hoje levada para o passado (cada ativo pesando pelo valor atual): não é a sua rentabilidade real, porque não considera quando você comprou, nem vendas e aportes.
      Só variação de preço, sem proventos. Renda fixa é refeita pelo CDI e pelo IPCA, na curva.
      {d.excluded.length ? ` Sem histórico no período (fora do gráfico e da régua): ${d.excluded.join(", ")}.` : ""}{d.warnings.length ? " " + d.warnings.join("; ") + "." : ""}</div>
  </>;
}

function performanceChartConfig(ruler: [number, number][], rows: Row[], withRuler: boolean): ChartConfiguration<"line"> {
  const base = { pointRadius: 0, pointHoverRadius: 4, pointHoverBorderWidth: 2, pointHoverBorderColor: css("--surface"), tension: 0.15 };
  const points = (s: [number, number][]) => s.map(([x, y]) => ({ x, y: (y - 1) * 100 }));
  const min = ruler[0][0], max = ruler[ruler.length - 1][0];
  return {
    type: "line",
    data: {
      datasets: [
        // lower order draws on top
        ...(withRuler ? [{ ...base, label: TOTAL, data: points(ruler), borderColor: css("--text"), backgroundColor: css("--text"), borderWidth: 3.5, order: 0 }] : []),
        ...rows.map(l => ({ ...base, label: l.name, data: points(l.series), borderColor: color(l.color), backgroundColor: color(l.color), borderWidth: 1.5, borderDash: dash(l.color), order: 1 })),
      ],
    },
    options: {
      maintainAspectRatio: false, animation: false, parsing: false,
      interaction: { mode: "nearest", axis: "x", intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          ...tooltipOpts(), mode: "index", intersect: false, itemSort: (a, b) => (b.parsed.y ?? 0) - (a.parsed.y ?? 0),
          bodyFont: { size: rows.length > 12 ? 10 : 12 },
          callbacks: { title: i => fmtDate(i[0].parsed.x ?? 0), label: i => ` ${i.dataset.label}: ${pct(i.parsed.y)}` },
        },
      },
      scales: {
        x: { type: "linear", min, max, grid: { display: false }, border: { color: css("--border") }, ticks: { ...tickOpts(), maxTicksLimit: 7, callback: timeTicks(min, max) } },
        // the zero line is stronger than the others
        y: { grid: { ...gridOpts(), color: ctx => ctx.tick.value === 0 ? css("--text-3") : css("--grid") }, border: { display: false }, ticks: { ...tickOpts(), callback: v => v + "%" } },
      },
    },
    plugins: [crosshair],
  };
}
