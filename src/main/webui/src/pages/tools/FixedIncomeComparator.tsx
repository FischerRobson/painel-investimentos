import { useState } from "react";
import { thermometerScenario, isoBR, useFixedIncome, useThermometer, useTreasury } from "../../lib/marketData";
import { usePreference } from "../../lib/usePreference";
import { brl, money } from "../../lib/format";
import { cdiFromSelic, compareFixedIncome, yearsFromNow, FGC, sortFixedIncome, closestTreasury, fixedIncomeCurrentValue, type ScenarioMode, type FixedIncomeOrder } from "../../engine";
import { NumberField, Select } from "../../components/Fields";
import { PanelSkeleton } from "../../components/Skeletons";
import { Tile, Tiles } from "../../components/ui/Tiles";
import { todayIso } from "../../lib/todayIso";
import { ProductsTable } from "./ComparatorProducts";
import { ComparisonResults } from "./ComparatorResults";

// Types and how each one earns: cdi = % of CDI (CDI = Selic target − 0.10 p.p.), pre = % p.a., ipca = IPCA + % p.a.
export const FIXED_INCOME_KINDS: Record<string, { idx: "cdi" | "pre" | "ipca"; defaultRate: number; isento: boolean; selic?: boolean }> = {
  "CDB": { idx: "cdi", defaultRate: 110, isento: false },
  "LCI": { idx: "cdi", defaultRate: 90, isento: true },
  "LCA": { idx: "cdi", defaultRate: 90, isento: true },
  "Tesouro Selic": { idx: "cdi", defaultRate: 100, isento: false, selic: true }, // earns the full Selic, not the CDI
  "Tesouro Prefixado": { idx: "pre", defaultRate: 12, isento: false },
  "Tesouro IPCA+": { idx: "ipca", defaultRate: 6, isento: false },
  "Prefixado (outro)": { idx: "pre", defaultRate: 13, isento: false },
  "IPCA+ (outro)": { idx: "ipca", defaultRate: 7, isento: false },
};
export const FIXED_INCOME_SCENARIOS: Record<ScenarioMode, string> = {
  base: "Focus: medianas",
  "juros-caem": "Focus: juros caem (Selic no mínimo)",
  "juros-sobem": "Focus: juros sobem (Selic no máximo)",
  "inflacao-sobe": "Focus: inflação sobe (IPCA no máximo)",
};
export const RATE_TEXT = (p: { idx: string; taxa: number }) => p.idx === "cdi" ? `${brl(p.taxa)}% do CDI` : p.idx === "pre" ? `${brl(p.taxa)}% a.a.` : `IPCA + ${brl(p.taxa)}%`;

export type Product = { id: number; nome: string; tipo: string; taxa: number | null; anosVenc: number | null; minha?: boolean; carteiraId?: string; isento?: boolean; irBase?: number; irDias?: number; liquidezDiaria?: boolean };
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
  const thermometer = useThermometer();
  const rf = useFixedIncome();
  const treasury = useTreasury().data;
  // The first time it opens with the sample products (demo mode too)
  const [compareConfig, setCompareConfig] = usePreference<Config>("comparador", { valor: 10000, anos: 5, modo: "base", ordem: "liquido", produtos: sampleProducts() });
  const [msg, setMsg] = useState("");
  const [chosenBond, setChosenBond] = useState<string>("");
  if (thermometer.isPending) return <PanelSkeleton fields={4} tiles={3} rows={4} text="Carregando as expectativas do Banco Central…" />;

  const t = thermometer.data;
  const amount = compareConfig.valor ?? 0, years = compareConfig.anos ?? 0;
  const scenario = thermometerScenario(t, years, compareConfig.modo);
  const today = todayIso();
  const activeBonds = rf.bonds.filter(x => x.venc && x.venc > today);

  const products = compareConfig.produtos.map(p => {
    const tp = FIXED_INCOME_KINDS[p.tipo] || FIXED_INCOME_KINDS["CDB"];
    return { id: p.id, nome: p.nome || p.tipo, tipo: p.tipo, idx: tp.idx, taxa: Number(p.taxa) || 0, isento: p.isento ?? tp.isento, anosVenc: Number(p.anosVenc) || 0,
      minha: !!p.minha, irBase: p.irBase, irDias: p.irDias, carteiraId: p.carteiraId, selic: !!tp.selic, liquidezDiaria: !!p.liquidezDiaria };
  }).filter(p => p.anosVenc > 0 && p.taxa >= 0);
  const valid = amount > 0 && years > 0 && scenario.selic != null && scenario.ipca != null;
  const res = valid && products.length ? compareFixedIncome({ amount, years, selic: scenario.selic!, ipca: scenario.ipca!, products }) : [];
  const ok = res.filter(r => r.status !== "depois");
  const sortedItems = sortFixedIncome(ok, compareConfig.ordem ?? "liquido", amount);
  const after = res.filter(r => r.status === "depois");
  const best = sortedItems[0];

  const changeProduct = (id: number, m: Partial<Product>) => setCompareConfig(c => ({ ...c, produtos: c.produtos.map(p => p.id === id ? { ...p, ...m } : p) }));
  const compareMine = () => {
    const item = rf.bonds.find(x => String(x.id) === (chosenBond || String(activeBonds[0]?.id)));
    if (!item || !item.venc) return;
    const cdiSeries = (t?.cdi || []).map(([date, value]) => [date, value] as [string, number]);
    const monthlyIpca = (t?.ipca || []).map(([date, value]) => ({ date, value }));
    const yearsLeft = (new Date(item.venc + "T12:00:00").getTime() - new Date(today + "T12:00:00").getTime()) / 86400000 / 365;
    const taxDays = Math.round((new Date(item.venc + "T12:00:00").getTime() - new Date(item.data + "T12:00:00").getTime()) / 86400000);
    const v = fixedIncomeCurrentValue({ invested: item.aplicado, idx: item.idx, rate: item.taxa, date: item.data, today, cdiSeries, monthlyIpca, projectedIpca: scenario.ipca ?? 0 });
    if (v.value == null) { setMsg("Sem a série do CDI agora para estimar o valor de hoje. Tente de novo mais tarde."); return; }
    // comparison type: the first type with the same index (and exemption), or the bond's own type if it exists
    const sameIndex = Object.keys(FIXED_INCOME_KINDS).filter(k => FIXED_INCOME_KINDS[k].idx === item.idx);
    const kind = sameIndex.includes(item.tipo) ? item.tipo : sameIndex[0];
    const product: Product = { id: newItemId(), nome: item.nome, tipo: kind, taxa: item.taxa, anosVenc: Math.round(yearsLeft * 100) / 100,
      minha: true, carteiraId: item.id, isento: !!item.isento, irBase: item.aplicado, irDias: taxDays };
    const valueToday = Math.round(v.value * 100) / 100;
    // One portfolio investment at a time: a new choice replaces the previous one (each term has its own comparison)
    setCompareConfig(c => ({ ...c, produtos: c.produtos.filter(x => !x.minha).concat(product), valor: valueToday, anos: product.anosVenc }));
    setMsg(`${item.nome}: valor bruto de hoje estimado em ${money(valueToday)} (aplicado ${money(item.aplicado)} em ${isoBR(item.data)}). O prazo passou a ser os ${brl(product.anosVenc!, 2)} anos que faltam.` +
      (v.coverage ? "" : " A série do CDI começa depois da aplicação: o valor de hoje pode estar subestimado.") +
      " Escolher outro título substitui este na comparação.");
  };
  // Buy rate of the Tesouro bond maturing closest to the product's term (Prefixado and IPCA+; Selic earns the Selic)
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
    // With no Prefixado or IPCA+ in the list, both come in with the comparison term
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
        <NumberField label="Valor investido (R$)" min="0" step="100" value={compareConfig.valor} onValue={v => setCompareConfig({ valor: v })} />
        <NumberField label="Prazo (anos)" min="0.1" max="40" step="any" value={compareConfig.anos} onValue={v => setCompareConfig({ anos: v })} />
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
      {activeBonds.length
        ? <div style={{ display: "flex", flexWrap: "wrap", gap: 8, maxWidth: "100%" }}>
            <Select style={{ flex: "1 1 260px", minWidth: 0, maxWidth: "100%" }} value={chosenBond || String(activeBonds[0].id)} onChange={e => setChosenBond(e.target.value)} aria-label="Título da carteira">
              {activeBonds.map(x => <option key={x.id} value={x.id}>{x.nome} · {x.tipo} · {RATE_TEXT(x)} · vence {isoBR(x.venc)}</option>)}
            </Select>
            <button type="button" onClick={compareMine}>Comparar este investimento</button>
          </div>
        : <div className="hint">Nenhum título vigente na carteira. Cadastre em Carteira › Renda fixa.</div>}
      {msg && <div className="status">{msg}</div>}

      <h3>Produtos</h3>
      <ProductsTable products={compareConfig.produtos} defaultYears={compareConfig.anos} onChange={changeProduct}
        onRemove={id => setCompareConfig(c => ({ ...c, produtos: c.produtos.filter(x => x.id !== id) }))} />
      <div className="quick" style={{ marginTop: 8 }}>
        <button type="button" onClick={() => setCompareConfig(c => ({ ...c, produtos: [...c.produtos, { id: newItemId(), nome: "", tipo: "CDB", taxa: FIXED_INCOME_KINDS.CDB.defaultRate, anosVenc: c.anos }] }))}>+ Adicionar produto</button>{" "}
        <button type="button" onClick={example}>Carregar exemplo</button>{" "}
        {treasury && <button type="button" title="Preenche a taxa dos produtos Tesouro Prefixado e IPCA+ com a do Tesouro Direto, pelo vencimento mais próximo"
          onClick={applyTreasury}>Taxas do Tesouro ({isoBR(treasury.data)})</button>}
      </div>

      <Tiles style={{ marginTop: 14 }}>
        <Tile label="Cenário: CDI médio" value={scenario.selic != null ? brl(cdiFromSelic(scenario.selic)) + "%" : "—"} detail={<>Selic {scenario.selic != null ? brl(scenario.selic) + "%" : "—"} · IPCA {scenario.ipca != null ? brl(scenario.ipca) + "%" : "—"} a.a.</>} />
        <Tile label="Melhor no cenário" value={best ? best.nome : "—"} tone={best ? "up" : ""} detail={best ? `líquido ${money(best.net)} · real ${money(best.real)}` : "adicione produtos com vencimento"} />
        <Tile label="Valor investido" value={money(compareConfig.valor)} detail={<>{compareConfig.anos} ano{years > 1 ? "s" : ""} · {FIXED_INCOME_SCENARIOS[compareConfig.modo]}</>} />
      </Tiles>
      {products.length && valid
        ? <ComparisonResults sorted={sortedItems} after={after} amount={amount} years={years} />
        : <div className="hint" style={{ marginTop: 10 }}>{products.length ? "" : "Adicione produtos para comparar."}</div>}
      {amount > 250000 && products.some(p => FGC(p.tipo)) && (
        <div className="status down">Acima de R$ 250 mil numa mesma instituição, o FGC não cobre o excedente de CDB, LCI e LCA (o limite total é de R$ 1 milhão por CPF a cada 4 anos). Divida entre bancos. Tesouro Direto não depende do FGC.</div>
      )}
      <div className="status">{scenario.withoutFocus ? "Sem as expectativas do Focus agora: usando o último dado realizado do Banco Central. " : ""}Estimativa: CDI = Selic − 0,10 p.p. e Tesouro Selic = Selic (regras do AUVP), taxas médias constantes no prazo, capitalização anual, IR pela tabela regressiva com o prazo total (inclusive para o que é reaplicado), sem custódia da B3 nem taxas de corretora. "Real" = líquido corrigido pelo IPCA do cenário. Liquidez: Tesouro Selic e CDB, LCI e LCA marcados com liquidez diária resgatam sem perda; os outros Tesouros, a preço de mercado. Risco: Tesouro é soberano; CDB, LCI e LCA têm o FGC até R$ 250 mil; o resto é crédito privado.</div>
    </div>
  );
}

