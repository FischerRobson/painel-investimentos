import { useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { usePageTitle } from "../../lib/usePageTitle";
import { apiFetch, getJson, errorText } from "../../lib/api";
import { CRYPTO_ERROR, useCryptoPrices } from "../../lib/useCryptoPrices";
import { usePortfolio } from "../../lib/portfolio";
import { useExchangeRates } from "../../lib/exchangeRates";
import { usePortfolioPreference } from "../../lib/usePreference";
import { buildComposition, type AssetItem, type Position } from "../../lib/composition";
import { computeHealth, monthOfDate, HEALTH_PREF, type FundamentalsItem, type Health } from "../../lib/health";
import { PortfolioError } from "../../components/PortfolioError";
import { HealthSummary } from "./HealthSummary";
import { WhereToInvest } from "./WhereToInvest";
import { Ranking } from "./Ranking";
import { Signals } from "./Signals";
import { Goals } from "./Goals";
import { Rebalance } from "./Rebalance";
import { HealthHistory } from "./HealthHistory";
import type { BcbRates } from "../../engine";
import { HealthSkeleton } from "../../components/Skeletons";
import { todayIso } from "../../lib/todayIso";

type MonthSummary = { month: string; expenses: number; areas?: Record<string, number> };

// Monthly fixed cost: average of up to the last 3 closed months with spending in Custos fixos
async function averageFixedCost(): Promise<number | null> {
  const month = todayIso().slice(0, 7);
  const r = await apiFetch(`/api/budget/summary?to=${month}&months=4`);
  if (!r.ok) throw new Error(await errorText(r));
  const v = ((await r.json()) as MonthSummary[]).filter(m => m.month < month && (m.areas?.fixedCosts ?? 0) > 0).slice(-3);
  return v.length ? v.reduce((s, m) => s + m.areas!.fixedCosts, 0) / v.length : null;
}

export function HealthPage() {
  usePageTitle("Saúde da carteira");
  const portfolio = usePortfolio();
  const doc = portfolio.doc;
  const [prefs, setPrefs] = usePortfolioPreference("saude", HEALTH_PREF);
  const stocks = (doc?.acoesFiis ?? []) as Position[], cryptoWeight = (doc?.cripto ?? []) as Position[];
  const candidates = (prefs?.candidatos ?? "").split(/[\s,;]+/).map(t => t.trim().toUpperCase()).filter(Boolean);
  const tickers = [...new Set([...stocks.map(a => a.t), ...candidates])];

  const payload = useQuery({
    queryKey: ["saude-data", tickers.join(",")], enabled: tickers.length > 0, placeholderData: prev => prev,
    queryFn: () => getJson<{ items: (AssetItem & FundamentalsItem)[] }>(`/api/data?range=1mo&symbols=${encodeURIComponent(tickers.join(","))}`),
  });
  const coins = cryptoWeight.map(c => c.t);
  const crypto = useCryptoPrices(coins);
  const needsFx = !!doc?.moedas?.length || (payload.data?.items ?? []).some(it => it.currency && it.currency !== "BRL");
  const exchange = useExchangeRates(30, needsFx);
  // CDI since the oldest investment or trade (to compare each asset with the CDI over the same period)
  const since = [...(doc?.operacoes ?? []).map(o => o.data), ...((doc?.rendaFixa ?? []) as { data: string }[]).map(t => t.data)].sort()[0] ?? null;
  const ratesData = useQuery({
    queryKey: ["rates", "saude", since], enabled: !!since, retry: false,
    queryFn: async () => {
      const j = await (await apiFetch(`/api/rates?from=${since}`)).json() as BcbRates & { error?: string };
      if (j.error) throw new Error(j.error);
      return j;
    },
  });
  const budget = useQuery({ queryKey: ["saude-custo-fixo"], queryFn: averageFixedCost, retry: false });

  const items = useMemo(() => Object.fromEntries((payload.data?.items ?? []).map(it => [it.ticker, it])), [payload.data]);
  const ready = !!doc && !!prefs && !(tickers.length && payload.isPending) && !crypto.loading && !(needsFx && exchange.isPending)
    && !(since && ratesData.isPending && !ratesData.isError) && !budget.isPending;
  const today = todayIso();
  const health: Health | null = useMemo(() => {
    if (!ready || !doc || !prefs) return null;
    const composition = buildComposition({ doc, assets: items as Record<string, AssetItem>, crypto: crypto.prices ?? {}, fx: exchange.data, rates: ratesData.data ?? null, today, belongingValue: () => null });
    return computeHealth({ composition, items, rates: ratesData.data ?? null, today, fixedCost: budget.data ?? null, prefs, trades: doc.operacoes ?? [], dividends: doc.proventos ?? [] });
    // prefs comes from doc.preferencias: it changes with doc
  }, [ready, doc, items, crypto.prices, exchange.data, ratesData.data, budget.data, today]);

  // Saves the month's score (one per month, updated if it changes) for the history and to know how long an asset has been weak.
  // With a source down (or still showing the previous answer) the score is incomplete and must not replace the month's.
  const incompleteData = payload.isError || payload.isPlaceholderData || crypto.failed || crypto.stale || ratesData.isError || budget.isError
    || (needsFx && exchange.isError) || !!health?.unquoted.length;
  useEffect(() => {
    if (!health || !prefs || incompleteData || health.overall == null) return;
    const month = monthOfDate(today), current = prefs.hist[month];
    if (current && current.geral === health.record.geral && JSON.stringify(current.ativos) === JSON.stringify(health.record.ativos)) return;
    setPrefs(p => ({ ...p, hist: { ...p.hist, [month]: health.record } }));
    // only reacts to a new calculation; prefs is read from the same document version
  }, [health, incompleteData]);

  if (portfolio.error) return <PortfolioError message={portfolio.error} />;
  if (!doc || !prefs) return <HealthSkeleton />;
  if (!stocks.length && !cryptoWeight.length && !(doc.rendaFixa ?? []).length) {
    return <div className="panel"><h2>Saúde da carteira</h2><div className="hint" style={{ margin: 0 }}>Adicione ativos em Carteira para ver a análise.</div></div>;
  }
  if (!health) return <HealthSkeleton />;

  const warnings = [
    payload.isError && "Não consegui as cotações e os indicadores agora: as notas dos ativos podem estar incompletas.",
    crypto.failed && CRYPTO_ERROR,
    ratesData.isError && "Não consegui o CDI do Banco Central: a comparação com o CDI fica de fora.",
  ].filter(Boolean) as string[];

  return <>
    <HealthSummary health={health} warnings={warnings} />
    <WhereToInvest health={health} prefs={prefs} setPrefs={setPrefs} />
    <Ranking health={health} />
    <Signals health={health} prefs={prefs} setPrefs={setPrefs} />
    <Goals health={health} prefs={prefs} setPrefs={setPrefs} />
    <Rebalance health={health} prefs={prefs} setPrefs={setPrefs} trades={doc.operacoes ?? []} today={today} />
    <HealthHistory history={prefs.hist} />
  </>;
}
