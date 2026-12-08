import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getJson } from "./api";
import { CRYPTO_ERROR, useCryptoPrices } from "./useCryptoPrices";
import { usePortfolio } from "./portfolio";
import { useExchangeRates } from "./exchangeRates";
import { useBelongingPrices } from "./belongings";
import { useFixedIncome } from "./marketData";
import { buildComposition, type Composition, type AssetItem, type Position } from "./composition";
import { todayIso } from "./todayIso";

export function useComposition() {
  const portfolio = usePortfolio();
  const doc = portfolio.doc;
  const stocks = (doc?.acoesFiis ?? []) as Position[];
  const cryptoWeight = (doc?.cripto ?? []) as Position[];

  // 1-month quotes (brapi only, the cheapest call). Removing an asset does not refetch; a new ticker refetches all.
  const tickers = stocks.map(w => w.t);
  const [requestedList, setRequestedList] = useState<string[]>([]);
  const missingTicker = tickers.some(t => !requestedList.includes(t));
  useEffect(() => { if (missingTicker) setRequestedList(tickers); }, [missingTicker, tickers.join(",")]);
  const payload = useQuery({
    queryKey: ["data", "1mo", requestedList.join(",")],
    enabled: requestedList.length > 0,
    queryFn: () => getJson<{ items: AssetItem[] }>(`/api/data?range=1mo&symbols=${encodeURIComponent(requestedList.join(","))}`),
    placeholderData: prev => prev, // a new ticker keeps the others on screen until the answer arrives
  });
  const assets = Object.fromEntries((payload.data?.items ?? []).map(it => [it.ticker, it]));

  const coins = cryptoWeight.map(c => c.t);
  const crypto = useCryptoPrices(coins);
  const cryptoError = crypto.failed ? CRYPTO_ERROR : null;

  const needsFx = !!doc?.moedas?.length || Object.values(assets).some(it => it.currency && it.currency !== "BRL");
  const exchange = useExchangeRates(30, needsFx);
  const rf = useFixedIncome();
  const belongings = useBelongingPrices();

  const composition: Composition | null = doc ? buildComposition({
    doc, assets, crypto: crypto.prices ?? {}, fx: exchange.data, rates: rf.rates, today: todayIso(), belongingValue: belongings.valueOf,
  }) : null;
  // Everything in the portfolio value has arrived (or failed): only then do the charts fetch history
  const readyOne = !(tickers.length && (!requestedList.length || payload.isPending)) && !crypto.loading
    && !(rf.bonds.length && !rf.rates && !rf.ratesErr) && !(needsFx && exchange.isPending);

  // items: the 1-month quotes already fetched, reused by the 30-day charts without another brapi call
  return { portfolio, doc, composition, ready: readyOne, cryptoError, rf, items: payload.data?.items ?? [] };
}
