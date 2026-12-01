import { useState } from "react";
import { Link } from "react-router";
import { thermometerScenario, isoBR, useFixedIncome, useThermometer, useTreasury } from "../../lib/dados";
import { usePreference } from "../../lib/usePreference";
import { brl, money, signCls } from "../../lib/formato";
import { addDays, cdiFromSelic, calendarDaysBetween, ipcaPeriodFactor, markToMarket, closestTreasury, type ScenarioMode } from "../../motor";
import { NumberField, TextField, Select } from "../../components/Fields";
import { FIXED_INCOME_SCENARIOS, RATE_TEXT } from "./FixedIncomeComparator";
import { PanelSkeleton } from "../../components/Skeletons";
import { Table } from "../../components/ui/Table";
import { Tile, Tiles } from "../../components/ui/Tiles";
import { todayIso } from "../../lib/todayIso";

type Config = {
  tipo: "Tesouro IPCA+" | "Tesouro Prefixado"; qtd: number | null; pu: number | null; taxa: number | null;
  dataCompra: string; dataVenc: string; dataAnal: string | null; taxaMerc: number | null; reinv: number | null; modo: ScenarioMode;
  carteiraId?: string;
};
const EXAMPLE = { tipo: "Tesouro IPCA+", qtd: 1, pu: 1000, taxa: 6, dataCompra: "2024-01-02", dataVenc: "2035-05-15", dataAnal: null, taxaMerc: null, reinv: 100 } as const;

export function MarkToMarket() {
  const termItem = useThermometer();
  const rf = useFixedIncome();
  const treasury = useTreasury().data;
  const [mkCfg, setMarkConfig] = usePreference<Config>("marcacao", { ...EXAMPLE, modo: "base" });
  const [msg, setMsg] = useState("");
  const [chosenItem, setChosenItem] = useState("");
  if (termItem.isPending) return <PanelSkeleton campos={4} tiles={3} grafico texto="Carregando as taxas do Banco Central…" />;

  const t = termItem.data;
  const today = todayIso();
  const ipca = mkCfg.tipo === "Tesouro IPCA+";
  const qty = mkCfg.qtd ?? 0, unitPrice = mkCfg.pu ?? 0, rate = mkCfg.taxa ?? 0, reinvest = mkCfg.reinv ?? 0;
  const analysisDate = mkCfg.dataAnal && mkCfg.dataAnal > mkCfg.dataCompra ? mkCfg.dataAnal : today;
  const yearsLeft = Math.max(1, Math.ceil(calendarDaysBetween(today, mkCfg.dataVenc) / 365));
  const scenario = thermometerScenario(t, yearsLeft, mkCfg.modo);
  const monthly = (t?.ipca || []).map(([date, value]) => ({ date, value }));
  const accrHoje = ipca ? ipcaPeriodFactor(monthly, mkCfg.dataCompra, analysisDate, scenario.ipca ?? 0) : 1;
  const accrVenc = ipca ? ipcaPeriodFactor(monthly, mkCfg.dataCompra, mkCfg.dataVenc, scenario.ipca ?? 0) : 1;
  const marketRate = mkCfg.taxaMerc ?? rate;
  const calc = (tm: number) => (scenario.selic == null || scenario.ipca == null) ? null : markToMarket({
    qtd: qty, puCompra: unitPrice, taxaCont: rate, taxaMerc: tm, dataCompra: mkCfg.dataCompra,
    dataAnalise: analysisDate, dataVenc: mkCfg.dataVenc, accrHoje, accrVenc, cdiTaxa: cdiFromSelic(scenario.selic), reinvestPct: reinvest });
  const r = calc(marketRate);
  const rateText = (x: number) => ipca ? `IPCA + ${brl(x)}%` : `${brl(x)}% a.a.`;
  const valid = r && qty > 0 && unitPrice > 0;
  const best = r ? (r.diferenca > 0 ? "Vender e reaplicar" : "Manter até o vencimento") : "";
  const sensitivity = [-1, 0, 1, 2].map(d => { const tx = rate + d; return { t: tx, x: calc(tx) }; }).filter(o => o.x);
  // Prefixados e IPCA+ da carteira ainda vigentes: o formulário é preenchido a partir do título
  const aliveOnes = rf.titulos.filter(x => x.venc && x.venc > today && (x.idx === "pre" || x.idx === "ipca"));
  // Taxa de mercado de verdade: a de resgate (venda) do título do Tesouro com o vencimento mais perto
  const ref = closestTreasury(treasury, mkCfg.tipo, mkCfg.dataVenc, "venda");
  const refText = ref && `${ref.tipo} ${ref.vencimento.slice(0, 4)}${ref.vencimento === mkCfg.dataVenc ? "" : " (vencimento mais próximo)"}, taxa de resgate em ${isoBR(treasury!.data)}`;

  const field = (n: keyof Config) => (v: number | null) => setMarkConfig({ [n]: v } as Partial<Config>);
  const useMine = () => {
    const item = rf.titulos.find(x => String(x.id) === (chosenItem || String(aliveOnes[0]?.id)));
    if (!item || !item.venc) return;
    const kind = item.idx === "ipca" ? "Tesouro IPCA+" : "Tesouro Prefixado";
    // Título do Tesouro na carteira: a taxa de mercado já vem do Tesouro Direto; outros (CDB, debênture) começam na contratada
    const fromTreasury = /tesouro/i.test(item.tipo) ? closestTreasury(treasury, kind, item.venc, "venda") : null;
    // O título inteiro entra como 1 unidade de preço igual ao valor aplicado; as contas são lineares, então o resultado vale para o total
    setMarkConfig({ tipo: kind, qtd: 1, pu: item.aplicado, taxa: item.taxa,
      dataCompra: item.data, dataVenc: item.venc, dataAnal: todayIso(), taxaMerc: fromTreasury?.taxaVenda ?? null, carteiraId: item.id });
    setMsg(`${item.nome}: tratado como 1 título de ${money(item.aplicado)} comprado em ${isoBR(item.data)}. ` + (fromTreasury
      ? `A taxa de mercado é a de resgate do ${fromTreasury.tipo} ${fromTreasury.vencimento.slice(0, 4)} em ${isoBR(treasury!.data)} (${brl(fromTreasury.taxaVenda!)}%).`
      : "A taxa de mercado começa igual à contratada; ajuste para ver o efeito da taxa de hoje."));
  };

  return (
    <div className="panel">
      <h2>Marcação a mercado</h2>
      <div className="hint">Quanto você receberia vendendo o título hoje, e se compensa mais que manter até o vencimento. A taxa de mercado é a que um título equivalente paga hoje; se ela subir, o preço do título cai.</div>
      <h3>Seu investimento</h3>
      {aliveOnes.length
        ? <div style={{ display: "flex", flexWrap: "wrap", gap: 8, maxWidth: "100%" }}>
            <Select style={{ flex: "1 1 260px", minWidth: 0, maxWidth: "100%" }} value={chosenItem || String(aliveOnes[0].id)} onChange={e => setChosenItem(e.target.value)} aria-label="Título da carteira">
              {aliveOnes.map(x => <option key={x.id} value={x.id}>{x.nome} · {x.tipo} · {RATE_TEXT(x)} · vence {isoBR(x.venc)}</option>)}
            </Select>
            <button type="button" onClick={useMine}>Usar este título</button>
          </div>
        : <div className="hint">Nenhum prefixado ou IPCA+ vigente na carteira. Cadastre em Carteira › Renda fixa.</div>}
      {msg && <div className="status">{msg}</div>}

      <form className="w-add proj-form" onSubmit={e => e.preventDefault()}>
        <label>Título<Select value={mkCfg.tipo} onChange={e => {
          const kind = e.target.value as Config["tipo"];
          setMarkConfig({ tipo: kind, taxa: kind === "Tesouro Prefixado" ? 12 : 6, taxaMerc: null }); // taxa-padrão de cada título
        }}>{["Tesouro IPCA+", "Tesouro Prefixado"].map(x => <option key={x}>{x}</option>)}</Select></label>
        <NumberField rotulo="Quantidade de títulos" min="0" step="1" valor={mkCfg.qtd} onValor={field("qtd")} />
        <NumberField rotulo="Preço de compra por título (R$)" min="0" step="0.01" valor={mkCfg.pu} onValor={field("pu")} />
        <NumberField rotulo={ipca ? "Taxa contratada (IPCA + % a.a.)" : "Taxa contratada (% a.a.)"} step="0.01" valor={mkCfg.taxa} onValor={field("taxa")} />
        <TextField rotulo="Data de compra" type="date" valor={mkCfg.dataCompra} onValor={v => setMarkConfig({ dataCompra: v })} />
        <TextField rotulo="Vencimento" type="date" min={addDays(today, 1)} valor={mkCfg.dataVenc} onValor={v => setMarkConfig({ dataVenc: v })} />
        <TextField rotulo="Data da análise" type="date" min={mkCfg.dataCompra} max={mkCfg.dataVenc} valor={analysisDate} onValor={v => setMarkConfig({ dataAnal: v })} />
        <NumberField rotulo={"Taxa de mercado hoje" + (ipca ? " (IPCA + % a.a.)" : " (% a.a.)")} step="0.01" valor={marketRate} onValor={field("taxaMerc")} />
        <NumberField rotulo="Reaplicar a % do CDI" min="0" step="1" valor={mkCfg.reinv} onValor={field("reinv")} />
        <label>Cenário (Focus)<Select value={mkCfg.modo} onChange={e => setMarkConfig({ modo: e.target.value as ScenarioMode })}>
          {Object.entries(FIXED_INCOME_SCENARIOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select></label>
        <div className="quick">
          <button type="button" onClick={() => setMarkConfig({ ...EXAMPLE })}>Carregar exemplo</button>
          <button type="button" title="Volta a taxa de mercado para a taxa contratada" onClick={() => setMarkConfig({ taxaMerc: null })}>Taxa de mercado = contratada</button>
          {ref && <button type="button" title={refText!} onClick={() => setMarkConfig({ taxaMerc: ref.taxaVenda })}>Taxa do Tesouro hoje ({brl(ref.taxaVenda!)}%)</button>}
        </div>
        {ref && <div className="hint">Referência: {refText}{treasury?.stale ? ` · fonte fora do ar, dados salvos em ${treasury.stale}` : ""}.</div>}
      </form>

      {valid ? <>
        <Tiles style={{ marginTop: 14 }}>
          <Tile label="Valor na curva (teórico)" value={money(r.valorTeorico)} detail={<>PU {money(r.puTeorico)} à taxa contratada</>} />
          <Tile label="Valor de mercado (bruto)" value={money(r.valorMercado)} detail={<>PU {money(r.puMercado)} com taxa de {rateText(marketRate)}</>} />
          <Tile label="Lucro ou prejuízo bruto" value={<>{r.lucroBruto >= 0 ? "+" : ""}{money(r.lucroBruto)}</>} tone={r.lucroBruto >= 0 ? "up" : "down"} detail={<>em relação ao que você pagou ({money(qty * unitPrice)})</>} />
          <Tile label="Líquido se vender hoje" value={money(r.liqVenda)} detail={<>IR estimado {money(r.irVenda)} · sem custódia</>} />
          <Tile label="Ganho já antecipado" value={r.ganhoAntecipado != null ? brl(Math.max(0, r.ganhoAntecipado) * 100, 0) + "%" : "—"} tone={r.ganhoAntecipado != null && r.ganhoAntecipado >= 0.8 ? "up" : ""} detail={r.ganhoAntecipado != null && r.ganhoAntecipado >= 0.8 ? "do ganho até o vencimento: pela regra do AUVP (80% a 90%), já vale considerar vender" : "do ganho até o vencimento que a venda de hoje entrega (AUVP: venda a partir de 80% a 90%)"} />
        </Tiles>

        <h3>Vender agora ou manter até o vencimento</h3>
        <Table>
          <thead><tr><th>Caminho</th><th>Líquido no vencimento ({isoBR(mkCfg.dataVenc)})</th></tr></thead>
          <tbody>
            <tr className={r.diferenca > 0 ? "on-row" : ""}><td><b>A.</b> Vender hoje e reaplicar a {brl(reinvest)}% do CDI</td><td>{money(r.vendaReaplicada)}</td></tr>
            <tr className={r.diferenca <= 0 ? "on-row" : ""}><td><b>B.</b> Manter o título até o vencimento</td><td>{money(r.liqVenc)}</td></tr>
          </tbody>
        </Table>
        <div className="hint" style={{ marginTop: 8 }}><b>{best}</b> rende {money(Math.abs(r.diferenca))} a mais neste cenário. Isso depende de a reaplicação render {brl(r.taxaReinv)}% a.a. e de {ipca ? "a inflação" : "os juros"} seguir o cenário escolhido.</div>

        <h3>Se a taxa de mercado mudar</h3>
        <Table>
          <thead><tr><th>Taxa de mercado</th><th>Preço por título</th><th>Vender e reaplicar</th><th>Manter</th><th>Diferença</th></tr></thead>
          <tbody>{sensitivity.map(({ t: tx, x }) => x && (
            <tr key={tx} className={Math.abs(tx - marketRate) < 1e-9 ? "on-row" : ""}>
              <td>{rateText(tx)}{tx === rate && <> <span className="muted">contratada</span></>}</td>
              <td>{money(x.puMercado)} <span className="muted">{x.puMercado > x.puTeorico ? "sobe" : x.puMercado < x.puTeorico ? "cai" : "igual"}</span></td>
              <td>{money(x.vendaReaplicada)}</td><td>{money(x.liqVenc)}</td>
              <td className={signCls(x.diferenca)}>{x.diferenca >= 0 ? "+" : "−"}{money(Math.abs(x.diferenca))}</td>
            </tr>
          ))}</tbody>
        </Table>
      </> : <div className="hint" style={{ marginTop: 10 }}>{!qty || !unitPrice ? "Informe quantidade e preço de compra." : "Confira as datas: a análise tem que ficar entre a compra e o vencimento."}</div>}

      <div className="status">Estimativa: o preço é calculado aqui, não é o PU do Tesouro Direto (a taxa do Tesouro, quando usada, é a do último dia publicado, com alguns dias de atraso). {scenario.semFocus ? "Sem as expectativas do Focus agora: cenário com o último dado realizado. " : ""}Não considera os cupons semestrais do IPCA+ (NTN-B) nem os do prefixado com juros (NTN-F); a custódia da B3 fica de fora; o IR segue a tabela regressiva pelo tempo de cada operação; na reaplicação, o CDI é a Selic meta menos 0,10 ponto; a correção do IPCA é mensal. Conheça o conceito em <Link to="/glossario#marcacao-a-mercado">marcação a mercado</Link>.</div>
    </div>
  );
}
