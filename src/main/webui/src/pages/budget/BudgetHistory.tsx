import type { ChartConfiguration } from "chart.js";
import { big, money } from "../../lib/format";
import { css, gridOpts, tickOpts, tooltipOpts } from "../../lib/charts";
import { shortMonth, type MonthSummary } from "../../lib/budget";
import { Legend } from "../../components/Fields";
import { ChartBox } from "../../components/ui/ChartBox";

export function BudgetHistory({ series }: { series: MonthSummary[] }) {
  if (!series.some(s => s.income || s.expenses)) return null;
  return (
    <div className="panel">
      <h2>Últimos 12 meses</h2>
      <Legend items={[["Entradas", "var(--s3)"], ["Saídas", "var(--s2)"]]} />
      <ChartBox deps={[JSON.stringify(series)]} config={() => historyChartConfig(series)} />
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
