import { useQuery } from "@tanstack/react-query";
import { apiFetch, getJson } from "./api";
import { usePortfolio } from "./portfolio";
import { trailing12, focusScenario, currentRates, type FocusRow, type ScenarioMode, type BcbRates, type TreasuryData, type FixedIncomeHolding } from "../engine";

export const isoBR = (d?: string | null): string => d ? d.split("-").reverse().join("/") : "—";

type RatesPayload = BcbRates & { stale?: string; error?: string };

// Títulos da carteira e as séries do BCB desde a aplicação mais antiga. Sem títulos, não há taxas.
export function useFixedIncome() {
  const portfolio = usePortfolio();
  const bonds = (portfolio.doc?.rendaFixa ?? []) as FixedIncomeHolding[];
  const since = bonds.map(e => e.data).sort()[0] ?? null;
  const q = useQuery({
    queryKey: ["rates", since],
    enabled: !!since,
    queryFn: async () => {
      // O backend responde 200 com {error} quando o BCB falha e não há cópia salva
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
    current: rates ? currentRates(rates) : null, // CDI e IPCA atuais (% a.a.); null sem renda fixa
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
    staleTime: Infinity, // o servidor guarda por 6 h; na página vale a primeira resposta
    retry: false,
  });
}

// Tesouro Direto (/api/tesouro)
// Taxas e preços do último dia publicado pelo Tesouro (sai com alguns dias de atraso). Se falhar, as ferramentas seguem com
// as taxas digitadas: o erro só esconde os botões.
export function useTreasury() {
  return useQuery({
    queryKey: ["tesouro"],
    queryFn: async () => {
      const j = await (await apiFetch("/api/tesouro")).json() as TreasuryData & { error?: string };
      if (j.error) throw new Error(j.error);
      return j as TreasuryData;
    },
    staleTime: Infinity, // o servidor guarda por 6 h
    retry: false,
  });
}

// Cenário de Selic e IPCA médios: Focus quando disponível; senão, o último dado realizado
export function thermometerScenario(t: ThermometerData | undefined, years: number, mode: ScenarioMode) {
  if (t?.focus?.length) return { ...focusScenario(t.focus, new Date().getFullYear(), years, mode), semFocus: false };
  return {
    selic: t?.selic?.at(-1)?.[1] ?? null,
    ipca: t?.ipca ? trailing12(t.ipca.map(([date, value]) => ({ date, value }))).at(-1)?.value ?? null : null,
    semFocus: true,
  };
}

export type NetWorthSnapshot = { t: number; i: number; [k: string]: number };
export function useHistory() {
  return useQuery({ queryKey: ["historico"], queryFn: () => getJson<Record<string, NetWorthSnapshot>>("/api/historico") });
}

// Posições do dia (/api/positions)
// Montadas pela foto das 18h nos dias de pregão da B3. pnl = quantidade do dia anterior × variação do preço (null sem preço).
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
    queryKey: ["positions", data], enabled: !!data, retry: false, staleTime: Infinity, // um dia salvo não muda
    queryFn: () => getJson<DayPositionsData>(`/api/positions/${data}`),
  });
}

// Datas para tabelas
// "2 anos e 3 meses"; "mai. de 2027" (m meses a partir de hoje)
export const formatTerm = (m: number): string => {
  const a = Math.floor(m / 12), mm = m % 12;
  return [a ? `${a} ano${a > 1 ? "s" : ""}` : "", mm ? `${mm} ${mm > 1 ? "meses" : "mês"}` : ""].filter(Boolean).join(" e ") || "agora";
};
export const monthYear = (m: number): string => {
  const d = new Date(); d.setMonth(d.getMonth() + m);
  return d.toLocaleDateString("pt-BR", { month: "short", year: "numeric" });
};
