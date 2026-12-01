import { fixedIncomeCalc, type BcbRates, type FixedIncomeHolding, type FixedIncomeValue } from "../engine";
import type { Belonging, PortfolioDoc, CurrencyHolding } from "./portfolio";
import type { ExchangeRates } from "./exchangeRates";

// Item de /api/data (cotação da brapi, proventos e histórico do Yahoo)
export type AssetItem = {
  ticker: string; price?: number | null; change?: number | null; changePct?: number | null;
  currency?: string; type?: string; sector?: string | null; div12m?: number | null; error?: string; points?: [number, number][];
};
export type CryptoPrice = { price: number; changePct?: number | null };
export type Position = { t: string; q: number };

export type EquityRow = {
  kind: "rv" | "cr"; t: string; q: number; type: string; label: string; // rotulo: setor da ação (ou o tipo, se não houver)
  cur: string; ok: boolean; err?: string;
  price: number | null; value: number | null; dayChg: number | null; div12: number | null;
};
export type FixedIncomeRow = FixedIncomeHolding & { calc: FixedIncomeValue | null };
export type CurrencyRow = CurrencyHolding & { ok: boolean; rate?: number; value: number | null; dayChg: number | null };
export type BelongingRow = Belonging & { value: number | null };

export type Composition = {
  equities: EquityRow[]; cryptoRows: EquityRow[]; fixedIncomeRows: FixedIncomeRow[]; currencyRows: CurrencyRow[]; belongingRows: BelongingRow[];
  stocksValue: number; fiisValue: number; cryptoValue: number; fixedIncomeValue: number; currenciesValue: number; belongingsValue: number; foreignValue: number;
  total: number; netWorth: number; dayTotal: number; dayPct: number | null; div12: number; fixedIncomeYield: number; fixedIncomeInvested: number;
  isEmpty: boolean;
};

// Setores do Yahoo/brapi em português; o que não estiver na lista aparece como veio
const SECTOR_PT: Record<string, string> = {
  "financial services": "Financeiro", "financial": "Financeiro", "utilities": "Utilidade pública", "energy": "Petróleo e energia",
  "basic materials": "Materiais básicos", "industrials": "Industrial", "consumer cyclical": "Consumo cíclico", "consumer defensive": "Consumo não cíclico",
  "healthcare": "Saúde", "technology": "Tecnologia", "communication services": "Comunicação", "real estate": "Imobiliário",
};
export const sectorPt = (s: string): string => SECTOR_PT[s.trim().toLowerCase()] ?? s;
function equityLabel(it: AssetItem | undefined): string {
  const kind = it?.type || "", sector = it?.sector ? sectorPt(it.sector) : "";
  if (kind === "FII") return "FII";
  if (kind === "Exterior") return sector ? `Exterior · ${sector}` : "Exterior";
  return sector || kind;
}

const sumBy = <T,>(arr: T[], f: (x: T) => number | null | undefined) => arr.reduce((a, x) => a + (f(x) || 0), 0);

export function buildComposition({ doc, assets, crypto, fx, rates, today, belongingValue }: {
  doc: PortfolioDoc;
  assets: Record<string, AssetItem>;
  crypto: Record<string, CryptoPrice | undefined>;
  fx: ExchangeRates | null | undefined;
  rates: BcbRates | null;
  today: string;
  belongingValue: (b: Belonging) => number | null;
}): Composition {
  const stocks = (doc.acoesFiis ?? []) as Position[], cryptoWeight = (doc.cripto ?? []) as Position[];
  const fixedIncomeWeight = (doc.rendaFixa ?? []) as FixedIncomeHolding[], currenciesWeight = doc.moedas ?? [], belongingsWeight = doc.bens ?? [];
  const fxRate = (c: string) => !c || c === "BRL" ? 1 : fx?.quotes?.[c]?.bid ?? null;

  // Ações e FIIs (ações do exterior convertidas para reais)
  const rv: EquityRow[] = stocks.map(w => {
    const it = assets[w.t];
    const cur = it?.currency || "BRL", rate = fxRate(cur);
    const ok = !!it && !it.error && it.price != null && rate != null;
    const price = it && !it.error ? it.price ?? null : null;
    const chg = !ok ? null : it.change != null ? it.change : it.changePct != null ? price! - price! / (1 + it.changePct / 100) : null;
    return {
      kind: "rv", t: w.t, q: w.q, type: it?.type || "", label: equityLabel(it), cur, ok, err: it?.error, price,
      value: ok ? w.q * price! * rate! : null, dayChg: chg != null ? chg * w.q * rate! : null,
      div12: ok ? (it.div12m || 0) * w.q * rate! : null,
    };
  });
  const cr: EquityRow[] = cryptoWeight.map(c => {
    const p = crypto[c.t];
    const chg = p && p.changePct != null ? p.price - p.price / (1 + p.changePct / 100) : null;
    return {
      kind: "cr", t: c.t, q: c.q, type: "Cripto", label: "Cripto", cur: "BRL", ok: !!p, price: p?.price ?? null,
      value: p ? c.q * p.price : null, dayChg: chg != null ? chg * c.q : null, div12: null,
    };
  });
  const rf: FixedIncomeRow[] = fixedIncomeWeight.map(e => ({ ...e, calc: rates ? fixedIncomeCalc(e, rates, today) : null }));
  const mo: CurrencyRow[] = currenciesWeight.map(m => {
    const q = fx?.quotes?.[m.c], value = q ? m.q * q.bid : null;
    return { ...m, ok: !!q, rate: q?.bid, value, dayChg: q && value != null ? value - value / (1 + q.pct / 100) : null };
  });
  const belongings: BelongingRow[] = belongingsWeight.map(b => ({ ...b, value: belongingValue(b) }));

  const vStocks = sumBy(rv.filter(r => r.type !== "FII"), r => r.value);
  const vFiis = sumBy(rv.filter(r => r.type === "FII"), r => r.value);
  const vCrypto = sumBy(cr, r => r.value);
  const vRf = sumBy(rf, r => r.calc?.net);
  const vFx = sumBy(mo, r => r.value);
  const vBelongings = sumBy(belongings, r => r.value);
  const vForeign = sumBy(rv.filter(r => r.type === "Exterior"), r => r.value);
  const total = vStocks + vFiis + vCrypto + vRf + vFx;
  const dayTotal = sumBy<EquityRow | CurrencyRow>([...rv, ...cr, ...mo], r => r.dayChg);
  const baseVar = vStocks + vFiis + vCrypto + vFx - dayTotal;
  return {
    equities: rv, cryptoRows: cr, fixedIncomeRows: rf, currencyRows: mo, belongingRows: belongings, stocksValue: vStocks, fiisValue: vFiis, cryptoValue: vCrypto, fixedIncomeValue: vRf, currenciesValue: vFx, belongingsValue: vBelongings, foreignValue: vForeign, total, netWorth: total + vBelongings,
    dayTotal, dayPct: baseVar ? dayTotal / baseVar * 100 : null,
    div12: sumBy(rv, r => r.div12),
    fixedIncomeYield: sumBy(rf, r => r.calc ? r.calc.net - r.aplicado : 0),
    fixedIncomeInvested: sumBy(rf, r => r.aplicado),
    isEmpty: !stocks.length && !cryptoWeight.length && !fixedIncomeWeight.length && !currenciesWeight.length && !belongingsWeight.length,
  };
}
