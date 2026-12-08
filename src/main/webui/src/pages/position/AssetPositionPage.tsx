import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ChartConfiguration } from "chart.js";
import { usePageTitle } from "../../lib/usePageTitle";
import { getJson } from "../../lib/api";
import { usePortfolio } from "../../lib/portfolio";
import { isoBR, useHistory } from "../../lib/marketData";
import { big, money } from "../../lib/format";
import { css, gridOpts, tickOpts, tooltipOpts } from "../../lib/charts";
import { addMonthsTo } from "../../lib/budget";
import { ChartSkeleton, PanelSkeleton } from "../../components/Skeletons";
import { PortfolioError } from "../../components/PortfolioError";
import { assetsWithTrades, CLASS_NAME, positionSeries, type ClosingPrice, type PositionPoint, type Dividend, type Trade } from "../../engine";
import { PortfolioHistory } from "../portfolio/PortfolioHistory";
import { ChartBox } from "../../components/ui/ChartBox";
import { Tile, Tiles } from "../../components/ui/Tiles";
import { Segmented } from "../../components/ui/Segmented";
import { Legend } from "../../components/Fields";
import { todayIso } from "../../lib/todayIso";

const PERIODS: { id: string; name: string; months: number | null }[] = [
  { id: "3", name: "3 meses", months: 3 }, { id: "6", name: "6 meses", months: 6 },
  { id: "12", name: "12 meses", months: 12 }, { id: "tudo", name: "Desde o início", months: null },
];

export function AssetPositionPage() {
  usePageTitle("Posição");
  const portfolio = usePortfolio();
  const hist = useHistory();
  const [chosenAsset, setChosenAsset] = useState<string | null>(null);
  const [period, setPeriod] = useState("12");

  if (portfolio.error) return <PortfolioError message={portfolio.error} />;
  if (!portfolio.doc) return <PanelSkeleton tiles={0} rows={4} />;
  const ops = portfolio.doc.operacoes ?? [], dividends = portfolio.doc.proventos ?? [];
  const assets = assetsWithTrades(ops);
  const asset = chosenAsset && assets.some(a => a.asset === chosenAsset) ? chosenAsset : assets.find(a => a.qty > 0)?.asset ?? assets[0]?.asset ?? null;
  const kinds = Object.fromEntries(assets.map(a => [a.asset, CLASS_NAME[a.assetClass as keyof typeof CLASS_NAME] ?? a.assetClass]));

  return <>
    <div className="panel">
      <h2>Posição por ativo</h2>
      <div className="hint">Cada ativo desde o primeiro aporte: quantidade, quanto foi pago, quanto vale no fechamento de cada pregão e
        quanto já voltou em proventos. Ativos com quantidade zero já foram vendidos por completo. Exterior e cripto ficam de fora.</div>
      {!assets.length ? <div className="status">Nenhuma operação de ação, FII, ETF ou BDR da B3 lançada ainda.</div>
        : <div className="legend leg-ativos" role="group" aria-label="Ativos">
          {assets.map(a => (
            <button key={a.asset} type="button" className={a.asset === asset ? undefined : "off"} aria-pressed={a.asset === asset}
              onClick={() => setChosenAsset(a.asset)}>
              <b>{a.asset}</b> <span className="muted">{a.qty > 0 ? `${a.qty.toLocaleString("pt-BR", { maximumFractionDigits: 8 })} un.` : "zerado"}</span>
            </button>
          ))}
        </div>}
    </div>

    {asset && <div className="panel">
      <h2>{asset}</h2>
      <Segmented label="Período" options={PERIODS.map(p => [p.id, p.name] as const)} value={period} onChange={setPeriod} />
      <AssetTimeline key={asset} asset={asset} trades={ops} dividends={dividends} period={period} />
    </div>}

    <PortfolioHistory history={hist.data ?? {}} kinds={kinds} />
  </>;
}

function AssetTimeline({ asset, trades: ops, dividends, period }: { asset: string; trades: Trade[]; dividends: Dividend[]; period: string }) {
  const q = useQuery({
    queryKey: ["precos", asset], retry: false, staleTime: 30 * 60_000,
    queryFn: () => getJson<ClosingPrice[]>(`/api/precos/${encodeURIComponent(asset)}`),
  });
  if (q.isPending) return <ChartSkeleton height={300} text={`Buscando as cotações de ${asset}…`} />;
  if (q.isError) return <div className="status down">Não consegui as cotações de {asset} agora.</div>;

  const today = todayIso();
  const chosenPeriod = PERIODS.find(p => p.id === period);
  const cutoff = chosenPeriod?.months ? addMonthsTo(today.slice(0, 7), -chosenPeriod.months) + "-01" : "0000-00-00";
  const points = positionSeries(ops, dividends, q.data, asset).filter(p => p.date >= cutoff);
  if (!points.length) return <div className="status">Sem posição neste período.</div>;
  const last = points[points.length - 1];

  return <>
    <Tiles>
      <Tile label="Quantidade" value={last.qty.toLocaleString("pt-BR", { maximumFractionDigits: 8 })} detail={<>em {isoBR(last.date)}</>} />
      <Tile label="Preço médio" value={money(last.averagePrice)} detail={<>com proventos: {money(last.averagePriceWithDividends)}</>} />
      <Tile label="Valor aplicado" value={money(last.cost)} detail={<>com proventos descontados: {money(last.discounted)}</>} />
      <Tile label="Saldo bruto" value={money(last.balance)} detail={<>recebido em proventos: {money(last.dividends)}</>} />
    </Tiles>
    <Legend items={[["Saldo bruto", "var(--s1)"], ["Valor aplicado", "var(--s2)"], ["Valor aplicado com desconto de proventos", "var(--s3)"], ["Proventos da posição", "var(--s4)"]]} />
    <ChartBox style={{ height: 320 }} label={`Posição de ${asset} ao longo do tempo`} deps={[asset, period, points.length, last.date]}
        config={() => positionChartConfig(points)} />
    <div className="status">Saldo bruto = quantidade × fechamento do pregão (Yahoo). Valor aplicado = o que foi pago pelo custo médio das vendas.
      Cotações de até 2 anos, então o "desde o início" começa no mais antigo entre o primeiro aporte e esse limite.</div>
  </>;
}

function positionChartConfig(points: PositionPoint[]): ChartConfiguration<"line"> {
  const row = (label: string, values: number[], color: string, dash?: number[]) => ({
    label, data: values, borderColor: css(color), backgroundColor: css(color), borderWidth: 2, borderDash: dash,
    pointRadius: 0, pointHoverRadius: 4, tension: 0.15,
  });
  return {
    type: "line",
    data: {
      labels: points.map(p => isoBR(p.date).slice(0, 5)),
      datasets: [
        row("Saldo bruto", points.map(p => p.balance), "--s1"),
        row("Valor aplicado", points.map(p => p.cost), "--s2", [6, 4]),
        row("Valor aplicado com desconto de proventos", points.map(p => p.discounted), "--s3"),
        row("Proventos da posição", points.map(p => p.dividends), "--s4"),
      ],
    },
    options: {
      maintainAspectRatio: false, animation: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          ...tooltipOpts(), mode: "index", intersect: false,
          callbacks: {
            label: i => `${i.dataset.label}: ${money(i.parsed.y ?? 0)}`,
            afterBody: items => {
              const p = points[items[0]?.dataIndex ?? 0];
              return p ? [`Quantidade: ${p.qty.toLocaleString("pt-BR", { maximumFractionDigits: 8 })}`, `Preço médio: ${money(p.averagePrice)}`,
                `Preço médio com proventos: ${money(p.averagePriceWithDividends)}`] : [];
            },
          },
        },
      },
      scales: {
        x: { grid: { display: false }, border: { color: css("--border") }, ticks: { ...tickOpts(), maxRotation: 0, autoSkip: true, maxTicksLimit: 8 } },
        y: { grid: gridOpts(), border: { display: false }, ticks: { ...tickOpts(), maxTicksLimit: 5, callback: v => big(Number(v)) } },
      },
    },
  };
}
