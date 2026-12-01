import { Link } from "react-router";
import { isoBR, useFixedIncome } from "../../lib/dados";
import { usePortfolioPreference } from "../../lib/usePreference";
import { big, brl, money, pct } from "../../lib/formato";
import { addDays, addMonths, daysBetween, projectOne, fixedIncomeCalc, type BcbRates, type FixedIncomeHolding } from "../../motor";
import { crosshair, css, gridOpts, tickOpts, timeTicks, tooltipOpts } from "../../lib/graficos";
import { NumberField, TextField, Input, Select } from "../../components/Fields";
import { PortfolioError } from "../../components/PortfolioError";
import { PanelSkeleton } from "../../components/Skeletons";
import { ChartBox } from "../../components/ui/ChartBox";
import { ErrorPanel } from "../../components/ui/ErrorPanel";
import { Table } from "../../components/ui/Table";
import { Tile, Tiles } from "../../components/ui/Tiles";
import { todayIso } from "../../lib/todayIso";

type Config = { target?: string | null; cdi?: number | null; ipca?: number | null; reinvest?: boolean; only?: string | null };

export const fixedIncomeRate = (e: { idx: string; taxa: number }) =>
  e.idx === "cdi" ? `${brl(e.taxa, e.taxa % 1 ? 1 : 0)}% do CDI` : e.idx === "pre" ? `${brl(e.taxa)}% a.a.` : `IPCA + ${brl(e.taxa)}%`;

export function FixedIncomeProjection() {
  const rf = useFixedIncome();
  const [projectionConfig, setProjectionConfig] = usePortfolioPreference<Config>("projecao", { reinvest: true });
  if (rf.erroCarteira) return <PortfolioError message={rf.erroCarteira} />;
  if (!projectionConfig) return null;
  const fixedIncomeWeight = rf.titulos;
  if (!fixedIncomeWeight.length) return (
    <div className="panel"><h2>Projeção da renda fixa</h2>
      <div className="hint" style={{ marginTop: 8 }}>Você ainda não cadastrou títulos de renda fixa. Cadastre na página <Link to="/carteira">Carteira</Link> (aba "Renda fixa") para ver a projeção deles.</div></div>
  );
  if (!rf.rates && !rf.ratesErr) return <PanelSkeleton fields={3} tiles={3} chart text="Carregando as taxas do Banco Central…" />;
  if (!rf.rates) return (
    <div className="panel"><h2>Projeção da renda fixa</h2>
      <div className="err" style={{ marginTop: 8 }}>{rf.ratesErr}</div></div>
  );
  return <>
    {rf.ratesErr && <ErrorPanel>{rf.ratesErr}</ErrorPanel>}
    <ProjectionPanel fixedIncomeWeight={fixedIncomeWeight} rates={rf.rates} currentRates={rf.atuais!} config={projectionConfig} setConfig={setProjectionConfig} />
  </>;
}

function ProjectionPanel({ fixedIncomeWeight, rates, currentRates: cur, config: projectionConfig, setConfig: setProjectionConfig }: {
  fixedIncomeWeight: FixedIncomeHolding[]; rates: BcbRates; currentRates: { cdi: number; ipca: number }; config: Config; setConfig: (m: Partial<Config>) => void;
}) {
  const today = todayIso();
  const only = projectionConfig.only && fixedIncomeWeight.some(x => x.id === projectionConfig.only) ? projectionConfig.only : null;
  const cfg = {
    target: projectionConfig.target && projectionConfig.target > today ? projectionConfig.target : addMonths(today, 12),
    cdi: projectionConfig.cdi ?? +cur.cdi.toFixed(2), ipca: projectionConfig.ipca ?? +cur.ipca.toFixed(2),
    reinvest: projectionConfig.reinvest !== false,
  };
  const rf = (only ? fixedIncomeWeight.filter(r => r.id === only) : fixedIncomeWeight).map(e => ({ ...e, calc: fixedIncomeCalc(e, rates, today) }));
  const netNow = rf.reduce((a, r) => a + (r.calc?.liquido || 0), 0);
  const per = rf.map(r => ({ r, p: projectOne(r, cfg.target, cfg, rates, today) }));
  const totalNet = per.reduce((a, x) => a + x.p.liquido, 0);
  const totalTax = per.reduce((a, x) => a + x.p.ir, 0);
  // pontos do gráfico: semanal até 4 meses, mensal até 10 anos, trimestral acima
  const span = daysBetween(today, cfg.target);
  const pts: string[] = [];
  for (let i = 0, d = today; d < cfg.target; i++) {
    pts.push(d);
    d = span <= 120 ? addDays(today, 7 * (i + 1)) : addMonths(today, (span <= 3650 ? 1 : 3) * (i + 1));
  }
  pts.push(cfg.target);
  const series = pts.map(d => ({ x: new Date(d + "T12:00:00").getTime(), y: d === today ? netNow : rf.reduce((a, r) => a + projectOne(r, d, cfg, rates, today).liquido, 0) }));
  const yrs = span / 365;

  return (
    <div className="panel">
      <h2>Projeção da renda fixa</h2>
      <div className="hint">Quanto seus títulos de renda fixa vão valer numa data futura.</div>
      <form className="w-add proj-form" onSubmit={e => e.preventDefault()}>
        <label>Títulos<Select value={only ?? ""} onChange={e => setProjectionConfig({ only: e.target.value || null })}>
          <option value="">Todos os títulos ({fixedIncomeWeight.length})</option>
          {fixedIncomeWeight.map(x => <option key={x.id} value={x.id}>{x.nome} · {x.tipo}</option>)}
        </Select></label>
        <TextField label="Quanto terei em" type="date" min={addDays(today, 1)} value={cfg.target} onValue={v => setProjectionConfig({ target: v || null })} />
        <NumberField label="CDI projetado (% a.a.)" step="0.01" value={cfg.cdi} onValue={v => setProjectionConfig({ cdi: v })} />
        <NumberField label="IPCA projetado (% a.a.)" step="0.01" value={cfg.ipca} onValue={v => setProjectionConfig({ ipca: v })} />
        <label className="chk"><Input type="checkbox" checked={cfg.reinvest} onChange={e => setProjectionConfig({ reinvest: e.target.checked })} /> Reaplicar títulos que vencerem a 100% do CDI</label>
        <div className="quick">
          {([[6, "6 meses"], [12, "1 ano"], [24, "2 anos"], [60, "5 anos"]] as const).map(([m, l]) => (
            <button key={m} type="button" onClick={() => setProjectionConfig({ target: addMonths(todayIso(), m) })}>{l}</button>
          ))}
          <button type="button" title="Volta CDI e IPCA para os valores atuais" onClick={() => setProjectionConfig({ cdi: null, ipca: null })}>Usar taxas atuais</button>
        </div>
      </form>
      <div className="hint">Premissas atuais: CDI {brl(cur.cdi)}% a.a. (taxa do último dia útil) e IPCA {brl(cur.ipca)}% nos últimos 12 meses. "Líquido" = o que você receberia resgatando nessa data, já descontado o IR.</div>
      <Tiles>
        <Tile label={<>Em {isoBR(cfg.target)} você terá</>} value={money(totalNet)} detail={<>líquido de IR · hoje {money(netNow)}</>} />
        <div className="tile"><div className="k">Vai render até lá</div><div className="v up">+{money(totalNet - netNow)}</div>
          <div className="s">{netNow ? pct((totalNet / netNow - 1) * 100) : "—"} em {yrs >= 1 ? brl(yrs, 1) + " ano" + (yrs >= 2 ? "s" : "") : span + " dias"}</div></div>
        <Tile label="IR estimado" value={money(totalTax)} detail="total descontado no resgate" />
      </Tiles>
      <ChartBox label="Evolução projetada da renda fixa" deps={[JSON.stringify(series)]} config={canvas => projectionChartConfig(canvas, series)} />
      <Table>
        <thead><tr><th>Título</th><th>Rentabilidade</th><th>Vencimento</th><th>Líquido hoje</th><th>Bruto em {isoBR(cfg.target)}</th><th>IR</th><th>Líquido em {isoBR(cfg.target)}</th><th>Observação</th></tr></thead>
        <tbody>{[...per].sort((a, b) => b.p.liquido - a.p.liquido).map(({ r, p }) => (
          <tr key={r.id}>
            <td><span className="tk">{r.nome}</span> <span className="muted">{r.tipo}</span></td>
            <td>{fixedIncomeRate(r)}</td><td>{r.venc ? isoBR(r.venc) : "—"}</td>
            <td>{money(r.calc.liquido)}</td><td>{money(p.bruto)}</td>
            <td>{r.isento && !p.venceAntes ? <span className="muted">isento</span> : money(p.ir)}</td>
            <td><b>{money(p.liquido)}</b></td>
            <td className="muted">{p.venceAntes ? (cfg.reinvest ? `vence em ${isoBR(p.end)}, reaplicado a 100% CDI` : `vence em ${isoBR(p.end)}, valor parado`) : ""}</td>
          </tr>
        ))}</tbody>
      </Table>
      <div className="status">É uma estimativa: supõe CDI e IPCA constantes até a data e não desconta feriados. Ações, FIIs e cripto não entram na projeção.</div>
    </div>
  );
}

function projectionChartConfig(canvas: HTMLCanvasElement, series: { x: number; y: number }[]) {
  const min = series[0].x, max = series[series.length - 1].x;
  const c = css("--s2");
  const gradient = canvas.getContext("2d")?.createLinearGradient(0, 0, 0, 220);
  gradient?.addColorStop(0, c + "33"); gradient?.addColorStop(1, c + "00");
  return {
    type: "line" as const,
    data: { datasets: [{ data: series, borderColor: c, backgroundColor: gradient ?? c, fill: true, borderWidth: 2, pointRadius: 0,
      pointHoverRadius: 4, pointHoverBackgroundColor: c, pointHoverBorderColor: css("--surface"), pointHoverBorderWidth: 2, tension: 0.2 }] },
    options: {
      maintainAspectRatio: false, animation: false as const, parsing: false as const,
      interaction: { mode: "index" as const, intersect: false },
      plugins: { legend: { display: false }, tooltip: { ...tooltipOpts(), displayColors: false,
        callbacks: { title: (i: { parsed: { x: number | null } }[]) => new Date(i[0].parsed.x ?? 0).toLocaleDateString("pt-BR"), label: (i: { parsed: { y: number | null } }) => money(i.parsed.y ?? 0) + " líquido" } } },
      scales: {
        x: { type: "linear" as const, min, max, grid: { display: false }, border: { color: css("--border") }, ticks: { ...tickOpts(), maxTicksLimit: 6, callback: timeTicks(min, max) } },
        y: { grid: gridOpts(), border: { display: false }, ticks: { ...tickOpts(), maxTicksLimit: 5, callback: (v: string | number) => "R$ " + big(Number(v)) } },
      },
    },
    plugins: [crosshair],
  };
}
