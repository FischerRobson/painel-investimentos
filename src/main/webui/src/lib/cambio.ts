// Cotações de moedas (/api/fx): cotação de compra em reais e histórico diário. Fonte: AwesomeAPI; quando ela limita as
// chamadas, a taxa de referência do BCE (source "bce"); se as duas caem, a última resposta boa (stale = quando foi buscada).
import { useQuery } from "@tanstack/react-query";
import { brl } from "./formato";
import { ApiError, getJson } from "./api";

export const FX_CODES = ["USD", "EUR", "GBP", "ARS", "JPY"] as const;
export const FX_SYM: Record<string, string> = { BRL: "R$", USD: "US$", EUR: "€", GBP: "£", ARS: "AR$", JPY: "¥" };

export type Quote = { bid: number; low: number; high: number; pct: number; name: string; time: number };
export type ExchangeRates = { quotes: Record<string, Quote | undefined>; history: Record<string, [number, number][] | undefined>; source?: "bce"; stale?: string };

export function useExchangeRates(days: number, asset = true) {
  return useQuery({
    queryKey: ["fx", days],
    enabled: asset,
    queryFn: () => getJson<ExchangeRates>(`/api/fx?days=${days}`),
    placeholderData: prev => prev, // ao trocar o período, mostra o anterior até chegar o novo
  });
}

export const fxWarning = (fx: ExchangeRates) =>
  fx.stale ? `Fontes de câmbio fora do ar: cotações de ${fx.stale}.`
    : fx.source === "bce" ? "AwesomeAPI limitou as consultas agora: cotação de referência do Banco Central Europeu (fechamento do dia útil)." : null;

export const fxError = (e: unknown) => e instanceof ApiError ? e.message : "Não consegui as cotações das moedas agora.";

// Valor em outra moeda: "US$ 18,45", "¥ 1.234"
export const moneyC = (v: number | null | undefined, c = "BRL") =>
  v == null ? "—" : (FX_SYM[c] || c) + " " + brl(v, c === "JPY" || c === "ARS" ? 0 : 2);

// Casas decimais da cotação: moedas baratas (iene, peso) precisam de mais
export const fxDec = (fx: ExchangeRates, c: string) => (fx.quotes[c]?.bid ?? 1) < 0.1 ? 5 : 4;
