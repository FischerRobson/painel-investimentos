import { useMemo, useState } from "react";
import { useFixedIncome } from "../../lib/marketData";
import { usePortfolioPreference } from "../../lib/usePreference";
import { big, brl, money } from "../../lib/format";
import { STRATEGIES, realRate, monteCarlo, type MonteCarloConfig, type Strategy } from "../../engine";
import { lineChartConfig, css } from "../../lib/charts";
import { Legend, NumberField } from "../../components/Fields";
import { PortfolioError } from "../../components/PortfolioError";
import { ChartBox } from "../../components/ui/ChartBox";
import { Segmented } from "../../components/ui/Segmented";

type Config = {
  inicial?: number | null; aporte?: number | null; anos?: number | null; meta?: number | null;
  pctCdi?: number | null; taxaIpca?: number | null; taxaPre?: number | null;
  infHoje?: number | null; infMedia?: number | null; infDesvio?: number | null; infPersist?: number | null;
  realHoje?: number | null; realMedia?: number | null; realDesvio?: number | null; realPersist?: number | null;
};
const NAMES: Record<Strategy, string> = { pos: "Pós-fixado (CDI)", ipca: "IPCA+", pre: "Prefixado" };
const pc = (v: number) => Math.round(v * 100) + "%";

export function MonteCarlo() {
  const rf = useFixedIncome();
  const [saved, setCfg] = usePortfolioPreference<Config>("montecarlo", {});
  const [viewMode, setViewMode] = useState<Strategy>("pos");
  const cur = rf.current;
  const def = {
    inicial: 10_000, aporte: 1000, anos: 10, meta: 170_000, pctCdi: 100, taxaIpca: 6.5, taxaPre: 12,
    infHoje: cur ? +cur.ipca.toFixed(2) : 4.5, infMedia: 4.5, infDesvio: 1.5, infPersist: 0.6,
    realHoje: cur ? +realRate(cur.cdi, cur.ipca).toFixed(2) : 6, realMedia: 5, realDesvio: 2, realPersist: 0.7,
  };
  const c = { ...def };
  for (const k of Object.keys(def) as (keyof typeof def)[]) if (saved?.[k] != null) c[k] = saved[k]!;
  const input: MonteCarloConfig = {
    initial: c.inicial, monthlyContribution: c.aporte, years: c.anos, target: c.meta, cdiPercent: c.pctCdi, ipcaRate: c.taxaIpca, fixedRate: c.taxaPre,
    inflation: { today: c.infHoje, average: c.infMedia, deviation: c.infDesvio, persistence: c.infPersist },
    realInterest: { today: c.realHoje, average: c.realMedia, deviation: c.realDesvio, persistence: c.realPersist },
  };
  const key = JSON.stringify(input);
  // só refaz os sorteios quando uma premissa muda
  const r = useMemo(() => monteCarlo(input), [key]);
  if (rf.portfolioError) return <PortfolioError message={rf.portfolioError} />;
  if (!saved) return null;

  const field = (n: keyof Config) => (v: number | null) => setCfg({ [n]: v });
  const start = new Date(); start.setDate(1);
  const tx = (year: number) => { const d = new Date(start); d.setFullYear(d.getFullYear() + year); return d.getTime(); };
  const v = r.strategies[viewMode];
  const series = (k: "p10" | "p50" | "p90") => [{ x: tx(0), y: c.inicial }, ...v.years.map(a => ({ x: tx(a.year), y: a[k] }))];

  return (
    <div className="panel">
      <h2>Monte Carlo</h2>
      <div className="hint">Ninguém sabe a inflação e os juros dos próximos anos. Em vez de um cenário só, esta ferramenta sorteia {r.simulations.toLocaleString("pt-BR")} e mostra a faixa de resultados. Tudo em reais de hoje, já sem IR.</div>
      <form className="w-add proj-form" onSubmit={e => e.preventDefault()}>
        <NumberField label="Valor inicial (R$)" min="0" step="1000" value={c.inicial} onValue={field("inicial")} />
        <NumberField label="Aporte mensal, corrigido pela inflação (R$)" min="0" step="100" value={c.aporte} onValue={field("aporte")} />
        <NumberField label="Prazo (anos)" min="1" max="50" step="1" value={r.years} onValue={field("anos")} />
        <NumberField label="Meta em reais de hoje (R$)" min="0" step="10000" value={c.meta} onValue={field("meta")} />
        <NumberField label="Pós-fixado (% do CDI)" min="0" step="1" value={c.pctCdi} onValue={field("pctCdi")} />
        <NumberField label="IPCA+: juro real (% a.a.)" step="0.1" value={c.taxaIpca} onValue={field("taxaIpca")} />
        <NumberField label="Prefixado (% a.a.)" step="0.1" value={c.taxaPre} onValue={field("taxaPre")} />
      </form>
      <div className="hint">As taxas do IPCA+ e do prefixado são só exemplos: use as das ofertas que você está comparando, porque são elas que mais decidem qual se sai melhor.</div>
      <details>
        <summary>Premissas de inflação e juros</summary>
        <div className="hint">“Hoje” vem do Banco Central. Média, variação e persistência são pontos de partida, não previsões: mude e veja quanto o resultado depende deles. Persistência perto de 1 faz um ano ruim puxar os seguintes.</div>
        <form className="w-add proj-form" onSubmit={e => e.preventDefault()}>
          <NumberField label="Inflação hoje (% a.a.)" step="0.1" value={c.infHoje} onValue={field("infHoje")} />
          <NumberField label="Inflação média no longo prazo (%)" step="0.1" value={c.infMedia} onValue={field("infMedia")} />
          <NumberField label="Variação da inflação (p.p.)" min="0" step="0.1" value={c.infDesvio} onValue={field("infDesvio")} />
          <NumberField label="Persistência da inflação (0 a 0,99)" min="0" max="0.99" step="0.05" value={c.infPersist} onValue={field("infPersist")} />
          <NumberField label="Juro real hoje (% a.a.)" step="0.1" value={c.realHoje} onValue={field("realHoje")} />
          <NumberField label="Juro real médio no longo prazo (%)" step="0.1" value={c.realMedia} onValue={field("realMedia")} />
          <NumberField label="Variação do juro real (p.p.)" min="0" step="0.1" value={c.realDesvio} onValue={field("realDesvio")} />
          <NumberField label="Persistência do juro real (0 a 0,99)" min="0" max="0.99" step="0.05" value={c.realPersist} onValue={field("realPersist")} />
          <div className="quick"><button type="button" onClick={() => setCfg({ infHoje: null, infMedia: null, infDesvio: null, infPersist: null, realHoje: null, realMedia: null, realDesvio: null, realPersist: null })}>Restaurar premissas</button></div>
        </form>
      </details>
      <div className="table-wrap" style={{ marginTop: 12 }}><table className="w-table">
        <thead><tr><th className="txt-sm">Em {r.years} ano{r.years > 1 ? "s" : ""}</th><th>Ruim (10%)</th><th>Do meio (50%)</th><th>Bom (90%)</th><th>Chance de bater a meta</th><th>Chance de perder da inflação</th><th>Foi o melhor dos três</th></tr></thead>
        <tbody>{STRATEGIES.map(e => { const x = r.strategies[e]; return (
          <tr key={e}><td className="txt-sm">{NAMES[e]}</td><td>{money(x.end.p10)}</td><td><b>{money(x.end.p50)}</b></td><td>{money(x.end.p90)}</td>
            <td>{x.goalChance != null ? pc(x.goalChance) : "—"}</td><td>{pc(x.lossChance)}</td><td>{pc(x.bestChance)}</td></tr>
        ); })}</tbody>
      </table></div>
      <div className="status">Aplicado no período, em reais de hoje: {money(r.realInvested)}. Em 10% dos futuros o resultado fica abaixo da coluna “Ruim”, e em outros 10% acima da “Bom”.
        {" "}Nos sorteios, a inflação média do período ficou entre {brl(r.inflation.p10, 1)}% e {brl(r.inflation.p90, 1)}% ao ano, e o CDI entre {brl(r.cdi.p10, 1)}% e {brl(r.cdi.p90, 1)}% (8 em cada 10 casos).</div>
      <Segmented label="Investimento no gráfico" style={{ marginTop: 12 }} value={viewMode} onChange={setViewMode}
        options={STRATEGIES.map(e => [e, NAMES[e]] as const)} />
      <Legend items={[["Do meio", "var(--s1)"], ["Bom (90%)", "var(--s2)", true], ["Ruim (10%)", "var(--s3)", true]]} />
      <ChartBox label="Faixa de resultados ao longo dos anos" deps={[key, viewMode]} config={canvas => lineChartConfig(canvas, [
          { label: "Do meio", color: css("--s1"), data: series("p50") },
          { label: "Bom", color: css("--s2"), dash: [5, 4], data: series("p90") },
          { label: "Ruim", color: css("--s3"), dash: [5, 4], data: series("p10") },
        ], { fmtY: x => "R$ " + big(x), fmtTip: x => money(x), height: 230, fill: false })} />
      <div className="status">Limites: os sorteios não preveem crises, a taxa do IPCA+ e a do prefixado valem o prazo todo (sem vender antes nem marcar a mercado), não há risco de calote e o IR é o do prazo total. Os sorteios são fixos: as mesmas premissas sempre dão o mesmo resultado.</div>
    </div>
  );
}
