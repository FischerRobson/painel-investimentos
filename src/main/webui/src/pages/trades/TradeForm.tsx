// Operação lançada não se edita: para corrigir, estorne no histórico; o formulário volta preenchido (inicialDe).
import { useEffect, useRef, useState } from "react";
import { brl, parseTickers } from "../../lib/formato";
import { CLASS_NAME, TYPE_NAME, handle, type AssetClass, type Trade, type BcbRates, type TradeType, type FixedIncomeHolding } from "../../motor";
import { InvestmentForm, RedemptionForm, fromInvestment, type FixedIncomeFields } from "./FixedIncomeForms";
import { Input, Select } from "../../components/Fields";
import { Segmented } from "../../components/ui/Segmented";
import { newId } from "../../lib/newId";
import { todayIso } from "../../lib/todayIso";

export const COINS = ["BTC", "ETH", "SOL", "USDT", "USDC", "XRP", "BNB", "ADA", "DOGE", "LINK"];
const EQUITY_CLASSES: AssetClass[] = ["acao", "fii", "etf", "bdr", "exterior"];
const EVENTS: TradeType[] = ["desdobramento", "grupamento", "bonificacao"];

export type Group = "rv" | "cripto" | "rf";
export type Movement = "entrada" | "saida" | "evento";
const GROUP_NAME: Record<Group, string> = { rv: "Ações, FIIs e exterior", cripto: "Cripto", rf: "Renda fixa" };
const MOVEMENTS: Record<Group, [Movement, string][]> = {
  rv: [["entrada", "Compra"], ["saida", "Venda"], ["evento", "Evento"]],
  cripto: [["entrada", "Compra"], ["saida", "Venda"]],
  rf: [["entrada", "Aplicação"], ["saida", "Resgate"]],
};

type Fields = { tipo: TradeType; data: string; classe: AssetClass; ativo: string; qtd: string; preco: string; taxas: string; cambio: string; fator: string; obs: string };
export type Initial = { grupo: Group; mov: Movement; campos?: Partial<Fields>; rf?: Partial<FixedIncomeFields> };

const fromTrade = (o: Trade): Partial<Fields> => ({
  tipo: o.tipo, data: o.data, classe: o.classe as AssetClass, ativo: o.ativo, qtd: o.qtd != null ? String(o.qtd) : "", preco: o.preco != null ? String(o.preco) : "",
  taxas: o.taxas ? String(o.taxas) : "", cambio: o.cambio ? String(o.cambio) : "", fator: o.fator ? String(o.fator) : "", obs: o.obs ?? "",
});

// O formulário preenchido com uma operação estornada (moedas se lançam de novo na página Moedas)
export function initialOf(o: Trade): Initial | null {
  if (o.classe === "moeda" || o.tipo === "estorno") return null;
  if (o.classe === "rf") return o.tipo === "aplicacao" ? { grupo: "rf", mov: "entrada", rf: fromInvestment(o) } : { grupo: "rf", mov: "saida", campos: { ativo: o.ativo, data: o.data } };
  return { grupo: o.classe === "cripto" ? "cripto" : "rv", mov: o.tipo === "compra" ? "entrada" : o.tipo === "venda" ? "saida" : "evento", campos: fromTrade(o) };
}

type Props = {
  inicial?: Initial | null;
  operacoes: Trade[];
  titulos: FixedIncomeHolding[];                                  // renda fixa na carteira (para o resgate)
  rates: BcbRates | null;
  pendentes: { t: string; cripto: boolean }[];          // na carteira sem histórico: pedem saldo inicial antes
  classeDe: (asset: string) => AssetClass | undefined;      // classe que o ativo já tem (operações anteriores ou cotação)
  cambioDe: (asset: string) => number | undefined;      // câmbio de hoje para ativos do exterior
  precoDe: (assetClass: AssetClass, asset: string) => number | null; // preço de hoje em reais (sugestão)
  onSalvar: (o: Trade) => void; onCancelar: () => void;
};

export function TradeForm(p: Props) {
  const [group, setGroup] = useState<Group>(p.inicial?.grupo ?? "rv");
  const [movement, setMovement] = useState<Movement>(p.inicial?.mov ?? "entrada");
  const cash = useRef<HTMLDivElement>(null);
  useEffect(() => { if (p.inicial) cash.current?.scrollIntoView?.({ behavior: "smooth", block: "center" }); }, [p.inicial]);
  const changeGroup = (g: Group) => { setGroup(g); if (!MOVEMENTS[g].some(([m]) => m === movement)) setMovement("entrada"); };
  const ini = p.inicial && p.inicial.grupo === group && p.inicial.mov === movement ? p.inicial : undefined;
  const cancel = p.inicial ? <button type="button" onClick={p.onCancelar}>Cancelar</button> : null;

  return (
    <div ref={cash}>
      <div className="op-segs">
      <Segmented label="Classe do ativo" value={group} onChange={changeGroup}
        options={(Object.keys(GROUP_NAME) as Group[]).map(g => [g, GROUP_NAME[g]] as const)} />
      <Segmented label="Operação" options={MOVEMENTS[group]} value={movement} onChange={setMovement} />
      </div>
      {group === "rf"
        ? movement === "entrada"
          ? <InvestmentForm key={"apl" + JSON.stringify(ini?.rf ?? {})} inicial={ini?.rf} onSalvar={p.onSalvar} botoes={cancel} />
          : <RedemptionForm key={"res" + (ini?.campos?.ativo ?? "")} titulos={p.titulos} rates={p.rates} inicial={ini?.campos} onSalvar={p.onSalvar} botoes={cancel} />
        : <AssetTradeForm key={group + movement + JSON.stringify(ini?.campos ?? {})} {...p} grupo={group} mov={movement} inicial={ini?.campos} cancelar={cancel} />}
    </div>
  );
}

function AssetTradeForm({ grupo: group, mov: movement, inicial: initial, operacoes: trades, pendentes: pendingItems, classeDe: classOf, cambioDe: fxRateOf, precoDe: priceOf, onSalvar: onSave, cancelar: cancel }: Omit<Props, "inicial"> & {
  grupo: "rv" | "cripto"; mov: Movement; inicial?: Partial<Fields>; cancelar: React.ReactNode;
}) {
  const crypto = group === "cripto";
  const initialKind: TradeType = movement === "entrada" ? "compra" : movement === "saida" ? "venda" : EVENTS.includes(initial?.tipo as TradeType) ? initial!.tipo! : "desdobramento";
  // O que dá para vender (ou ter evento): as posições de hoje, da classe escolhida
  const positions = Object.values(handle(trades).posicoes).filter(x => x.qtd > 0 && (x.classe === "cripto") === crypto).sort((a, b) => a.ativo.localeCompare(b.ativo));
  const noHistory = pendingItems.filter(x => x.cripto === crypto);
  const empty: Fields = {
    tipo: initialKind, data: todayIso(), classe: crypto ? "cripto" : "acao", ativo: movement === "entrada" ? (crypto ? COINS[0] : "") : positions[0]?.ativo ?? "",
    qtd: "", preco: "", taxas: "", cambio: "", fator: "", obs: "",
  };
  const [f, setF] = useState<Fields>(() => {
    const c = { ...empty, ...initial, tipo: initialKind };
    const position = positions.find(x => x.ativo === c.ativo);
    return position ? { ...c, classe: position.classe } : c;
  });
  const changes = (x: Partial<Fields>) => setF(v => ({ ...v, ...x }));

  const chosenItem = movement !== "entrada";
  const asset = crypto || chosenItem ? f.ativo : parseTickers(f.ativo)[0] ?? "";
  const pending = noHistory.some(x => x.t === asset);
  const eventItem = f.tipo === "desdobramento" || f.tipo === "grupamento";
  const available = chosenItem && asset ? handle(trades.filter(o => o.ativo === asset), f.data).posicoes[asset]?.qtd ?? 0 : 0;
  const today = priceOf(f.classe, asset);

  const changeAsset = (text: string) => {
    if (chosenItem) {
      const position = positions.find(x => x.ativo === text);
      return changes({ ativo: text, qtd: "", ...(position ? { classe: position.classe } : {}) });
    }
    const c = crypto ? undefined : classOf(parseTickers(text)[0] ?? "");
    changes({ ativo: text, ...(c && c !== f.classe ? { classe: c } : {}) });
  };
  const changeClass = (assetClass: AssetClass) => {
    const x: Partial<Fields> = { classe: assetClass };
    if (assetClass === "exterior" && !f.cambio) { const c = fxRateOf(asset); if (c) x.cambio = String(+c.toFixed(4)); }
    changes(x);
  };

  const qtyNumber = Number(f.qtd);
  const exceeds = f.tipo === "venda" && qtyNumber > available + 1e-9;
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!asset || pending || exceeds) return;
    const num = (s: string) => s === "" ? undefined : Number(s);
    const exchange = f.classe === "exterior" && !eventItem ? num(f.cambio) ?? fxRateOf(asset) : undefined;
    onSave({
      id: newId(), data: f.data, tipo: f.tipo, classe: f.classe, ativo: asset,
      ...(eventItem ? { fator: num(f.fator) } : { qtd: num(f.qtd), preco: num(f.preco) }),
      ...(f.tipo === "compra" || f.tipo === "venda" ? { taxas: num(f.taxas) } : {}),
      ...(exchange ? { cambio: exchange } : {}),
      ...(f.obs.trim() ? { obs: f.obs.trim() } : {}),
    });
    setF({ ...empty, tipo: f.tipo, classe: f.classe, data: f.data, ativo: chosenItem ? f.ativo : empty.ativo });
  };

  if (chosenItem && !positions.length) {
    return <div className="hint">{noHistory.length
      ? `${noHistory.map(x => x.t).join(", ")} ainda sem histórico: informe o saldo inicial acima para poder ${movement === "saida" ? "vender" : "lançar eventos"}.`
      : `Você não tem ${crypto ? "cripto" : "ações, FIIs ou ativos do exterior"} na carteira para ${movement === "saida" ? "vender" : "lançar eventos"}.`}</div>;
  }

  const formattedQty = (q: number) => brl(q, q % 1 ? (crypto ? 8 : 4) : 0);
  return <>
    <form className="w-add rf-form" onSubmit={save} aria-label={`${TYPE_NAME[f.tipo]} de ${crypto ? "cripto" : "ações e FIIs"}`}>
      {movement === "evento" && <label>Evento<Select name="tipo" value={f.tipo} onChange={e => changes({ tipo: e.target.value as TradeType })}>
        {EVENTS.map(t => <option key={t} value={t}>{TYPE_NAME[t]}</option>)}</Select></label>}
      <label>Ativo{chosenItem
        ? <Select name="ativo" value={f.ativo} onChange={e => changeAsset(e.target.value)}>
            {positions.map(x => <option key={x.ativo} value={x.ativo}>{x.ativo} — {formattedQty(x.qtd)} {crypto ? "" : CLASS_NAME[x.classe]}</option>)}
          </Select>
        : crypto
          ? <Select name="ativo" value={f.ativo} onChange={e => changeAsset(e.target.value)}>{COINS.map(c => <option key={c}>{c}</option>)}</Select>
          : <Input name="ativo" required placeholder="Ex.: ITSA4" autoComplete="off" spellCheck={false} style={{ textTransform: "uppercase" }}
              list="ativos-carteira" value={f.ativo} onChange={e => changeAsset(e.target.value)} />}</label>
      {!crypto && !chosenItem && <>
        <datalist id="ativos-carteira">{positions.map(x => <option key={x.ativo} value={x.ativo} />)}</datalist>
        <label>Classe<Select name="classe" value={f.classe} onChange={e => changeClass(e.target.value as AssetClass)}>
          {EQUITY_CLASSES.map(c => <option key={c} value={c}>{CLASS_NAME[c]}</option>)}</Select></label>
      </>}
      <label>Data<Input name="data" type="date" required max={todayIso()} value={f.data} onChange={e => changes({ data: e.target.value })} /></label>
      {eventItem
        ? <label>Fator ({f.tipo === "desdobramento" ? "1 vira quantas" : "quantas viram 1"})<Input name="fator" type="number" step="any" min="0" required placeholder="Ex.: 2" value={f.fator} onChange={e => changes({ fator: e.target.value })} /></label>
        : <>
          <label>Quantidade{f.tipo === "venda" && <> <span className="muted">(você tem {formattedQty(available)})</span></>}
            <span className="pair">
              <Input name="qtd" type="number" step="any" min="0" max={f.tipo === "venda" ? available : undefined} required value={f.qtd} onChange={e => changes({ qtd: e.target.value })} aria-label="Quantidade" />
              {f.tipo === "venda" && <button type="button" onClick={() => changes({ qtd: String(available) })} disabled={!available}>Tudo</button>}
            </span></label>
          <label>{f.tipo === "bonificacao" ? "Custo atribuído por ação (R$)" : `Preço${f.classe === "exterior" ? " (na moeda do ativo)" : " (R$)"}`}
            <Input name="preco" type="number" step="any" min="0" required placeholder={today != null && f.classe !== "exterior" ? `hoje ${brl(today, today < 1 ? 4 : 2)}` : ""}
              value={f.preco} onChange={e => changes({ preco: e.target.value })} aria-label="Preço" /></label>
          {(f.tipo === "compra" || f.tipo === "venda") && <label>Taxas (R$)<Input name="taxas" type="number" step="0.01" min="0" placeholder="0" value={f.taxas} onChange={e => changes({ taxas: e.target.value })} /></label>}
          {f.classe === "exterior" && <label>Câmbio (R$ por unidade)<Input name="cambio" type="number" step="any" min="0" required value={f.cambio} placeholder={fxRateOf(asset) ? String(+fxRateOf(asset)!.toFixed(4)) : ""} onChange={e => changes({ cambio: e.target.value })} /></label>}
        </>}
      <label>Observação<Input name="obs" maxLength={200} placeholder="Opcional" value={f.obs} onChange={e => changes({ obs: e.target.value })} /></label>
      <span className="pair">
        <button className="primary" type="submit" disabled={pending || exceeds}>Lançar</button>
        {cancel}
      </span>
    </form>
    {pending && <div className="err" style={{ marginTop: 8 }}>{asset} está na carteira sem histórico. Informe o saldo inicial dele (acima) antes de lançar operações.</div>}
    {exceeds && <div className="err" style={{ marginTop: 8 }}>Em {f.data.split("-").reverse().join("/")} você tinha {formattedQty(available)} de {asset}.</div>}
    <div className="status" style={{ marginTop: 6 }}>O valor em reais e o valor presente da posição (logo antes da operação) ficam guardados com a operação. O preço médio soma as taxas da compra; na venda, as taxas saem do valor recebido.
      {f.classe === "exterior" && " Exterior: informe o câmbio do dia da operação (PTAX), que é o que vale para o imposto."}</div>
  </>;
}
