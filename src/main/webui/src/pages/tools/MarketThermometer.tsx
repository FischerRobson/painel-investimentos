import { Fragment } from "react";
import { isoBR, useThermometer, type ThermometerData } from "../../lib/marketData";
import { brl } from "../../lib/format";
import { trailing12, annualCdi, realRate } from "../../engine";
import { lineChartConfig, css, type LineSeries } from "../../lib/charts";
import { Legend } from "../../components/Fields";
import { PanelSkeleton } from "../../components/Skeletons";
import { ChartBox } from "../../components/ui/ChartBox";
import { ErrorPanel } from "../../components/ui/ErrorPanel";
import { Table } from "../../components/ui/Table";
import { Tile, Tiles } from "../../components/ui/Tiles";

const xy = (pairs: [string, number][]) => pairs.map(([d, v]) => ({ x: new Date(d + "T12:00:00").getTime(), y: v }));
const isoMonthYear = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("pt-BR", { month: "short", year: "numeric" });

export function MarketThermometer() {
  const q = useThermometer();
  if (q.isPending) return <PanelSkeleton tiles={4} chart rows={3} text="Carregando as taxas do Banco Central…" />;
  if (!q.data || !q.data.ipca?.length) return <ErrorPanel>{q.error?.message || "Sem dados de inflação no Banco Central agora."}</ErrorPanel>;
  return <ThermometerContent thermometer={q.data} />;
}

function ThermometerContent({ thermometer }: { thermometer: ThermometerData }) {
  const ipca = thermometer.ipca, selic = thermometer.selic || [], cdi = thermometer.cdi || [];
  const ipca12 = trailing12(ipca.map(([date, value]) => ({ date, value })));
  const ult = ipca[ipca.length - 1], ult12 = ipca12[ipca12.length - 1];
  const lastSelic = selic[selic.length - 1], lastCdi = cdi[cdi.length - 1];
  let i = selic.length - 1;
  while (i > 0 && selic[i - 1][1] === lastSelic[1]) i--;
  const selicSince = selic[i][0];
  const lastAnnualCdi = annualCdi(lastCdi[1]);
  const real = realRate(lastSelic[1], ult12.value);

  // Annualized CDI, monthly average (there are ~2,500 daily points)
  const byMonth = new Map<string, { s: number; n: number; d: string }>();
  for (const [d, v] of cdi) { const k = d.slice(0, 7); const a = byMonth.get(k) || { s: 0, n: 0, d }; a.s += annualCdi(v); a.n++; byMonth.set(k, a); }
  const monthlyCdi: [string, number][] = [...byMonth.values()].map(a => [a.d, a.s / a.n]);
  const ipca12Pairs: [string, number][] = ipca12.map(p => [p.date, p.value]);

  const focus = thermometer.focus || [];
  const years = [...new Set(focus.map(f => String(f.ano)))].sort();
  const match = (ind: string, year: string) => focus.find(f => f.indicador === ind && String(f.ano) === year);
  const band = (f?: { mediana: number; minimo: number; maximo: number }) => f
    ? <><b>{brl(f.mediana)}%</b><br /><span className="muted" style={{ fontSize: 12 }}>faixa {brl(f.minimo)} a {brl(f.maximo)}</span></>
    : <span className="muted">—</span>;
  const chartInfo = (label: string, datasets: LineSeries[]) => (
    <ChartBox style={{ height: 200 }} label={label} deps={[datasets.map(d => d.data.length).join()]} config={canvas => lineChartConfig(canvas, datasets,
        { fill: false, fmtY: v => brl(v, 1) + "%", fmtTip: v => brl(v, 2) + "%", height: 200 })} />
  );

  return (
    <div className="panel">
      <h2>Termômetro econômico</h2>
      <div className="hint">Números realizados do Banco Central: o que já aconteceu. A seção de expectativas, mais abaixo, é outra coisa.</div>
      <Tiles>
        <Tile label="IPCA em 12 meses" value={<>{brl(ult12.value)}%</>} detail={<>até {isoMonthYear(ult12.date)} · mês: {brl(ult[1])}%</>} />
        <Tile label="Selic meta" value={<>{brl(lastSelic[1])}% a.a.</>} detail={<>desde {isoBR(selicSince)}</>} />
        <Tile label="CDI anualizado" value={<>{brl(lastAnnualCdi)}% a.a.</>} detail={<>último dia útil: {isoBR(lastCdi[0])}</>} />
        <Tile label="Juro real" value={<>{brl(real)}% a.a.</>} detail="Selic contra IPCA de 12 meses · estimativa de referência" />
      </Tiles>
      <div className="status">Dados realizados: IPCA até {isoMonthYear(ult[0])}; Selic e CDI até {isoBR(lastCdi[0])}. Fonte: Banco Central (SGS 433, 432 e 12).</div>

      <div className="tm-chart"><h3>IPCA mensal</h3>
        {chartInfo("IPCA mensal", [{ label: "IPCA mensal", color: css("--s2"), data: xy(ipca) }])}</div>
      <div className="tm-chart"><h3>IPCA em 12 meses</h3>
        {chartInfo("IPCA acumulado em 12 meses", [{ label: "IPCA em 12 meses", color: css("--s2"), data: xy(ipca12Pairs) }])}</div>
      <div className="tm-chart"><h3>Juros: Selic meta e CDI anualizado</h3>
        <Legend items={[["Selic meta", "var(--s1)"], ["CDI anualizado (média mensal)", "var(--s3)"]]} />
        {chartInfo("Selic meta e CDI anualizado", [{ label: "Selic meta", color: css("--s1"), data: xy(selic) }, { label: "CDI anualizado", color: css("--s3"), data: xy(monthlyCdi) }])}</div>
      <div className="tm-chart"><h3>Juros × inflação</h3>
        <Legend items={[["Selic meta", "var(--s1)"], ["IPCA em 12 meses", "var(--s2)"]]} />
        {chartInfo("Selic meta contra IPCA em 12 meses", [{ label: "Selic meta", color: css("--s1"), data: xy(selic) }, { label: "IPCA em 12 meses", color: css("--s2"), data: xy(ipca12Pairs) }])}</div>

      <div className="focus-box">
        <h3>Expectativas do mercado <span className="focus-tag">projeção</span></h3>
        <div className="hint" style={{ marginBottom: 8 }}>Boletim Focus{thermometer.focusData ? " de " + isoBR(thermometer.focusData) : ""}: o que analistas esperam para o fim de cada ano. Não é o que aconteceu. Mostra a mediana e a faixa de respostas (mínima a máxima).</div>
        {thermometer.focusErro ? <div className="err">{thermometer.focusErro}</div>
          : !years.length ? <div className="muted">Nenhuma expectativa publicada agora.</div>
          : <Table>
              <thead><tr><th>Ano</th><th>IPCA</th><th>Selic (fim do ano)</th></tr></thead>
              <tbody>{years.map(a => <Fragment key={a}><tr><td><b>{a}</b></td><td>{band(match("IPCA", a))}</td><td>{band(match("Selic", a))}</td></tr></Fragment>)}</tbody>
            </Table>}
      </div>
    </div>
  );
}
