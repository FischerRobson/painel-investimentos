import { brl, pct, signCls } from "../../lib/formato";
import type { SeriesKey } from "../../lib/comparativo";
import { useComparison } from "../../lib/useComparison";
import { useComposition } from "../../lib/useComposition";
import { lineChartConfig, css } from "../../lib/graficos";
import { Legend } from "../../components/Fields";
import { PortfolioError } from "../../components/PortfolioError";
import type { Composition } from "../../lib/composicao";
import { PanelSkeleton, ChartSkeleton } from "../../components/Skeletons";
import { ChartBox } from "../../components/ui/ChartBox";
import { Tile, Tiles } from "../../components/ui/Tiles";
import { Segmented } from "../../components/ui/Segmented";
import { useStoredState } from "../../lib/useStoredState";

const RANGES: [string, string][] = [["6mo", "6 meses"], ["1y", "1 ano"], ["5y", "5 anos"]];
const SERIES: [SeriesKey, string, string, boolean?][] = [["carteira", "Sua carteira", "--s1"], ["CDI", "CDI", "--s2", true], ["IBOV", "Ibovespa", "--s3"], ["IFIX", "IFIX", "--s4"]];

export function PortfolioVsMarket() {
  const { carteira: portfolio, composicao: composition, pronta: readyOne } = useComposition();
  if (portfolio.error) return <PortfolioError message={portfolio.error} />;
  if (!composition) return <PanelSkeleton tiles={4} chart text="Carregando sua carteira…" />;
  return <PortfolioVsMarketPanel composition={composition} ready={readyOne} />;
}

function PortfolioVsMarketPanel({ composition: c, ready: readyOne }: { composition: Composition; ready: boolean }) {
  const [range, setRange] = useStoredState("cmpRange", "1y");
  const { d, error, carregando: loading, versao: version } = useComparison(c, range, readyOne && !c.isEmpty);

  const pctCdi = d && d.ret.CDI != null && d.ret.CDI > 0 && d.ret.carteira != null ? d.ret.carteira / d.ret.CDI * 100 : null;
  const withData = d ? SERIES.filter(([k]) => d.series[k].length) : [];
  return (
    <div className="panel">
      <h2>Carteira × CDI, Ibovespa e IFIX</h2>
      <div className="cmp-top"><Segmented label="Período" options={RANGES} value={range} onChange={setRange} /></div>
      {c.isEmpty || d?.isEmpty ? <div className="hint" style={{ margin: "12px 0" }}>Cadastre ativos na carteira para comparar.</div>
        : error ? <div className="err" style={{ margin: "12px 0" }}>{error}</div>
        : loading || !d ? <div style={{ margin: "12px 0" }}><ChartSkeleton height={320} text="Buscando os históricos…" /></div>
        : <>
              <Tiles>{SERIES.map(([k, name, color]) => (
                <Tile key={k} label={<><span className="dot" style={{ background: `var(${color})` }} /> {name}{k === "IFIX" && <> <span className="muted">(XFIX11)</span></>}</>} value={pct(d.ret[k])} tone={signCls(d.ret[k] ?? 0)}>{k === "carteira" && pctCdi != null && <div className="s">{brl(pctCdi, 0)}% do CDI</div>}</Tile>
              ))}</Tiles>
              <Legend items={withData.map(([, name, color, dash]) => [name, `var(${color})`, dash])} />
              <ChartBox label="Carteira comparada com CDI, Ibovespa e IFIX" deps={[version]}
                  config={canvas => lineChartConfig(canvas, withData.map(([k, name, color, dash]) => ({
                    label: name, color: css(color), dash: dash ? [5, 4] : [], data: d.series[k].map(([x, y]) => ({ x, y: (y - 1) * 100 })),
                  })), { fill: false, height: 230, fmtY: v => brl(v, 0) + "%", fmtTip: v => pct(v) })} />
        </>}
          <div className="status">Simulação: como a sua composição de hoje (cada ativo pesando pelo valor atual) teria se saído no período.
            Não considera compras, vendas nem aportes; bens ficam de fora. IFIX aproximado pelo ETF XFIX11, que o replica.
            {d?.excluded.length ? ` Sem histórico no período: ${d.excluded.join(", ")}.` : ""}{d?.warnings.length ? " " + d.warnings.join("; ") + "." : ""}</div>
    </div>
  );
}
