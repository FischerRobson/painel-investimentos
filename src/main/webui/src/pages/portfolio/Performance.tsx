import { useState } from "react";
import type { ChartConfiguration } from "chart.js";
import { fmtDate, pct, signCls } from "../../lib/formato";
import { color, crosshair, css, gridOpts, tickOpts, timeTicks, tooltipOpts } from "../../lib/graficos";
import { ChartCanvas } from "../../components/ChartCanvas";
import type { SeriesClass, Comparison, AssetSeries } from "../../lib/comparativo";
import { ChartSkeleton } from "../../components/Skeletons";

export const SERIES_NAME: Record<SeriesClass, string> = { acao: "Ação", fii: "FII", exterior: "Exterior", rf: "Renda fixa", cripto: "Cripto", moeda: "Moeda" };
const TOTAL = "Total investido";

type Row = AssetSeries & { cor: number };
// A paleta tem 8 cores; do 9º ativo em diante o traço muda para não confundir duas linhas da mesma cor
const dash = (i: number) => i < 8 ? [] : i < 16 ? [6, 4] : [2, 3];

export function Performance({ d, erro: error, versao: version }: { d: Comparison | null; erro: string | null; versao: string }) {
  const [hiddenItems, setHiddenItems] = useState<Set<string>>(() => new Set());
  return (
    <div className="panel">
      <h2>Desempenho dos seus ativos</h2>
      <div className="hint">Variação nos últimos 30 dias, todos partindo de 0%. A linha grossa é a régua: o seu total investido, sem bens. Clique num nome para esconder ou mostrar.</div>
      {error ? <div className="err">{error}</div>
        : !d ? <ChartSkeleton altura={300} texto="Buscando os históricos…" />
        : d.vazia || !d.series.carteira.length ? <div className="hint">Sem histórico para desenhar neste período.</div>
        : <PerformanceBody d={d} escondidos={hiddenItems} versao={version}
          alternar={id => setHiddenItems(h => { const n = new Set(h); if (!n.delete(id)) n.add(id); return n; })}
          definirTodos={hide => setHiddenItems(() => new Set(hide ? [TOTAL, ...rowIds(d)] : []))} />}
    </div>
  );
}

// ids de todas as linhas do gráfico (ativos), sem a régua
const rowIds = (d: Comparison) => d.ativos.map(a => a.id);

function PerformanceBody({ d, escondidos: hiddenItems, versao: version, alternar: toggle, definirTodos: setAll }: { d: Comparison; escondidos: Set<string>; versao: string;
  alternar: (id: string) => void; definirTodos: (hide: boolean) => void }) {
  // a cor segue o ativo: não muda ao esconder outro
  const rows: Row[] = d.ativos.map((a, i) => ({ ...a, cor: i }));
  const total = d.ret.carteira!;
  const above = rows.filter(l => l.ret > total).length;
  // "Esconder todos" tira a régua e todos os ativos; daí cada um se liga pelo nome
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
          <i style={{ background: dash(l.cor).length ? `repeating-linear-gradient(90deg, ${color(l.cor)} 0 4px, transparent 4px 6px)` : color(l.cor) }} />{l.nome} <b className={signCls(l.ret)}>{pct(l.ret, 1)}</b>
        </button>
      ))}
    </div>
    <div className="cmp-box">
      <ChartCanvas rotulo="Desempenho de cada ativo e do total investido" deps={[version, [...hiddenItems].join()]}
        config={() => performanceChartConfig(d.series.carteira, rows.filter(l => !hiddenItems.has(l.id)), !hiddenItems.has(TOTAL))} />
    </div>
    <div className="status">{rows.length > 0 && `${above} de ${rows.length} ${rows.length === 1 ? "ativo ficou" : "ativos ficaram"} acima do total investido. `}
      É a sua composição de hoje levada para o passado (cada ativo pesando pelo valor atual): não é a sua rentabilidade real, porque não considera quando você comprou, nem vendas e aportes.
      Só variação de preço, sem proventos. Renda fixa é refeita pelo CDI e pelo IPCA, na curva.
      {d.fora.length ? ` Sem histórico no período (fora do gráfico e da régua): ${d.fora.join(", ")}.` : ""}{d.avisos.length ? " " + d.avisos.join("; ") + "." : ""}</div>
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
        // order menor é desenhado por cima
        ...(withRuler ? [{ ...base, label: TOTAL, data: points(ruler), borderColor: css("--text"), backgroundColor: css("--text"), borderWidth: 3.5, order: 0 }] : []),
        ...rows.map(l => ({ ...base, label: l.nome, data: points(l.serie), borderColor: color(l.cor), backgroundColor: color(l.cor), borderWidth: 1.5, borderDash: dash(l.cor), order: 1 })),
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
        // a linha do zero fica mais marcada que as outras
        y: { grid: { ...gridOpts(), color: ctx => ctx.tick.value === 0 ? css("--text-3") : css("--grid") }, border: { display: false }, ticks: { ...tickOpts(), callback: v => v + "%" } },
      },
    },
    plugins: [crosshair],
  };
}
