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
import { money, pct, signCls } from "../../lib/format";
import { assetNamer, tradesStore, useTrades } from "../../lib/trades";
import { TYPE_NAME, isEquity, lotTicker, processTrades, type AssetClass, type Trade, type FixedIncomeHolding } from "../../engine";
import type { AssetItem } from "../../lib/composition";
import { PortfolioError } from "../../components/PortfolioError";
import { TradeForm, initialOf, type Group, type Initial, type Movement } from "./TradeForm";
import { Taxes } from "./Taxes";
import { Dividends } from "./Dividends";
import { TaxReturn } from "./TaxReturn";
import { PanelSkeleton } from "../../components/Skeletons";
import { Tile, Tiles } from "../../components/ui/Tiles";
import { PanelHeader } from "../../components/ui/PanelHeader";
import { PositionsTable } from "./PositionsTable";
import { TradeHistory } from "./TradeHistory";
import { OpeningBalances } from "./OpeningBalances";

type Pos = { t: string; q: number };
type ItemWithDividends = AssetItem & { dividends?: { date: number; amount: number }[] };

export function TradesPage() {
  usePageTitle("Operações");
  const { doc, error, trades, dividends } = useTrades();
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
  const withOps = new Set(trades.map(o => lotTicker(o.ativo)));
  const pendingItems = [...stocks.map(p => ({ ...p, crypto: false })), ...crypto.map(p => ({ ...p, crypto: true }))].filter(p => p.q > 0 && !withOps.has(p.t));
  const classOf = (asset: string): AssetClass | undefined => {
    const ult = [...trades].reverse().find(o => lotTicker(o.ativo) === asset && isEquity(o));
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
  const assetName = assetNamer(trades);
  const totals = rows.reduce((t, p) => {
    const current = currentPrice(p.assetClass, p.asset);
    return { cost: t.cost + p.cost, value: t.value + (current != null ? current * p.qty : p.cost), realized: t.realized + p.realized };
  }, { cost: 0, value: 0, realized: 0 });

  return <>
    <div className="panel">
      <PanelHeader title="Operações" description="A carteira só muda por aqui: compras, vendas e eventos de ações, FIIs e cripto, aplicações e resgates de renda fixa (moedas, na página Moedas)." />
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

    <PositionsTable rows={rows} currentPrice={currentPrice} received={received} />
    <TradeHistory trades={trades} assetName={assetName} onReverse={reverse} />

    {trades.length > 0 && <Taxes realized={realizedItems} />}
    <Dividends trades={trades} dividends={dividends} history={history} />
    {trades.length > 0 && <TaxReturn trades={trades} dividends={dividends} realized={realizedItems} />}
  </>;
}
