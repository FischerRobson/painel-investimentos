import { useHistory, useFixedIncome, formatTerm, isoBR, monthYear } from "../../lib/marketData";
import { usePortfolioPreference } from "../../lib/usePreference";
import { big, brl, money } from "../../lib/format";
import { nominalFromReal, REAL_RATE_ASSUMPTION, simulate } from "../../engine";
import { lineChartConfig, css } from "../../lib/charts";
import { Legend, NumberField, Input } from "../../components/Fields";
import { PortfolioError } from "../../components/PortfolioError";
import { ChartBox } from "../../components/ui/ChartBox";
import { Table } from "../../components/ui/Table";
import { Tile, Tiles } from "../../components/ui/Tiles";

type Config = { inicial?: number | null; aporte?: number | null; taxa?: number | null; inflacao?: number | null; meta?: number | null; renda?: number | null; real?: boolean };
const SIM_DEFAULT: Config = { aporte: 1000, meta: 1000000, renda: 5000, real: true };

export function CompoundSimulator() {
  const rf = useFixedIncome();
  const hist = useHistory();
  const [simulatorConfig, setSimulatorConfig] = usePortfolioPreference<Config>("simulador", SIM_DEFAULT);
  const [proj] = usePortfolioPreference<{ cdi?: number | null }>("projecao", {});
  if (rf.portfolioError) return <PortfolioError message={rf.portfolioError} />;
  if (!simulatorConfig || !hist.data && !hist.isError) return null;

  const histW = hist.data ?? {};
  const lastSnap = Object.keys(histW).sort().pop();
  const cur = rf.current;
  // default return = the CDI the fixed income projection uses (the projected one if the user changed it there, otherwise today's)
  const cdiProjection = cur ? proj?.cdi ?? +cur.cdi.toFixed(2) : null;
  const def = { inicial: lastSnap ? Math.round(histW[lastSnap].i) : 0, taxa: cdiProjection != null ? +cdiProjection.toFixed(2) : 12, inflacao: cur ? +cur.ipca.toFixed(2) : 4.5 };
  const cfg = { aporte: 1000, meta: 1000000, renda: 5000, real: true, ...simulatorConfig } as Config;
  for (const k of ["inicial", "taxa", "inflacao"] as const) if (cfg[k] == null) cfg[k] = def[k];
  const c = cfg as { inicial: number; aporte: number; taxa: number; inflacao: number; meta: number; renda: number; real: boolean };
  const sim = simulate({ initial: c.inicial, contribution: c.aporte, rate: c.taxa, inflation: c.inflacao, target: c.meta, income: c.renda, real: c.real });
  const horizon = Math.min(600, Math.max(120, Math.max(sim.targetMonth || 0, sim.incomeMonth || 0) + 24));
  const rows = sim.rows.slice(0, horizon + 1);
  const unit = c.real ? " (em reais de hoje)" : "";
  const milestones = [1, 5, 10, 15, 20, 25, 30, 40, 50].filter(a => a * 12 <= horizon);
  const start = new Date(); start.setDate(1);
  const tx = (m: number) => { const d = new Date(start); d.setMonth(d.getMonth() + m); return d.getTime(); };
  const field = (n: keyof Config) => (v: number | null) => setSimulatorConfig({ [n]: v });

  return (
    <div className="panel">
      <h2>Simulador de aportes</h2>
      <div className="hint">Quanto você terá aportando todo mês, e quando chega na sua meta de patrimônio ou de renda mensal.</div>
      <form className="w-add proj-form" onSubmit={e => e.preventDefault()}>
        <NumberField label="Valor inicial (R$)" min="0" step="100" value={c.inicial} onValue={field("inicial")} />
        <NumberField label="Aporte mensal (R$)" min="0" step="50" value={c.aporte} onValue={field("aporte")} />
        <NumberField label="Rentabilidade (% a.a.)" step="0.1" value={c.taxa} onValue={field("taxa")} />
        <NumberField label="Inflação (% a.a.)" step="0.1" value={c.inflacao} onValue={field("inflacao")} />
        <NumberField label="Meta de patrimônio (R$)" min="0" step="1000" value={c.meta} onValue={field("meta")} />
        <NumberField label="Renda mensal desejada (R$)" min="0" step="100" value={c.renda} onValue={field("renda")} />
        <label className="chk"><Input type="checkbox" checked={c.real} onChange={e => setSimulatorConfig({ real: e.target.checked })} /> Mostrar em reais de hoje (descontando a inflação)</label>
        <div className="quick">
          <button type="button" title="Volta valor inicial, rentabilidade e inflação para os valores atuais" onClick={() => setSimulatorConfig({ inicial: null, taxa: null, inflacao: null })}>Usar valores atuais</button>
          <button type="button" title="Rentabilidade que entrega 8% acima da inflação informada, em reais de hoje"
            onClick={() => setSimulatorConfig(s => ({ ...s, taxa: +nominalFromReal(REAL_RATE_ASSUMPTION, s.inflacao ?? def.inflacao).toFixed(2), real: true }))}>Premissa AUVP: 8% reais</button>
        </div>
      </form>
      <div className="hint">Padrões: valor inicial = seus investimentos {lastSnap ? `(${isoBR(lastSnap)})` : "(abra a Carteira para preencher)"}, rentabilidade = CDI atual, inflação = IPCA dos últimos 12 meses. Rendimento mensal {c.real ? "real" : "nominal"} usado: {brl(sim.r * 100, 3)}%.</div>
      <Tiles>
        <Tile label={<>Meta de {money(c.meta)}</>} value={sim.targetMonth != null ? formatTerm(sim.targetMonth) : "—"} detail={sim.targetMonth != null ? "em " + monthYear(sim.targetMonth) : "não atinge em 50 anos"} />
        <Tile label={<>Renda de {money(c.renda)}/mês</>} value={sim.incomeMonth != null ? formatTerm(sim.incomeMonth) : "—"} detail={sim.incomeMonth != null ? `em ${monthYear(sim.incomeMonth)}, com ${money(sim.rows[sim.incomeMonth].balance)}` : "não atinge em 50 anos"} />
        <Tile label={<>Em 10 anos{unit}</>} value={money(sim.rows[120].balance)} detail={<>aportado {money(sim.rows[120].contributed)} · rendimentos {money(sim.rows[120].balance - sim.rows[120].contributed)}</>} />
      </Tiles>
      <Legend items={[["Patrimônio" + unit, "var(--s1)"], ["Total aportado", "var(--s2)", true]]} />
      <ChartBox label="Evolução simulada do patrimônio" deps={[JSON.stringify(c), horizon]} config={canvas => lineChartConfig(canvas, [
          { label: "Patrimônio", color: css("--s1"), data: rows.map(r => ({ x: tx(r.m), y: r.balance })) },
          { label: "Total aportado", color: css("--s2"), dash: [5, 4], data: rows.map(r => ({ x: tx(r.m), y: r.contributed })) },
        ], { fmtY: v => "R$ " + big(v), fmtTip: v => money(v), height: 230 })} />
      <Table>
        <thead><tr><th>Prazo</th><th>Quando</th><th>Patrimônio</th><th>Total aportado</th><th>Rendimentos</th><th>Renda mensal possível</th></tr></thead>
        <tbody>{milestones.map(a => { const x = sim.rows[a * 12]; return (
          <tr key={a}><td>{a} ano{a > 1 ? "s" : ""}</td><td>{monthYear(a * 12)}</td><td><b>{money(x.balance)}</b></td><td>{money(x.contributed)}</td><td>{money(x.balance - x.contributed)}</td><td>{money(x.balance * sim.r * (1 - sim.margin))}</td></tr>
        ); })}</tbody>
      </Table>
      <div className="status">Simulação com rentabilidade constante, aporte no fim de cada mês e sem IR. "Renda mensal possível" = juros do mês{c.real ? " acima da inflação" : ""} menos 25% de margem para impostos e reinvestimento (regra do AUVP). Para uma simulação séria de longo prazo, o AUVP usa 8% ao ano acima da inflação.</div>
    </div>
  );
}
