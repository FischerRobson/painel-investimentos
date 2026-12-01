import { useState } from "react";
import { thermometerScenario, isoBR, useFixedIncome, useThermometer, useTreasury } from "../../lib/dados";
import { usePreference } from "../../lib/usePreference";
import { brl, money } from "../../lib/formato";
import { cdiFromSelic, compareFixedIncome, yearsFromNow, FGC, LIQUIDITY_TEXT, fixedIncomeLiquidity, sortFixedIncome, RISK_TEXT, fixedIncomeRisk, closestTreasury, fixedIncomeCurrentValue, type ScenarioMode, type FixedIncomeOrder } from "../../motor";
import { NumberInput, TextInput, NumberField, Input, Select } from "../../components/Fields";
import { PanelSkeleton } from "../../components/Skeletons";
import { Table } from "../../components/ui/Table";
import { Tile, Tiles } from "../../components/ui/Tiles";
import { todayIso } from "../../lib/todayIso";

// Tipos e a forma como cada um rende: cdi = % do CDI (CDI = Selic meta − 0,10 p.p.), pre = % a.a., ipca = IPCA + % a.a.
export const FIXED_INCOME_KINDS: Record<string, { idx: "cdi" | "pre" | "ipca"; padrao: number; isento: boolean; selic?: boolean }> = {
  "CDB": { idx: "cdi", padrao: 110, isento: false },
  "LCI": { idx: "cdi", padrao: 90, isento: true },
  "LCA": { idx: "cdi", padrao: 90, isento: true },
  "Tesouro Selic": { idx: "cdi", padrao: 100, isento: false, selic: true }, // rende a Selic cheia, não o CDI
  "Tesouro Prefixado": { idx: "pre", padrao: 12, isento: false },
  "Tesouro IPCA+": { idx: "ipca", padrao: 6, isento: false },
  "Prefixado (outro)": { idx: "pre", padrao: 13, isento: false },
  "IPCA+ (outro)": { idx: "ipca", padrao: 7, isento: false },
};
export const FIXED_INCOME_SCENARIOS: Record<ScenarioMode, string> = {
  base: "Focus: medianas",
  "juros-caem": "Focus: juros caem (Selic no mínimo)",
  "juros-sobem": "Focus: juros sobem (Selic no máximo)",
  "inflacao-sobe": "Focus: inflação sobe (IPCA no máximo)",
};
export const RATE_TEXT = (p: { idx: string; taxa: number }) => p.idx === "cdi" ? `${brl(p.taxa)}% do CDI` : p.idx === "pre" ? `${brl(p.taxa)}% a.a.` : `IPCA + ${brl(p.taxa)}%`;

type Product = { id: number; nome: string; tipo: string; taxa: number | null; anosVenc: number | null; minha?: boolean; carteiraId?: string; isento?: boolean; irBase?: number; irDias?: number; liquidezDiaria?: boolean };
type Config = { valor: number | null; anos: number | null; modo: ScenarioMode; ordem: FixedIncomeOrder; produtos: Product[] };
let seq = 1;
const newItemId = () => Date.now() + seq++;

const sampleProducts = (): Product[] => [
  { id: newItemId(), nome: "", tipo: "Tesouro Prefixado", taxa: 12, anosVenc: 5 },
  { id: newItemId(), nome: "", tipo: "Tesouro IPCA+", taxa: 6, anosVenc: 5 },
  { id: newItemId(), nome: "", tipo: "CDB", taxa: 110, anosVenc: 5, liquidezDiaria: true },
  { id: newItemId(), nome: "", tipo: "Tesouro Selic", taxa: 100, anosVenc: 5 },
];

export function FixedIncomeComparator() {
  const termItem = useThermometer();
  const rf = useFixedIncome();
  const treasury = useTreasury().data;
  // Na primeira vez, já abre com os produtos de exemplo (no modo demonstração também)
  const [compareConfig, setCompareConfig] = usePreference<Config>("comparador", { valor: 10000, anos: 5, modo: "base", ordem: "liquido", produtos: sampleProducts() });
  const [msg, setMsg] = useState("");
  const [chosenItem, setChosenItem] = useState<string>("");
  if (termItem.isPending) return <PanelSkeleton campos={4} tiles={3} linhas={4} texto="Carregando as expectativas do Banco Central…" />;

  const t = termItem.data;
  const amount = compareConfig.valor ?? 0, years = compareConfig.anos ?? 0;
  const scenario = thermometerScenario(t, years, compareConfig.modo);
  const today = todayIso();
  const aliveOnes = rf.titulos.filter(x => x.venc && x.venc > today);

  const products = compareConfig.produtos.map(p => {
    const tp = FIXED_INCOME_KINDS[p.tipo] || FIXED_INCOME_KINDS["CDB"];
    return { id: p.id, nome: p.nome || p.tipo, tipo: p.tipo, idx: tp.idx, taxa: Number(p.taxa) || 0, isento: p.isento ?? tp.isento, anosVenc: Number(p.anosVenc) || 0,
      minha: !!p.minha, irBase: p.irBase, irDias: p.irDias, carteiraId: p.carteiraId, selic: !!tp.selic, liquidezDiaria: !!p.liquidezDiaria };
  }).filter(p => p.anosVenc > 0 && p.taxa >= 0);
  const valid = amount > 0 && years > 0 && scenario.selic != null && scenario.ipca != null;
  const res = valid && products.length ? compareFixedIncome({ valor: amount, anos: years, selic: scenario.selic!, ipca: scenario.ipca!, produtos: products }) : [];
  const ok = res.filter(r => r.status !== "depois");
  const sortedItems = sortFixedIncome(ok, compareConfig.ordem ?? "liquido", amount);
  const after = res.filter(r => r.status === "depois");
  const best = sortedItems[0];
  const yearsText = (a: number) => brl(a, Number.isInteger(a) ? 0 : 2);

  const changeProduct = (id: number, m: Partial<Product>) => setCompareConfig(c => ({ ...c, produtos: c.produtos.map(p => p.id === id ? { ...p, ...m } : p) }));
  const compareMine = () => {
    const item = rf.titulos.find(x => String(x.id) === (chosenItem || String(aliveOnes[0]?.id)));
    if (!item || !item.venc) return;
    const cdiSeries = (t?.cdi || []).map(([date, value]) => [date, value] as [string, number]);
    const monthlyIpca = (t?.ipca || []).map(([date, value]) => ({ date, value }));
    const yearsLeft = (new Date(item.venc + "T12:00:00").getTime() - new Date(today + "T12:00:00").getTime()) / 86400000 / 365;
    const taxDays = Math.round((new Date(item.venc + "T12:00:00").getTime() - new Date(item.data + "T12:00:00").getTime()) / 86400000);
    const v = fixedIncomeCurrentValue({ aplicado: item.aplicado, idx: item.idx, taxa: item.taxa, data: item.data, hoje: today, cdiSerie: cdiSeries, ipcaMensal: monthlyIpca, ipcaProj: scenario.ipca ?? 0 });
    if (v.valor == null) { setMsg("Sem a série do CDI agora para estimar o valor de hoje. Tente de novo mais tarde."); return; }
    // tipo de comparação: o primeiro tipo com o mesmo indexador (e isenção), ou o próprio tipo do título se ele existir
    const sameOnes = Object.keys(FIXED_INCOME_KINDS).filter(k => FIXED_INCOME_KINDS[k].idx === item.idx);
    const kind = sameOnes.includes(item.tipo) ? item.tipo : sameOnes[0];
    const product: Product = { id: newItemId(), nome: item.nome, tipo: kind, taxa: item.taxa, anosVenc: Math.round(yearsLeft * 100) / 100,
      minha: true, carteiraId: item.id, isento: !!item.isento, irBase: item.aplicado, irDias: taxDays };
    const valueToday = Math.round(v.valor * 100) / 100;
    // Um investimento da carteira por vez: a escolha nova substitui a anterior (cada prazo tem a sua comparação)
    setCompareConfig(c => ({ ...c, produtos: c.produtos.filter(x => !x.minha).concat(product), valor: valueToday, anos: product.anosVenc }));
    setMsg(`${item.nome}: valor bruto de hoje estimado em ${money(valueToday)} (aplicado ${money(item.aplicado)} em ${isoBR(item.data)}). O prazo passou a ser os ${brl(product.anosVenc!, 2)} anos que faltam.` +
      (v.cobertura ? "" : " A série do CDI começa depois da aplicação: o valor de hoje pode estar subestimado.") +
      " Escolher outro título substitui este na comparação.");
  };
  // Taxa de compra do título do Tesouro com vencimento mais perto do prazo do produto (Prefixado e IPCA+; o Selic rende a Selic)
  const treasuryRate = (kind: string, yearsToMaturity: number | null) =>
    kind === "Tesouro Prefixado" || kind === "Tesouro IPCA+" ? closestTreasury(treasury, kind, yearsFromNow(today, yearsToMaturity || years || 1)) : null;
  const applyTreasury = () => {
    if (!treasury) return;
    const used: string[] = [];
    let products = compareConfig.produtos.map(p => {
      const ref = treasuryRate(p.tipo, p.anosVenc);
      if (!ref || p.minha) return p;
      used.push(`${p.nome || p.tipo}: ${ref.tipo} ${ref.vencimento.slice(0, 4)}`);
      return { ...p, taxa: ref.taxaCompra };
    });
    // Sem nenhum Prefixado ou IPCA+ na lista, entram os dois com o prazo da comparação
    if (!used.length) {
      products = products.concat((["Tesouro Prefixado", "Tesouro IPCA+"] as const).flatMap(kind => {
        const ref = treasuryRate(kind, compareConfig.anos);
        if (!ref) return [];
        used.push(`${kind} ${ref.vencimento.slice(0, 4)}`);
        return [{ id: newItemId(), nome: "", tipo: kind, taxa: ref.taxaCompra, anosVenc: compareConfig.anos }];
      }));
    }
    setCompareConfig({ produtos: products });
    setMsg(used.length ? `Taxas de compra do Tesouro Direto em ${isoBR(treasury.data)}, pelo vencimento mais próximo: ${used.join(" · ")}.`
      : "Nenhum título do Tesouro com vencimento para esses prazos.");
  };
  const example = () => setCompareConfig({ produtos: [
    { id: newItemId(), nome: "", tipo: "Tesouro Prefixado", taxa: treasuryRate("Tesouro Prefixado", 5)?.taxaCompra ?? 12, anosVenc: 5 },
    { id: newItemId(), nome: "", tipo: "Tesouro IPCA+", taxa: treasuryRate("Tesouro IPCA+", 5)?.taxaCompra ?? 6, anosVenc: 5 },
    { id: newItemId(), nome: "", tipo: "CDB", taxa: 110, anosVenc: 5 },
    { id: newItemId(), nome: "", tipo: "Tesouro Selic", taxa: 100, anosVenc: 5 },
  ] });

  return (
    <div className="panel">
      <h2>Comparador de renda fixa</h2>
      <div className="hint">Mesmo valor, mesmo prazo, produtos diferentes. Cada um rende de um jeito: % do CDI, prefixado ou IPCA+. Cadastre os produtos com a taxa da oferta que você tem em mãos.</div>
      <form className="w-add proj-form" onSubmit={e => e.preventDefault()}>
        <NumberField rotulo="Valor investido (R$)" min="0" step="100" valor={compareConfig.valor} onValor={v => setCompareConfig({ valor: v })} />
        <NumberField rotulo="Prazo (anos)" min="0.1" max="40" step="any" valor={compareConfig.anos} onValor={v => setCompareConfig({ anos: v })} />
        <label>Cenário de juros e inflação<Select value={compareConfig.modo} onChange={e => setCompareConfig({ modo: e.target.value as ScenarioMode })}>
          {Object.entries(FIXED_INCOME_SCENARIOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select></label>
        <label>Ordenar por<Select value={compareConfig.ordem ?? "liquido"} onChange={e => setCompareConfig({ ordem: e.target.value as FixedIncomeOrder })}>
          <option value="liquido">Maior patrimônio líquido</option><option value="real">Maior rentabilidade real</option>
          <option value="liquidez">Mais liquidez</option><option value="risco">Menor risco de crédito</option>
        </Select></label>
      </form>

      <h3>Seu investimento</h3>
      <div className="hint">Escolha um título da sua carteira. O valor de hoje é estimado pela série do CDI e pelo IPCA desde a aplicação; o prazo passa a ser o que falta, e o IR é calculado pelo prazo total.</div>
      {aliveOnes.length
        ? <div style={{ display: "flex", flexWrap: "wrap", gap: 8, maxWidth: "100%" }}>
            <Select style={{ flex: "1 1 260px", minWidth: 0, maxWidth: "100%" }} value={chosenItem || String(aliveOnes[0].id)} onChange={e => setChosenItem(e.target.value)} aria-label="Título da carteira">
              {aliveOnes.map(x => <option key={x.id} value={x.id}>{x.nome} · {x.tipo} · {RATE_TEXT(x)} · vence {isoBR(x.venc)}</option>)}
            </Select>
            <button type="button" onClick={compareMine}>Comparar este investimento</button>
          </div>
        : <div className="hint">Nenhum título vigente na carteira. Cadastre em Carteira › Renda fixa.</div>}
      {msg && <div className="status">{msg}</div>}

      <h3>Produtos</h3>
      <Table className="cards-m">
        <thead><tr><th>Produto</th><th>Tipo</th><th>Taxa</th><th>Vencimento (anos)</th><th>Liquidez diária</th><th></th></tr></thead>
        <tbody>{compareConfig.produtos.map(p => {
          const tp = FIXED_INCOME_KINDS[p.tipo] || FIXED_INCOME_KINDS["CDB"];
          return (
            <tr key={p.id}>
              <td data-label="Produto"><TextInput valor={p.nome} placeholder={p.tipo} style={{ width: 150 }} aria-label="Nome do produto" onValor={v => changeProduct(p.id, { nome: v })} /></td>
              <td data-label="Tipo"><Select value={p.tipo} aria-label="Tipo" onChange={e => changeProduct(p.id, { tipo: e.target.value, taxa: FIXED_INCOME_KINDS[e.target.value].padrao })}>
                {Object.keys(FIXED_INCOME_KINDS).map(k => <option key={k}>{k}</option>)}
              </Select></td>
              <td data-label="Taxa"><NumberInput step="0.01" min="0" style={{ width: 90 }} aria-label="Taxa" valor={p.taxa ?? tp.padrao} onValor={v => changeProduct(p.id, { taxa: v })} />{" "}
                <span className="muted">{tp.idx === "cdi" ? "% CDI" : tp.idx === "pre" ? "% a.a." : "IPCA +"}</span></td>
              <td data-label="Vencimento (anos)"><NumberInput step="0.5" min="0.5" max="40" style={{ width: 80 }} aria-label="Vencimento (anos)" valor={p.anosVenc ?? compareConfig.anos} onValor={v => changeProduct(p.id, { anosVenc: v })} /></td>
              <td data-label="Liquidez diária">{FGC(p.tipo)
                ? <Input type="checkbox" checked={!!p.liquidezDiaria} aria-label="Liquidez diária" onChange={e => changeProduct(p.id, { liquidezDiaria: e.target.checked })} />
                : <span className="muted">{LIQUIDITY_TEXT[fixedIncomeLiquidity(p)]}</span>}</td>
              <td className="acao"><button type="button" onClick={() => setCompareConfig(c => ({ ...c, produtos: c.produtos.filter(x => x.id !== p.id) }))}>remover</button></td>
            </tr>
          );
        })}</tbody>
      </Table>
      <div className="quick" style={{ marginTop: 8 }}>
        <button type="button" onClick={() => setCompareConfig(c => ({ ...c, produtos: [...c.produtos, { id: newItemId(), nome: "", tipo: "CDB", taxa: FIXED_INCOME_KINDS.CDB.padrao, anosVenc: c.anos }] }))}>+ Adicionar produto</button>{" "}
        <button type="button" onClick={example}>Carregar exemplo</button>{" "}
        {treasury && <button type="button" title="Preenche a taxa dos produtos Tesouro Prefixado e IPCA+ com a do Tesouro Direto, pelo vencimento mais próximo"
          onClick={applyTreasury}>Taxas do Tesouro ({isoBR(treasury.data)})</button>}
      </div>

      <Tiles style={{ marginTop: 14 }}>
        <Tile label="Cenário: CDI médio" value={scenario.selic != null ? brl(cdiFromSelic(scenario.selic)) + "%" : "—"} detail={<>Selic {scenario.selic != null ? brl(scenario.selic) + "%" : "—"} · IPCA {scenario.ipca != null ? brl(scenario.ipca) + "%" : "—"} a.a.</>} />
        <Tile label="Melhor no cenário" value={best ? best.nome : "—"} tone={best ? "up" : ""} detail={best ? `líquido ${money(best.liquido)} · real ${money(best.real)}` : "adicione produtos com vencimento"} />
        <Tile label="Valor investido" value={money(compareConfig.valor)} detail={<>{compareConfig.anos} ano{years > 1 ? "s" : ""} · {FIXED_INCOME_SCENARIOS[compareConfig.modo]}</>} />
      </Tiles>
      {products.length && valid ? <>
        <h3>Resultado no vencimento</h3>
        <Table className="cards-m">
          <thead><tr><th>Produto</th><th>Taxa</th><th>Vencimento</th><th>Bruto</th><th>IR</th><th>Líquido</th><th>Real</th><th>Liquidez</th><th>Risco</th><th>Observação</th></tr></thead>
          <tbody>
            {sortedItems.map(r => (
              <tr key={r.id}>
                <td className="titulo"><b>{r.nome}</b>{r.nome !== r.tipo && <> <span className="muted">{r.tipo}</span></>}{r.minha && <> <span className="tool-tag">da carteira</span></>}</td>
                <td data-label="Taxa">{RATE_TEXT(r)}</td><td data-label="Vencimento">{yearsText(r.anosVenc)} ano{r.anosVenc > 1 ? "s" : ""}</td>
                <td data-label="Bruto">{money(r.bruto)}</td><td data-label="IR">{r.isento ? <span className="muted">isento</span> : money(r.ir)}</td>
                <td data-label="Líquido"><b>{money(r.liquido)}</b></td><td data-label="Real">{money(r.real)}</td>
                <td data-label="Liquidez">{LIQUIDITY_TEXT[fixedIncomeLiquidity(r)]}</td><td data-label="Risco">{RISK_TEXT[fixedIncomeRisk(r, amount)]}</td>
                <td data-label="Observação" className="muted">{[r.status === "antes" ? `vence antes: reaplicado a 100% do CDI até ${yearsText(years)} anos` : "",
                  /^LC[IA]$/.test(r.tipo) && r.anosVenc < 0.5 ? "LCI e LCA têm carência mínima de 6 meses" : ""].filter(Boolean).join(" · ")}</td>
              </tr>
            ))}
            {after.map(r => (
              <tr key={r.id}><td className="titulo"><b>{r.nome}</b> <span className="muted">{r.tipo}</span></td><td data-label="Taxa">{RATE_TEXT(r)}</td><td data-label="Vencimento">{r.anosVenc} anos</td>
                <td colSpan={7} className="muted">vence depois do prazo: seria preciso vender antes do vencimento (marcação a mercado, ainda não disponível aqui)</td></tr>
            ))}
          </tbody>
        </Table>
      </> : <div className="hint" style={{ marginTop: 10 }}>{products.length ? "" : "Adicione produtos para comparar."}</div>}
      {amount > 250000 && products.some(p => FGC(p.tipo)) && (
        <div className="status down">Acima de R$ 250 mil numa mesma instituição, o FGC não cobre o excedente de CDB, LCI e LCA (o limite total é de R$ 1 milhão por CPF a cada 4 anos). Divida entre bancos. Tesouro Direto não depende do FGC.</div>
      )}
      <div className="status">{scenario.semFocus ? "Sem as expectativas do Focus agora: usando o último dado realizado do Banco Central. " : ""}Estimativa: CDI = Selic − 0,10 p.p. e Tesouro Selic = Selic (regras do AUVP), taxas médias constantes no prazo, capitalização anual, IR pela tabela regressiva com o prazo total (inclusive para o que é reaplicado), sem custódia da B3 nem taxas de corretora. "Real" = líquido corrigido pelo IPCA do cenário. Liquidez: Tesouro Selic e CDB, LCI e LCA marcados com liquidez diária resgatam sem perda; os outros Tesouros, a preço de mercado. Risco: Tesouro é soberano; CDB, LCI e LCA têm o FGC até R$ 250 mil; o resto é crédito privado.</div>
    </div>
  );
}

