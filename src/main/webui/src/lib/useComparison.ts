import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { getJson } from "./api";
import { computeComparison, comparisonRequest, type Benchmarks, type Comparison } from "./comparativo";
import type { Composition, AssetItem } from "./composicao";

const ERROR = "Não consegui carregar os dados de comparação agora.";

// itensProntos: cotações do mesmo período que a página já tem; sem eles, busca em /api/data
export function useComparison(c: Composition, range: string, asset: boolean, readyItems?: AssetItem[]) {
  const { fx, coins, tickers } = comparisonRequest(c);
  const q = useQuery({
    queryKey: ["comparativo", range, fx.join(","), coins.join(","), tickers.join(","), readyItems ? "sem-dados" : "com-dados"],
    enabled: asset,
    staleTime: Infinity, // busca uma vez por período, até recarregar a página
    retry: false,
    queryFn: async () => {
      const [bench, payload] = await Promise.all([
        getJson<Benchmarks>(`/api/benchmarks?range=${range}&fx=${fx.join(",")}&crypto=${coins.join(",")}`),
        !readyItems && tickers.length ? getJson<{ items?: AssetItem[] }>(`/api/data?range=${range}&symbols=${encodeURIComponent(tickers.join(","))}`) : { items: [] },
      ]);
      return { bench, items: payload.items || [] };
    },
  });
  // A conta usa os pesos de agora: mudar uma quantidade já muda o resultado
  const weights = JSON.stringify([c.equities.map(r => [r.t, r.value, r.cur, r.type]), c.cryptoRows.map(r => [r.t, r.value]), c.currencyRows.map(r => [r.c, r.value]),
    c.fixedIncomeRows.map(r => [r.id, r.calc?.net, r.idx, r.taxa]), readyItems?.map(i => [i.ticker, i.points?.length, i.points?.at(-1)?.[1]])]);
  const calc = useMemo((): { d: Comparison | null; error: string | null } => {
    if (!q.data) return { d: null, error: q.isError ? ERROR : null };
    try { return { d: computeComparison(q.data.bench, readyItems ?? q.data.items, c), error: null }; }
    catch { return { d: null, error: ERROR }; }
    // c muda junto com pesos; a conta só refaz quando os pesos ou os dados mudam
  }, [q.data, q.isError, weights]);
  return { ...calc, carregando: asset && !calc.d && !calc.error, versao: `${range}|${q.dataUpdatedAt}|${weights}` };
}
