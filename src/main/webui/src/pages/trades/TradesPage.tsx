// A recorded trade is never edited or deleted: reversing keeps both in the history. Assets held before trades were recorded
// ask for an opening balance (date and average price).
import { useState } from "react";
import { useSearchParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { CRYPTO_ERROR, useCryptoPrices } from "../../lib/useCryptoPrices";
import { usePageTitle } from "../../lib/usePageTitle";
import { getJson } from "../../lib/api";
import { useExchangeRates } from "../../lib/exchangeRates";
import { isoBR, useFixedIncome } from "../../lib/marketData";
import { brl, money, pct, signCls } from "../../lib/format";
import { tradesStore, useTrades } from "../../lib/trades";
import { CLASS_NAME, TRADE_CLASS_NAME, TYPE_NAME, isEquity, reversedList, processTrades, tradeAmount, type AssetClass, type Trade, type FixedIncomeHolding } from "../../engine";
import type { AssetItem } from "../../lib/composition";
import { PortfolioError } from "../../components/PortfolioError";
import { TradeForm, initialOf, type Group, type Initial, type Movement } from "./TradeForm";
import { Taxes } from "./Taxes";
import { Dividends } from "./Dividends";
import { TaxReturn } from "./TaxReturn";
import { PanelSkeleton } from "../../components/Skeletons";
import { Input, Select } from "../../components/Fields";
import { IconButton } from "../../components/ui/IconButton";
import { Table } from "../../components/ui/Table";
import { Tile, Tiles } from "../../components/ui/Tiles";
import { YearSelect } from "../../components/ui/YearSelect";
import { todayIso } from "../../lib/todayIso";

type Pos = { t: string; q: number };
type ItemWithDividends = AssetItem & { dividends?: { date: number; amount: number }[] };

export function TradesPage() {
  usePageTitle("Operações");
  const { doc, error, operacoes: trades, proventos: dividends } = useTrades();
  // Coming from the Portfolio (?classe=rf&mov=saida&ativo=...) the form opens on the right case
  const [params, setParams] = useSearchParams();
  const fromLink = (): Initial | null => {
    const g = params.get("classe") as Group | null, m = params.get("mov") as Movement | null;
    return g && m && ["rv", "cripto", "rf"].includes(g) && ["entrada", "saida", "evento"].includes(m)
      ? { grupo: g, mov: m, campos: params.get("ativo") ? { ativo: params.get("ativo")! } : undefined } : null;
  };
  const [redo, setRedo] = useState<Initial | null>(fromLink); // reversed trade (to record it corrected) or link
  const [reversed, setReversed] = useState(false);
  const rf = useFixedIncome();
  const [listYear, setListYear] = useState<number | "todos">("todos");

  const stocks = (doc?.acoesFiis ?? []) as Pos[], crypto = (doc?.cripto ?? []) as Pos[];
  const tickers = [...new Set([...stocks.map(p => p.t), ...trades.filter(o => o.classe !== "cripto").map(o => o.ativo)])];
  const coins = [...new Set([...crypto.map(p => p.t), ...trades.filter(o => o.classe === "cripto").map(o => o.ativo)])];
  const shares = useQuery({
    queryKey: ["data", "1mo", tickers.join(",")], enabled: tickers.length > 0,
    queryFn: () => getJson<{ items: ItemWithDividends[] }>(`/api/data?range=1mo&symbols=${encodeURIComponent(tickers.join(","))}`),
    placeholderData: prev => prev,
  });
  const cryptoPriceOf = useCryptoPrices(coins);
  const exchange = useExchangeRates(30);

  if (error) return <PortfolioError message={error} />;
  if (!doc) return <PanelSkeleton tiles={3} fields={4} rows={6} text="Carregando as operações…" />;

  const items = Object.fromEntries((shares.data?.items ?? []).map(i => [i.ticker, i]));
  const fx = (cur?: string) => !cur || cur === "BRL" ? 1 : exchange.data?.quotes[cur]?.bid;
  const currentPrice = (assetClass: AssetClass, asset: string): number | null => {
    if (assetClass === "cripto") return cryptoPriceOf.prices?.[asset]?.price ?? null;
    const it = items[asset], r = fx(it?.currency);
    return it?.price != null && r != null ? it.price * r : null;
  };
  const { positions, realized: realizedItems, alerts } = processTrades(trades);
  const withOps = new Set(trades.map(o => o.ativo));
  const pendingItems = [...stocks.map(p => ({ ...p, crypto: false })), ...crypto.map(p => ({ ...p, crypto: true }))].filter(p => p.q > 0 && !withOps.has(p.t));
  const classOf = (asset: string): AssetClass | undefined => {
    const ult = [...trades].reverse().find(o => o.ativo === asset && isEquity(o));
    if (ult) return ult.classe as AssetClass;
    const t = items[asset]?.type;
    return t === "FII" ? "fii" : t === "Exterior" ? "exterior" : undefined;
  };
  const history = Object.fromEntries(Object.values(items).map(i => [i.ticker, (i.dividends ?? []).map(d => ({ date: new Date(d.date).toLocaleDateString("sv-SE"), amount: d.amount }))]));

  const clearAll = () => { setRedo(null); setReversed(false); if ([...params.keys()].length) setParams({}, { replace: true }); };
  const save = (o: Trade) => {
    tradesStore.post(o);
    clearAll();
  };
  // Reverse: asks for the reason (optional); cancelling the prompt gives up. The trade comes back filled in the form
  // (except currencies, which are recorded on the Currencies page).
  const reverse = (o: Trade) => {
    const reason = prompt(`Estornar ${TYPE_NAME[o.tipo].toLowerCase()} de ${assetName(o)} de ${isoBR(o.data)}?\n\nA operação continua no histórico, marcada como estornada. Motivo (opcional):`, "");
    if (reason === null) return;
    tradesStore.reverse(o, reason);
    const ini = initialOf(o);
    setRedo(ini); setReversed(!!ini);
  };

  const rows = Object.values(positions).filter(p => p.qty > 0 || p.realized);
  const received = (asset: string) => dividends.filter(p => p.ativo === asset).reduce((s, p) => s + p.valor, 0);
  const reversedIds = reversedList(trades);
  const reversalOf = new Map(trades.filter(o => o.tipo === "estorno").map(o => [o.estorna!, o]));
  const byId = new Map(trades.map(o => [o.id, o]));
  const bonds = new Map<string, string>(trades.filter(o => o.titulo).map(o => [o.ativo, o.titulo!.nome]));
  const assetName = (o: Trade) => o.classe === "rf" ? bonds.get(o.ativo) ?? "título" : o.ativo;
  const list = [...trades].filter(o => listYear === "todos" || o.data.startsWith(String(listYear)))
    .sort((a, b) => b.data.localeCompare(a.data) || (b.registrado ?? "").localeCompare(a.registrado ?? "") || a.ativo.localeCompare(b.ativo));
  const years = [...new Set(trades.map(o => +o.data.slice(0, 4)))].sort((a, b) => b - a);
  const totals = rows.reduce((t, p) => {
    const current = currentPrice(p.assetClass, p.asset);
    return { cost: t.cost + p.cost, value: t.value + (current != null ? current * p.qty : p.cost), realized: t.realized + p.realized };
  }, { cost: 0, value: 0, realized: 0 });

  return <>
    <div className="panel">
      <div className="w-head">
        <div><h2>Operações</h2><div className="hint" style={{ margin: 0 }}>A carteira só muda por aqui: compras, vendas e eventos de ações, FIIs e cripto, aplicações e resgates de renda fixa (moedas, na página Moedas).</div></div>
      </div>
      {alerts.map(a => <div key={a} className="err" style={{ marginTop: 8 }}>{a}</div>)}
      {cryptoPriceOf.failed && <div className="status down" role="status">{CRYPTO_ERROR}</div>}
      {trades.length > 0 && <Tiles>
        <Tile label="Custo das posições" value={money(totals.cost)} detail="pelo preço médio" />
        <Tile label="Resultado em aberto" value={money(totals.value - totals.cost)} tone={signCls(totals.value - totals.cost)} detail={<>{totals.cost ? pct((totals.value / totals.cost - 1) * 100) : "—"} sobre o custo</>} />
        <Tile label="Lucro realizado" value={money(totals.realized)} tone={signCls(totals.realized)} detail="vendas, líquido de taxas" />
      </Tiles>}
      {pendingItems.length > 0 && <OpeningBalances pending={pendingItems} classOf={classOf} />}
      <h3>{reversed ? "Lançar de novo, corrigida" : "Lançar operação"}</h3>
      {reversed && <div className="hint">Operação estornada. Corrija o que estava errado e lance de novo (ou cancele).</div>}
      <TradeForm key={redo ? JSON.stringify(redo) : "nova"} initial={redo} trades={trades}
        bonds={(doc.rendaFixa ?? []) as FixedIncomeHolding[]} rates={rf.rates} pending={pendingItems.map(p => ({ t: p.t, crypto: p.crypto }))}
        classOf={classOf} fxRateOf={a => fx(items[a]?.currency ?? "USD") ?? undefined} priceOf={currentPrice}
        onSave={save} onCancel={clearAll} />
    </div>

    {rows.length > 0 && <div className="panel">
      <h2>Posições e preço médio</h2>
      <Table>
        <thead><tr><th>Ativo</th><th>Quantidade</th><th>Preço médio</th><th>Custo</th><th>Preço atual</th><th>Valor</th><th>Resultado</th><th>Lucro realizado</th><th>Proventos</th></tr></thead>
        <tbody>{rows.sort((a, b) => b.cost - a.cost).map(p => {
          const current = currentPrice(p.assetClass, p.asset), amount = current != null ? current * p.qty : null, res = amount != null ? amount - p.cost : null;
          return (
            <tr key={p.asset}>
              <td><span className="tk">{p.asset}</span> <span className="muted">{CLASS_NAME[p.assetClass]}</span></td>
              <td>{qty(p.qty)}</td><td>{p.qty ? money(p.averagePrice) : "—"}</td><td>{money(p.cost)}</td>
              <td>{current != null && p.qty ? money(current) : <span className="muted">—</span>}</td><td>{p.qty ? money(amount) : "—"}</td>
              <td className={signCls(res ?? 0)}>{res != null && p.qty ? <>{money(res)} <span className="muted">{pct(res / p.cost * 100)}</span></> : "—"}</td>
              <td className={signCls(p.realized)}>{p.realized ? money(p.realized) : "—"}</td>
              <td>{received(p.asset) ? money(received(p.asset)) : "—"}</td>
            </tr>
          );
        })}</tbody>
      </Table>
      <div className="status">Preço atual e valor em reais (exterior convertido pelo câmbio de hoje). Resultado = valor − custo, sem os proventos.</div>
    </div>}

    {trades.length > 0 && <div className="panel">
      <div className="w-head">
        <h2>Histórico de operações</h2>
        <YearSelect label="Ano das operações" years={years} value={listYear} onChange={v => setListYear(v === "todos" ? "todos" : +v)}>
          <option value="todos">todos</option>
        </YearSelect>
      </div>
      <div className="hint">Tudo o que mudou a carteira: ações, FIIs, cripto, renda fixa e moedas. Operação não se edita nem se apaga; o estorno desfaz e as duas ficam aqui.</div>
      <Table>
        <thead><tr><th>Data</th><th>Tipo</th><th>Ativo</th><th>Quantidade</th><th>Preço</th><th>Taxas</th><th>Valor (R$)</th><th>Valor presente</th><th>Lançada em</th><th></th></tr></thead>
        <tbody>{list.map(o => {
          if (o.tipo === "estorno") {
            const target = o.estorna ? byId.get(o.estorna) : undefined;
            return (
              <tr key={o.id} className="estorno">
                <td>{isoBR(o.data)}</td><td>Estorno</td>
                <td><span className="tk">{assetName(o)}</span> <span className="muted">{TRADE_CLASS_NAME[o.classe]}</span></td>
                <td colSpan={5} className="muted">{target ? `desfaz ${TYPE_NAME[target.tipo].toLowerCase()} de ${isoBR(target.data)}` : "desfaz uma operação"}{o.obs ? ` · ${o.obs}` : ""}</td>
                <td className="muted">{registeredBR(o.registrado)}</td><td></td>
              </tr>
            );
          }
          const eventItem = o.tipo === "desdobramento" || o.tipo === "grupamento";
          const reversed = reversedIds.has(o.id), est = reversalOf.get(o.id);
          const label = o.inicial ? "Saldo inicial" : TYPE_NAME[o.tipo];
          return (
            <tr key={o.id} className={reversed ? "estornada" : undefined}>
              <td>{isoBR(o.data)}</td>
              <td>{label}{reversed && <> <span className="muted">(estornada{est ? ` em ${isoBR(est.data)}` : ""})</span></>}</td>
              <td><span className="tk">{assetName(o)}</span> <span className="muted">{TRADE_CLASS_NAME[o.classe]}</span></td>
              <td>{eventItem ? `fator ${brl(o.fator ?? 0, (o.fator ?? 0) % 1 ? 2 : 0)}` : o.classe === "rf" ? <span className="muted">principal {money(o.qtd)}</span> : qty(o.qtd ?? 0)}</td>
              <td>{eventItem || o.classe === "rf" ? "—" : o.classe === "moeda" ? (o.qtd ? "R$ " + brl(tradeAmount(o) / o.qtd, 4) : "—") : o.cambio ? `${brl(o.preco ?? 0)} × ${brl(o.cambio, 4)}` : money(o.preco)}</td>
              <td>{o.taxas ? money(o.taxas) : "—"}</td>
              <td>{eventItem ? "—" : money(tradeAmount(o))}</td>
              <td>{o.valorPresente != null ? money(o.valorPresente) : <span className="muted">—</span>}</td>
              <td className="muted">{registeredBR(o.registrado)}</td>
              <td>{!reversed && <IconButton title="Estornar" aria-label={`Estornar operação de ${assetName(o)} de ${isoBR(o.data)}`} onClick={() => reverse(o)}>↺</IconButton>}</td>
            </tr>
          );
        })}</tbody>
      </Table>
    </div>}

    {trades.length > 0 && <Taxes realized={realizedItems} />}
    <Dividends trades={trades} dividends={dividends} history={history} />
    {trades.length > 0 && <TaxReturn trades={trades} dividends={dividends} realized={realizedItems} />}
  </>;
}

// When the server received the trade (dd/mm/yyyy hh:mm); old trades do not have it
const registeredBR = (iso?: string) => iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—";

const qty = (q: number) => brl(q, q % 1 ? Math.min(8, String(q).split(".")[1]?.length ?? 2) : 0);

// Assets already in the portfolio: an opening balance with the date and the average price from then on
function OpeningBalances({ pending: pendingItems, classOf }: { pending: (Pos & { crypto: boolean })[]; classOf: (a: string) => AssetClass | undefined }) {
  const [fields, setFields] = useState<Record<string, { date: string; averagePrice: string; assetClass: AssetClass }>>({});
  const de = (p: Pos & { crypto: boolean }) => fields[p.t] ?? { date: todayIso(), averagePrice: "", assetClass: p.crypto ? "cripto" : classOf(p.t) ?? "acao" };
  const changes = (t: string, v: Partial<{ date: string; averagePrice: string; assetClass: AssetClass }>, p: Pos & { crypto: boolean }) => setFields(c => ({ ...c, [t]: { ...de(p), ...v } }));
  const save = (p: Pos & { crypto: boolean }) => {
    const c = de(p), pm = Number(c.averagePrice);
    if (!(pm > 0)) return;
    tradesStore.post({ id: Date.now().toString(36) + p.t, data: c.date, tipo: "compra", classe: c.assetClass, ativo: p.t, qtd: p.q, preco: pm, inicial: true });
  };
  return <>
    <h3>Saldo inicial</h3>
    <div className="hint">Estes ativos estão na carteira sem histórico. Informe a data e o preço médio (o da nota de corretagem ou do informe da corretora) para o painel calcular o lucro e o imposto.</div>
    <Table>
      <thead><tr><th>Ativo</th><th>Quantidade</th><th>Classe</th><th>Data</th><th>Preço médio (R$)</th><th></th></tr></thead>
      <tbody>{pendingItems.map(p => {
        const c = de(p);
        return (
          <tr key={p.t}>
            <td><span className="tk">{p.t}</span></td><td>{qty(p.q)}</td>
            <td>{p.crypto ? "Cripto" : <Select aria-label={`Classe de ${p.t}`} value={c.assetClass} onChange={e => changes(p.t, { assetClass: e.target.value as AssetClass }, p)}>
              {(["acao", "fii", "etf", "bdr", "exterior"] as AssetClass[]).map(k => <option key={k} value={k}>{CLASS_NAME[k]}</option>)}</Select>}</td>
            <td><Input type="date" aria-label={`Data do saldo inicial de ${p.t}`} max={todayIso()} value={c.date} onChange={e => changes(p.t, { date: e.target.value }, p)} /></td>
            <td><Input type="number" step="any" min="0" aria-label={`Preço médio de ${p.t}`} value={c.averagePrice} onChange={e => changes(p.t, { averagePrice: e.target.value }, p)} /></td>
            <td><button type="button" className="primary" disabled={!(Number(c.averagePrice) > 0)} onClick={() => save(p)}>Salvar</button></td>
          </tr>
        );
      })}</tbody>
    </Table>
  </>;
}
