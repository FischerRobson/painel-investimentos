import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "./api";
import type { PrecoCripto } from "./composicao";

export const CRYPTO_ERROR = "Não consegui o preço das criptos agora (CoinGecko).";

export function useCryptoPrices(coins: string[]) {
  const ids = coins.join(",");
  const query = useQuery({
    queryKey: ["crypto", ids],
    enabled: !!ids,
    queryFn: async () => (await (await apiFetch(`/api/crypto?coins=${ids}`)).json()) as { prices?: Record<string, PrecoCripto>; error?: string },
    placeholderData: prev => prev,
    retry: false,
  });
  return {
    prices: query.data?.prices,
    loading: !!ids && query.isPending,
    stale: query.isPlaceholderData,
    failed: !!ids && (query.isError || !!query.data?.error),
  };
}
