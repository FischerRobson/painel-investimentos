import { useQuery } from "@tanstack/react-query";
import { apiFetch, getJson } from "./api";
import { usePortfolio } from "./portfolio";
import { trailing12, focusScenario, currentRates, type FocusRow, type ScenarioMode, type BcbRates, type TreasuryData, type FixedIncomeHolding } from "../engine";

export const isoBR = (d?: string | null): string => d ? d.split("-").reverse().join("/") : "—";

type RatesPayload = BcbRates & { stale?: string; error?: string };

// Portfolio bonds and the BCB series since the oldest investment. No bonds, no rates.
export function useFixedIncome() {
  const portfolio = usePortfolio();
  const bonds = (portfolio.doc?.rendaFixa ?? []) as FixedIncomeHolding[];
  const since = bonds.map(e => e.data).sort()[0] ?? null;
  const q = useQuery({
    queryKey: ["rates", since],
    enabled: !!since,
    queryFn: async () => {
      // The backend answers 200 with {error} when the BCB fails and there is no saved copy
      const j = await (await apiFetch(`/api/rates?from=${since}`)).json() as RatesPayload;
      if (j.error) throw new Error(j.error + " Tentando de novo em 1 minuto.");
      return j;
    },
    retry: false,
    refetchInterval: q => q.state.status === "error" ? 60_000 : false,
  });
  const rates = q.data ?? null;
  const ratesError = q.error ? q.error.message
    : rates?.stale ? `Banco Central fora do ar agora: usando as taxas salvas em ${rates.stale}.` : null;
  return {
    loaded: !!portfolio.doc, portfolioError: portfolio.error, bonds, rates, ratesErr: ratesError,
    current: rates ? currentRates(rates) : null, // current CDI and IPCA (% p.a.); null without fixed income
  };
}

export type ThermometerData = {
  ipca: [string, number][]; selic?: [string, number][]; cdi?: [string, number][];
  focus?: FocusRow[]; focusData?: string; focusErro?: string;
};

export function useThermometer() {
  return useQuery({
    queryKey: ["termometro"],
    queryFn: async () => {
      let j: ThermometerData & { error?: string };
      try { j = await (await apiFetch("/api/termometro")).json(); }
      catch { throw new Error("Não consegui os dados do Banco Central agora."); }
      if (j.error) throw new Error(j.error);
      return j as ThermometerData;
    },
    staleTime: Infinity, // the server caches for 6 h; the page keeps the first answer
    retry: false,
  });
}

// Rates and prices of the last day the Tesouro published (a few days late). On failure the tools keep the typed rates:
// the error only hides the buttons.
export function useTreasury() {
  return useQuery({
    queryKey: ["tesouro"],
    queryFn: async () => {
      const j = await (await apiFetch("/api/tesouro")).json() as TreasuryData & { error?: string };
      if (j.error) throw new Error(j.error);
      return j as TreasuryData;
    },
    staleTime: Infinity, // the server caches for 6 h
    retry: false,
  });
}

// Average Selic and IPCA scenario: Focus when available, otherwise the last actual data
export function thermometerScenario(t: ThermometerData | undefined, years: number, mode: ScenarioMode) {
  if (t?.focus?.length) return { ...focusScenario(t.focus, new Date().getFullYear(), years, mode), withoutFocus: false };
  return {
    selic: t?.selic?.at(-1)?.[1] ?? null,
    ipca: t?.ipca ? trailing12(t.ipca.map(([date, value]) => ({ date, value }))).at(-1)?.value ?? null : null,
    withoutFocus: true,
  };
}

export type NetWorthSnapshot = { t: number; i: number; [k: string]: number };
export function useHistory() {
  return useQuery({ queryKey: ["historico"], queryFn: () => getJson<Record<string, NetWorthSnapshot>>("/api/historico") });
}

// Built from the 6 pm snapshot on B3 trading days. pnl = previous day's quantity × price change (null without a price).
export type PositionKind = "stock" | "crypto" | "fx" | "fixedIncome";
export type PositionRow = {
  kind: PositionKind; key: string; asset: string; notional: number; price: number; pv: number; ppv: number; pnl: number | null;
  currency?: string; gross?: number; taxRate?: number; staleSince?: string; missing?: boolean;
};
export type DayPositionsData = { date: string; previousDate?: string; takenAt: string; positions: PositionRow[]; totals: { pv: number; ppv: number; pnl: number } };

export function usePositionDates() {
  return useQuery({ queryKey: ["positions"], queryFn: () => getJson<string[]>("/api/positions") });
}

export function usePositions(data: string | null | undefined) {
  return useQuery({
    queryKey: ["positions", data], enabled: !!data, retry: false, staleTime: Infinity, // a saved day never changes
    queryFn: () => getJson<DayPositionsData>(`/api/positions/${data}`),
  });
}

// "2 anos e 3 meses"; "mai. de 2027" (m months from today)
export const formatTerm = (m: number): string => {
  const a = Math.floor(m / 12), mm = m % 12;
  return [a ? `${a} ano${a > 1 ? "s" : ""}` : "", mm ? `${mm} ${mm > 1 ? "meses" : "mês"}` : ""].filter(Boolean).join(" e ") || "agora";
};
export const monthYear = (m: number): string => {
  const d = new Date(); d.setMonth(d.getMonth() + m);
  return d.toLocaleDateString("pt-BR", { month: "short", year: "numeric" });
};
