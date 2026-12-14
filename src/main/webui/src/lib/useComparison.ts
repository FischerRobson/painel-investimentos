import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { getJson } from "./api";
import { computeComparison, comparisonRequest, type Benchmarks, type Comparison } from "./comparison";
import type { Composition, AssetItem } from "./composition";

const ERROR = "Não consegui carregar os dados de comparação agora.";

// readyItems: quotes for the same period the page already has; without them, fetches /api/data
export function useComparison(c: Composition, range: string, asset: boolean, readyItems?: AssetItem[]) {
  const { fx, coins, tickers } = comparisonRequest(c);
  const q = useQuery({
    queryKey: ["comparativo", range, fx.join(","), coins.join(","), tickers.join(","), readyItems ? "sem-dados" : "com-dados"],
    enabled: asset,
    staleTime: Infinity, // fetched once per period until the page reloads
    retry: false,
    queryFn: async () => {
      const [bench, payload] = await Promise.all([
        getJson<Benchmarks>(`/api/benchmarks?range=${range}&fx=${fx.join(",")}&crypto=${coins.join(",")}`),
        !readyItems && tickers.length ? getJson<{ items?: AssetItem[] }>(`/api/data?range=${range}&symbols=${encodeURIComponent(tickers.join(","))}`) : { items: [] },
      ]);
      return { bench, items: payload.items || [] };
    },
  });
  // Uses the current weights: changing a quantity changes the result right away
  const weights = JSON.stringify([c.equities.map(r => [r.t, r.value, r.cur, r.type]), c.cryptoRows.map(r => [r.t, r.value]), c.currencyRows.map(r => [r.c, r.value]),
    c.fixedIncomeRows.map(r => [r.id, r.calc?.net, r.idx, r.taxa]), readyItems?.map(i => [i.ticker, i.points?.length, i.points?.at(-1)?.[1]])]);
  const calc = useMemo((): { d: Comparison | null; error: string | null } => {
    if (!q.data) return { d: null, error: q.isError ? ERROR : null };
    try { return { d: computeComparison(q.data.bench, readyItems ?? q.data.items, c), error: null }; }
    catch { return { d: null, error: ERROR }; }
    // c changes with the weights; the math only reruns when the weights or the data change
  }, [q.data, q.isError, weights]);
  return { ...calc, loading: asset && !calc.d && !calc.error, version: `${range}|${q.dataUpdatedAt}|${weights}` };
}
