import { Link } from "react-router";
import { isoBR, useFixedIncome, useTreasury } from "../../lib/marketData";
import { usePreference } from "../../lib/usePreference";
import { big, brl, money, pct, signCls } from "../../lib/format";
import { incomeTaxRate, yearsFromNow, ipcaFactor, fixedRateFactor, breakEvenIpca, ipcaVsFixed, closestTreasury } from "../../engine";
import { lineChartConfig, css } from "../../lib/charts";
import { Legend, NumberField, Input } from "../../components/Fields";
import { ChartBox } from "../../components/ui/ChartBox";
import { Table } from "../../components/ui/Table";
import { Tile, Tiles } from "../../components/ui/Tiles";
import { todayIso } from "../../lib/todayIso";

type Config = { valor?: number; anos?: number; pre?: number; real?: number; ipca?: number };

export function IpcaVsFixedRate() {
  const { current: cur } = useFixedIncome();
  const treasury = useTreasury().data;
  const [ipcaConfig, setIpcaConfig] = usePreference<Config>("ipcaPre", {});
  const cfg = { valor: 10000, anos: 5, pre: 12, real: 6.5, ...ipcaConfig } as Required<Config>;
  if (cfg.ipca == null) cfg.ipca = cur ? +cur.ipca.toFixed(2) : 4.5;
  // an empty field leaves the preference (back to the default)
  const field = (n: keyof Config) => (v: number | null) => setIpcaConfig(c => { const x = { ...c }; if (v == null) delete x[n]; else x[n] = v; return x; });
  const setIpca = (v: number) => setIpcaConfig({ ipca: Math.round(v * 1e4) / 1e4 });
  const target = yearsFromNow(todayIso(), cfg.anos || 1);
  const treasuryFixed = closestTreasury(treasury, "Tesouro Prefixado", target), treasuryIpca = closestTreasury(treasury, "Tesouro IPCA+", target);
  const usesTreasury = treasuryFixed && treasuryIpca && cfg.pre === treasuryFixed.taxaCompra && cfg.real === treasuryIpca.taxaCompra;

  return (
    <div className="panel">
      <h2>IPCA+ × Prefixado</h2>
      <div className="hint">Um <Link to="/glossario#tesouro-prefixado">Prefixado</Link> paga uma taxa fixa; um <Link to="/glossario#tesouro-ipca">IPCA+</Link> paga a inflação mais um juro real.
        {" "}Qual dos dois rende mais depende da inflação média até o vencimento. Arraste a inflação e veja quem ganha.</div>
      <form className="w-add proj-form" onSubmit={e => e.preventDefault()}>
        <NumberField label="Valor investido (R$)" min="0" step="100" value={cfg.valor} onValue={field("valor")} onTyping />
        <NumberField label="Prazo até o vencimento (anos)" min="0.5" max="40" step="0.5" value={cfg.anos} onValue={field("anos")} onTyping />
        <NumberField label="Prefixado (% a.a.)" min="0" step="0.01" value={cfg.pre} onValue={field("pre")} onTyping />
        <NumberField label="IPCA+: juro real (% a.a.)" min="0" step="0.01" value={cfg.real} onValue={field("real")} onTyping />
        <label className="ip-slider">Inflação média que você espera (IPCA % a.a.): <b>{brl(cfg.ipca)}%</b>
          <Input type="range" min="0" max="15" step="0.01" value={cfg.ipca} onChange={e => field("ipca")(Number(e.target.value))} />
        </label>
        <div className="quick">
          {[1, 2, 5, 10, 20].map(a => <button key={a} type="button" onClick={() => setIpcaConfig({ anos: a })}>{a} ano{a > 1 ? "s" : ""}</button>)}
          <button type="button" onClick={() => setIpca(breakEvenIpca(cfg.pre, cfg.real))}>Inflação de equilíbrio</button>
          {cur && <button type="button" title="IPCA acumulado nos últimos 12 meses" onClick={() => setIpca(cur.ipca)}>IPCA atual ({brl(cur.ipca)}%)</button>}
          {treasuryFixed && treasuryIpca && <button type="button" title="Taxas de compra do Tesouro Direto com vencimento mais perto do prazo"
            onClick={() => setIpcaConfig({ pre: treasuryFixed.taxaCompra!, real: treasuryIpca.taxaCompra! })}>Taxas do Tesouro hoje</button>}
        </div>
      </form>
      {usesTreasury && <div className="hint">Taxas do Tesouro Direto em {isoBR(treasury!.data)}: {treasuryFixed.tipo} {treasuryFixed.vencimento.slice(0, 4)} e {treasuryIpca.tipo} {treasuryIpca.vencimento.slice(0, 4)}
        {treasuryFixed.vencimento !== treasuryIpca.vencimento ? " (vencimentos diferentes: o Tesouro não tem os dois no mesmo ano)" : ""}.</div>}
      <ComparisonResult config={cfg} />
    </div>
  );
}

function ComparisonResult({ config: cfg }: { config: Required<Config> }) {
  if (!(cfg.valor > 0) || !(cfg.anos > 0) || cfg.pre < 0 || cfg.real < 0) {
    return <div className="hint" style={{ marginTop: 10 }}>Preencha valor, prazo e as duas taxas para ver a comparação.</div>;
  }
  const r = ipcaVsFixed({ amount: cfg.valor, years: cfg.anos, pre: cfg.pre, real: cfg.real, ipca: cfg.ipca });
  const eq = r.breakEven;
  // inflation comes rounded (0.01 slider): within half a hundredth of the break-even counts as a tie
  const near = (ipca: number) => Math.abs(ipca - eq) < 0.006;
  const winner = near(cfg.ipca) ? "empate" : r.winner;
  const fixedRateName = `Prefixado ${brl(cfg.pre)}%`, ipcaName = `IPCA + ${brl(cfg.real)}%`;
  const term = cfg.anos === 1 ? "1 ano" : brl(cfg.anos, cfg.anos % 1 ? 1 : 0) + " anos";
  const wins = { pre: "Prefixado", ipca: "IPCA+", empate: "Empate" }[winner];
  const base = Math.min(r.pre.net, r.ipca.net);
  // inflation scenarios: fixed ones + break-even + the chosen one
  // the break-even goes in exact (rounded, a "tie" would show a few cents of difference)
  const ipcaList = [...new Set([3, 4, 6, 8, cfg.ipca].map(v => Math.round(v * 100) / 100))].filter(v => !near(v)).concat(eq).sort((a, b) => a - b);

  const months = Math.max(1, Math.round(cfg.anos * 12));
  const start = new Date(); start.setDate(1);
  const tx = (m: number) => { const d = new Date(start); d.setMonth(d.getMonth() + m); return d.getTime(); };
  const pts = (f: (years: number) => number) => Array.from({ length: months + 1 }, (_, m) => ({ x: tx(m), y: cfg.valor * f(m / 12) }));

  return <>
    <Tiles>
      <Tile label="Inflação de equilíbrio" value={<>{brl(eq)}% a.a.</>} detail="acima disso o IPCA+ ganha; abaixo, o Prefixado" />
      <Tile label={<>{fixedRateName} em {term}</>} value={money(r.pre.net)} detail={<>líquido de IR · {money(r.pre.real)} em reais de hoje</>} />
      <Tile label={<>{ipcaName} com IPCA de {brl(cfg.ipca)}%</>} value={money(r.ipca.net)} detail={<>líquido de IR · {money(r.ipca.real)} em reais de hoje</>} />
      <Tile label={<>Com IPCA de {brl(cfg.ipca)}%, quem ganha</>} value={wins} tone={winner === "empate" ? "" : "up"} detail={winner === "empate" ? "os dois rendem o mesmo" : `+${money(Math.abs(r.difference))} líquido (${pct(Math.abs(r.difference) / base * 100)})`} />
    </Tiles>
    <Legend items={[[fixedRateName, "var(--s1)"], [`${ipcaName} com IPCA de ${brl(cfg.ipca)}%`, "var(--s2)"], ["Valor investido", "var(--text-3)", true]]} />
    <ChartBox label="Valor bruto acumulado do Prefixado e do IPCA+ até o vencimento" deps={[cfg.valor, cfg.anos, cfg.pre, cfg.real, cfg.ipca]} config={canvas => lineChartConfig(canvas, [
        { label: fixedRateName, color: css("--s1"), data: pts(a => fixedRateFactor(cfg.pre, a)) },
        { label: `${ipcaName} (IPCA ${brl(cfg.ipca)}%)`, color: css("--s2"), data: pts(a => ipcaFactor(cfg.real, cfg.ipca, a)) },
        { label: "Valor investido", color: css("--text-3"), dash: [5, 4], data: pts(() => 1) },
      ], { fill: false, fmtY: v => "R$ " + big(v), fmtTip: v => money(v), height: 230 })} />
    <h3>Cenários de inflação</h3>
    <Table>
      <thead><tr><th>IPCA médio (a.a.)</th><th>{fixedRateName}</th><th>{ipcaName}</th><th>IPCA+ − Prefixado</th><th>Quem ganha</th></tr></thead>
      <tbody>{ipcaList.map(ipca => {
        const x = ipcaVsFixed({ amount: cfg.valor, years: cfg.anos, pre: cfg.pre, real: cfg.real, ipca });
        const isEq = near(ipca), on = near(cfg.ipca) ? isEq : ipca === Math.round(cfg.ipca * 100) / 100;
        const who = isEq ? "Empate" : x.winner === "ipca" ? "IPCA+" : "Prefixado";
        return (
          <tr key={ipca} className={on ? "on-row" : ""}>
            <td>{brl(ipca)}%{isEq && <> <span className="muted">equilíbrio</span></>}{on && !isEq && <> <span className="muted">sua escolha</span></>}</td>
            <td>{money(x.pre.net)}</td><td>{money(x.ipca.net)}</td>
            <td className={isEq ? "muted" : signCls(x.difference)}>{isEq ? "—" : (x.difference > 0 ? "+" : "−") + money(Math.abs(x.difference))}</td>
            <td><b>{who}</b></td>
          </tr>
        );
      })}</tbody>
    </Table>
    <div className="status">Valores no vencimento, líquidos de IR ({brl(incomeTaxRate(Math.round(cfg.anos * 365)) * 100, 1)}% para {term}). O gráfico mostra o valor bruto.
      {" "}Como os dois títulos pagam a mesma alíquota no mesmo prazo, o IR não muda a inflação de equilíbrio.
      {" "}Conta simplificada: inflação constante (média geométrica), capitalização anual, sem a taxa de custódia da B3 e sem as convenções de dias úteis e de VNA do Tesouro.
      {" "}Vender antes do vencimento muda tudo: o preço passa a depender da taxa de mercado do dia (<Link to="/glossario#marcacao-a-mercado">marcação a mercado</Link>).</div>
  </>;
}
