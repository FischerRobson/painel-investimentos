export type Point = { date: string; value: number };
/** BCB daily series: ["YYYY-MM-DD", value]. */
export type DailySeries = [string, number][];

// Regressive income tax table for fixed income, by calendar days since the investment
export const incomeTaxRate = (days: number): number => days <= 180 ? 0.225 : days <= 360 ? 0.20 : days <= 720 ? 0.175 : 0.15;

// Contribution at the end of each month, constant return, no income tax, up to 50 years. real = true discounts inflation.
// Possible income = the month's interest minus a safety margin (25% by default, for taxes and reinvestment),
// per the AUVP rule (Module 2: "look at last month's interest and subtract 25%").
export const INCOME_MARGIN = 0.25;
export type SimulateCfg = {
  initial: number; contribution: number; rate: number; inflation: number; real?: boolean;
  target?: number | null; income?: number | null; incomeMargin?: number;
};
export type SimulateRow = { m: number; balance: number; contributed: number };
export function simulate(cfg: SimulateCfg) {
  const margin = cfg.incomeMargin ?? INCOME_MARGIN;
  const nominal = Math.pow(1 + cfg.rate / 100, 1 / 12) - 1;
  const r = cfg.real ? Math.pow((1 + cfg.rate / 100) / (1 + cfg.inflation / 100), 1 / 12) - 1 : nominal;
  let balance = cfg.initial, contributed = cfg.initial;
  let targetMonth: number | null = null, incomeMonth: number | null = null;
  const rows: SimulateRow[] = [{ m: 0, balance, contributed }];
  for (let m = 1; m <= 600; m++) {
    balance = balance * (1 + r) + cfg.contribution;
    contributed += cfg.contribution;
    rows.push({ m, balance, contributed });
    if (targetMonth == null && cfg.target && balance >= cfg.target) targetMonth = m;
    if (incomeMonth == null && cfg.income && balance * r * (1 - margin) >= cfg.income) incomeMonth = m;
  }
  return { rows, r, targetMonth, incomeMonth, margin };
}
// Nominal rate (% p.a.) that yields `real` % above inflation (Fisher). AUVP assumption: 8% real in the long run.
export const REAL_RATE_ASSUMPTION = 8;
export const nominalFromReal = (real: number, inflation: number): number => ((1 + real / 100) * (1 + inflation / 100) - 1) * 100;

// Rates in % p.a. Fisher equation: (1 + fixed) = (1 + IPCA) × (1 + real rate).
// The break-even inflation is the average annual IPCA that makes both return the same.
export const breakEvenIpca = (pre: number, real: number): number => ((1 + pre / 100) / (1 + real / 100) - 1) * 100;
export const fixedRateFactor = (pre: number, years: number): number => Math.pow(1 + pre / 100, years);
export const ipcaFactor = (real: number, ipca: number, years: number): number => Math.pow((1 + ipca / 100) * (1 + real / 100), years);

export type Redemption = { gross: number; tax: number; net: number; real: number };
function redemption(amount: number, factor: number, years: number, ipca: number): Redemption {
  const gross = amount * factor;
  const taxAmount = Math.max(0, gross - amount) * incomeTaxRate(Math.round(years * 365));
  const netValue = gross - taxAmount;
  return { gross, tax: taxAmount, net: netValue, real: netValue / Math.pow(1 + ipca / 100, years) };
}

export type Winner = "empate" | "ipca" | "pre";
export function ipcaVsFixed({ amount, years, pre, real, ipca }: { amount: number; years: number; pre: number; real: number; ipca: number }) {
  const p = redemption(amount, fixedRateFactor(pre, years), years, ipca);
  const i = redemption(amount, ipcaFactor(real, ipca, years), years, ipca);
  const diff = i.net - p.net;
  const winner: Winner = Math.abs(diff) < 0.005 ? "empate" : diff > 0 ? "ipca" : "pre";
  return { pre: p, ipca: i, difference: diff, winner, breakEven: breakEvenIpca(pre, real) };
}

export function trailing12(monthly: Point[]): Point[] {
  const out: Point[] = [];
  for (let i = 11; i < monthly.length; i++) {
    const factor = monthly.slice(i - 11, i + 1).reduce((a, p) => a * (1 + p.value / 100), 1);
    out.push({ date: monthly[i].date, value: (factor - 1) * 100 });
  }
  return out;
}
// Daily CDI (% per business day) to the equivalent annual rate on a 252 business day basis (%).
export const annualCdi = (daily: number): number => (Math.pow(1 + daily / 100, 252) - 1) * 100;
// Ex-post real rate: nominal rate (Selic) discounted by the 12-month IPCA (%).
export const realRate = (nominal: number, inflation: number): number => ((1 + nominal / 100) / (1 + inflation / 100) - 1) * 100;

// Scenario rates in % p.a., averaged over the term. CDI = Selic − 0.10 p.p. (AUVP, Module 3: e.g. Selic 13% and a CDB at
// 108% of CDI = 12.90% × 1.08 = 13.932%). Tesouro Selic (p.selic) earns the Selic itself.
// Estimate: income tax uses the regressive table for the whole term; a product that matures earlier is reinvested at the CDI.
export const SPREAD_CDI = 0.10;
export const cdiFromSelic = (selic: number): number => selic - SPREAD_CDI;
export type IndexType = "cdi" | "pre" | "ipca";
export type FixedIncomeProduct = {
  nome?: string; tipo?: string; idx: IndexType; taxa: number; isento?: boolean; anosVenc: number; selic?: boolean;
  /** Existing investment: income tax base (amount invested) and days from the investment to the end of the term. */
  irBase?: number | null; irDias?: number;
  [extra: string]: unknown;
};
export type StatusRF = "ok" | "antes" | "depois";
export type FixedIncomeResult<P extends FixedIncomeProduct> = P & {
  status: StatusRF; gross: number | null; tax: number | null; net: number | null; real: number | null;
};
export function compareFixedIncome<P extends FixedIncomeProduct>({ amount, years, selic, ipca, products }:
  { amount: number; years: number; selic: number; ipca: number; products: P[] }): FixedIncomeResult<P>[] {
  const cdi = cdiFromSelic(selic);
  return products.map(p => {
    const m = Math.min(p.anosVenc, years);
    const base = p.selic ? selic : cdi;
    const factor = p.idx === "cdi" ? Math.pow(1 + (base / 100) * (p.taxa / 100), m)
      : p.idx === "pre" ? fixedRateFactor(p.taxa, m)
      : ipcaFactor(p.taxa, ipca, m);
    let gross = amount * factor;
    if (p.anosVenc < years) gross *= Math.pow(1 + cdi / 100, years - p.anosVenc); // reinvested at 100% of CDI after maturity
    const status: StatusRF = p.anosVenc > years ? "depois" : p.anosVenc < years ? "antes" : "ok";
    if (status === "depois") return { ...p, status, gross: null, tax: null, net: null, real: null };
    // Existing investment: tax applies to the gain since the investment, at the rate for the whole term (irDias).
    const taxAmount = p.isento ? 0 : p.irBase != null ? Math.max(0, gross - p.irBase) * incomeTaxRate(p.irDias ?? NaN) /* without irDias the old JS fell back to 15% */
      : Math.max(0, gross - amount) * incomeTaxRate(Math.round(years * 365));
    const netValue = gross - taxAmount;
    return { ...p, status, gross, tax: taxAmount, net: netValue, real: netValue / Math.pow(1 + ipca / 100, years) };
  });
}

export type FocusRow = { indicador: string; ano: string | number; mediana: number; minimo: number; maximo: number };
export type ScenarioMode = "base" | "juros-caem" | "juros-sobem" | "inflacao-sobe";
// Scenario rates from the Focus survey: average of the years in the term (the last year repeats for later ones).
// base = medians; juros-caem / juros-sobem = Selic at the minimum / maximum; inflacao-sobe = IPCA at the maximum.
export function focusScenario(focus: FocusRow[], startYear: number, years: number, mode: ScenarioMode) {
  type FocusField = "mediana" | "minimo" | "maximo";
  const at = (ind: string, year: number, field: FocusField) => {
    const rows = focus.filter(f => f.indicador === ind);
    const target = rows.filter(f => Number(f.ano) <= year).sort((a, b) => Number(b.ano) - Number(a.ano))[0]
      || rows.sort((a, b) => Number(a.ano) - Number(b.ano))[0];
    return target ? target[field] : null;
  };
  const termYears = Array.from({ length: Math.max(1, Math.ceil(years)) }, (_, k) => startYear + k);
  const average = (ind: string, field: FocusField) => {
    const v = termYears.map(a => at(ind, a, field)).filter((x): x is number => x != null);
    return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null;
  };
  const selicField: FocusField = mode === "juros-caem" ? "minimo" : mode === "juros-sobem" ? "maximo" : "mediana";
  const ipcaField: FocusField = mode === "inflacao-sobe" ? "maximo" : "mediana";
  return { selic: average("Selic", selicField), ipca: average("IPCA", ipcaField) };
}

// Dates are "YYYY-MM-DD". Business days = Mon–Fri without holidays (approximates the 252 business day convention).
const DAY_MS = 86400000;
const localTime = (d: string) => new Date(d + "T12:00:00").getTime();
export const calendarDaysBetween = (a: string, b: string): number => Math.round((localTime(b) - localTime(a)) / DAY_MS);
export function businessDays(a: string, b: string): number {
  let n = 0;
  for (let t = localTime(a) + DAY_MS; t <= localTime(b); t += DAY_MS) {
    const w = new Date(t).getDay();
    if (w !== 0 && w !== 6) n++;
  }
  return n;
}
// Accumulated inflation from start to end, month by month; months without a published IPCA use projectedIpca.
// The IPCA+ VNA lags the index; this uses the month of the date.
export function ipcaPeriodFactor(monthly: Point[], start: string, end: string, projectedIpca: number): number {
  const lookup = new Map(monthly.map(p => [p.date.slice(0, 7), p.value]));
  let [y, m] = start.slice(0, 7).split("-").map(Number);
  const [fy, fm] = end.slice(0, 7).split("-").map(Number);
  let f = 1;
  while (y < fy || (y === fy && m < fm)) {
    const k = `${y}-${String(m).padStart(2, "0")}`;
    const v = lookup.get(k);
    f *= v !== undefined ? 1 + v / 100 : Math.pow(1 + projectedIpca / 100, 1 / 12);
    if (++m > 12) { m = 1; y++; }
  }
  return f;
}
export type MarkToMarketConfig = {
  quantity: number; buyUnitPrice: number; contractRate: number; marketRate: number;
  purchaseDate: string; analysisDate: string; maturityDate: string;
  accrualToday?: number; accrualAtMaturity?: number; cdiRate: number; reinvestPct?: number;
};
// Value of a bond bought at buyUnitPrice and contractRate (% p.a.; real rate for IPCA+). accrualToday/accrualAtMaturity:
// IPCA correction factors (1 for fixed rate). Selling now: tax for the time since purchase. Holding: tax for the whole term.
// Reinvesting: reinvestPct% of cdiRate, taxed for the remaining term.
export function markToMarket({ quantity: qty, buyUnitPrice, contractRate, marketRate, purchaseDate, analysisDate, maturityDate, accrualToday = 1, accrualAtMaturity = 1, cdiRate, reinvestPct = 100 }: MarkToMarketConfig) {
  if (analysisDate >= maturityDate) return null;
  const r = contractRate / 100, rm = marketRate / 100;
  const elapsedBusinessDays = businessDays(purchaseDate, analysisDate), remainingBusinessDays = businessDays(analysisDate, maturityDate), totalBusinessDays = businessDays(purchaseDate, maturityDate);
  const elapsedCalendarDays = calendarDaysBetween(purchaseDate, analysisDate), remainingCalendarDays = calendarDaysBetween(analysisDate, maturityDate), totalCalendarDays = calendarDaysBetween(purchaseDate, maturityDate);
  const theoreticalUnitPrice = buyUnitPrice * accrualToday * Math.pow(1 + r, elapsedBusinessDays / 252);
  const marketUnitPrice = theoreticalUnitPrice * Math.pow((1 + r) / (1 + rm), remainingBusinessDays / 252);
  const maturityUnitPrice = buyUnitPrice * Math.pow(1 + r, totalBusinessDays / 252) * accrualAtMaturity;             // face value
  const cost = qty * buyUnitPrice;
  const grossSale = qty * marketUnitPrice;
  const saleTax = Math.max(0, grossSale - cost) * incomeTaxRate(elapsedCalendarDays);
  const netSale = grossSale - saleTax;
  const reinvestRate = cdiRate * reinvestPct / 100;
  const reinvestGross = netSale * Math.pow(1 + reinvestRate / 100, remainingBusinessDays / 252);
  const reinvestTax = Math.max(0, reinvestGross - netSale) * incomeTaxRate(remainingCalendarDays);
  const netReinvested = reinvestGross - reinvestTax;
  const grossAtMaturity = qty * maturityUnitPrice;
  const maturityTax = Math.max(0, grossAtMaturity - cost) * incomeTaxRate(totalCalendarDays);
  const netAtMaturity = grossAtMaturity - maturityTax;
  return {
    theoreticalUnitPrice, marketUnitPrice, maturityUnitPrice,
    theoreticalValue: qty * theoreticalUnitPrice, marketValue: grossSale,
    grossProfit: grossSale - cost, saleTax, netSale,
    netReinvested, reinvestRate,
    grossAtMaturity, maturityTax, netAtMaturity,
    difference: netReinvested - netAtMaturity,
    // Share of the gain up to maturity that selling today already delivers (gross).
    // AUVP, Module 3: once a bond delivers 80–90% of the contracted return well before maturity, you can sell.
    earnedShare: grossAtMaturity > cost ? (grossSale - cost) / (grossAtMaturity - cost) : null,
    remainingBusinessDays, remainingCalendarDays,
  };
}

// Today's value of a fixed income investment made on `date`, from the BCB daily CDI series (% per day) and the monthly IPCA;
// months without a published IPCA use projectedIpca. value is null without the CDI series; coverage is false when the
// series starts after the investment (the value is underestimated).
export function fixedIncomeCurrentValue({ invested, idx, rate, date: data, today, cdiSeries = [], monthlyIpca = [], projectedIpca = 0 }: {
  invested: number; idx: IndexType; rate: number; date: string; today: string;
  cdiSeries?: DailySeries; monthlyIpca?: Point[]; projectedIpca?: number;
}): { value: number | null; coverage: boolean } {
  const years = calendarDaysBetween(data, today) / 365;
  if (idx === "pre") return { value: invested * Math.pow(1 + rate / 100, years), coverage: true };
  if (idx === "ipca") {
    const factor = ipcaPeriodFactor(monthlyIpca, data, today, projectedIpca) * Math.pow(1 + rate / 100, years);
    return { value: invested * factor, coverage: monthlyIpca.length > 0 };
  }
  if (!cdiSeries.length) return { value: null, coverage: false };
  let factor = 1;
  for (const [d, v] of cdiSeries) {
    if (d >= data && d < today) factor *= 1 + (rate / 100) * (v / 100);
  }
  return { value: invested * factor, coverage: cdiSeries[0][0] <= data };
}

// Same convention as the simulator. No income tax: a gross estimate.
const monthlyRate = (annualRate: number) => Math.pow(1 + annualRate / 100, 1 / 12) - 1;

// Monthly contribution (end of month) to reach `target` in `months` starting from `current`.
// Zero if `current` is already enough; null if the term is not positive.
export function monthlyContribution({ target, current = 0, months, annualRate }: { target: number; current?: number; months: number; annualRate: number }): number | null {
  if (!(months > 0)) return null;
  const r = monthlyRate(annualRate), n = months;
  const currentFuture = current * Math.pow(1 + r, n);
  if (currentFuture >= target) return 0;
  if (r === 0) return (target - current) / n;
  return (target - currentFuture) * r / (Math.pow(1 + r, n) - 1);
}

// Months to reach `target` with a fixed monthly contribution. Zero if already there; null if it never gets there.
export function monthsToTarget({ target, current = 0, contribution, annualRate }: { target: number; current?: number; contribution: number; annualRate: number }): number | null {
  if (current >= target) return 0;
  const r = monthlyRate(annualRate);
  if (r === 0) return contribution > 0 ? (target - current) / contribution : null;
  const num = target * r + contribution, den = current * r + contribution;
  if (num <= 0 || den <= 0) return null;
  return Math.log(num / den) / Math.log(1 + r);
}

/** Fundamentus indicators (fractions: 0.15 = 15%). Zero means "no data". */
export type Fundamentals = {
  pl?: number | null; pvp?: number | null; evEbitda?: number | null; roe?: number | null; roic?: number | null;
  margemLiq?: number | null; divLiqPatrim?: number | null; crescRec5a?: number | null; dy?: number | null;
  liquidez?: number | null; ffoYield?: number | null; vacancia?: number | null; capRate?: number | null;
  imoveis?: number | null; segmento?: string | null;
  [extra: string]: unknown;
};
export type CriterionFormat = "x" | "%" | "R$" | "n";
type Criterion = {
  id: string; name: string; weight: number; value: (f: Fundamentals) => number | null | undefined; fmt: CriterionFormat;
  negativeScoresZero?: boolean;
} & ({ zero: number; hundred: number; range?: undefined } | { range: [number, number, number, number]; zero?: undefined; hundred?: undefined });

// Each criterion scores 0–100 by linear interpolation between `zero` (score 0) and `hundred` (score 100), which works both
// when higher is better and when lower is better (debt, P/E). 0 or missing means no data (Fundamentus uses 0 for that):
// the criterion leaves the average and its weight is redistributed. A negative price multiple is not "cheap": score 0.
export const linearScore = (v: number, zero: number, hundred: number): number => Math.max(0, Math.min(100, (v - zero) / (hundred - zero) * 100));
// Score by ideal band, for metrics where too little is bad and too much is suspicious, like FII P/B and DY (AUVP, Module 4.2).
export function bandScore(v: number, zeroLow: number, hundredLow: number, hundredHigh: number, zeroHigh: number): number {
  if (v <= zeroLow || v >= zeroHigh) return 0;
  if (v < hundredLow) return linearScore(v, zeroLow, hundredLow);
  if (v > hundredHigh) return linearScore(v, zeroHigh, hundredHigh);
  return 100;
}
const pctBR = (v: number, d = 1) => (v * 100).toFixed(d).replace(".", ",") + "%";
const numBR = (v: number, d = 2) => v.toFixed(d).replace(".", ",");
const noAccent = (s: string | null | undefined) => (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const STOCK_CRITERIA: Criterion[] = [
  { id: "pl", name: "P/L", weight: 13, zero: 25, hundred: 8, negativeScoresZero: true, value: f => f.pl, fmt: "x" },
  { id: "pvp", name: "P/VP", weight: 10, zero: 4, hundred: 1, negativeScoresZero: true, value: f => f.pvp, fmt: "x" },
  { id: "evEbitda", name: "EV/EBITDA", weight: 9, zero: 15, hundred: 5, negativeScoresZero: true, value: f => f.evEbitda, fmt: "x" },
  { id: "roe", name: "ROE", weight: 13, zero: 0, hundred: 0.20, value: f => f.roe, fmt: "%" },
  { id: "roic", name: "ROIC", weight: 10, zero: 0, hundred: 0.15, value: f => f.roic, fmt: "%" },
  { id: "margem", name: "Margem líquida", weight: 10, zero: 0, hundred: 0.20, value: f => f.margemLiq, fmt: "%" },
  { id: "divida", name: "Dívida líquida / patrimônio", weight: 10, zero: 3, hundred: 0, value: f => f.divLiqPatrim, fmt: "x" },
  { id: "cresc", name: "Crescimento da receita (5 anos)", weight: 10, zero: -0.10, hundred: 0.15, value: f => f.crescRec5a, fmt: "%" },
  { id: "dy", name: "Dividend yield", weight: 15, zero: 0, hundred: 0.10, value: f => f.dy, fmt: "%" },
];

// Brick FIIs (physical properties) are also scored on vacancy, cap rate and diversification; paper FIIs and funds of funds
// have no property of their own to measure. P/B and DY use bands (AUVP, Module 4.2): P/B below 1 is ideal, a little above 1
// only removes the safety margin, and an extremely low P/B (0.20–0.30) usually hides a problem. A 15–20% DY is too good to be
// true until proven otherwise (default, property sales, a one-off payout).
const FII_PB_RANGE: [number, number, number, number] = [0.5, 0.8, 1.0, 1.3];
const FII_DY_RANGE: [number, number, number, number] = [0.04, 0.08, 0.12, 0.20];
const PAPER_FII_CRITERIA: Criterion[] = [
  { id: "dy", name: "Dividend yield", weight: 30, range: FII_DY_RANGE, value: f => f.dy, fmt: "%" },
  { id: "pvp", name: "P/VP", weight: 25, range: FII_PB_RANGE, negativeScoresZero: true, value: f => f.pvp, fmt: "x" },
  { id: "ffo", name: "FFO cobre o dividendo", weight: 25, zero: 0.6, hundred: 1.0, value: f => ratioFfo(f), fmt: "x" },
  { id: "liq", name: "Liquidez", weight: 20, zero: 100000, hundred: 2000000, value: f => f.liquidez, fmt: "R$" },
];
const PROPERTY_FII_CRITERIA: Criterion[] = [
  { id: "dy", name: "Dividend yield", weight: 25, range: FII_DY_RANGE, value: f => f.dy, fmt: "%" },
  { id: "pvp", name: "P/VP", weight: 20, range: FII_PB_RANGE, negativeScoresZero: true, value: f => f.pvp, fmt: "x" },
  { id: "ffo", name: "FFO cobre o dividendo", weight: 15, zero: 0.6, hundred: 1.0, value: f => ratioFfo(f), fmt: "x" },
  { id: "liq", name: "Liquidez", weight: 10, zero: 100000, hundred: 2000000, value: f => f.liquidez, fmt: "R$" },
  { id: "vacancia", name: "Vacância média", weight: 15, zero: 0.20, hundred: 0, value: f => f.vacancia, fmt: "%" },
  { id: "capRate", name: "Cap rate", weight: 10, zero: 0.05, hundred: 0.10, value: f => f.capRate, fmt: "%" },
  { id: "imoveis", name: "Número de imóveis", weight: 5, zero: 1, hundred: 10, value: f => f.imoveis, fmt: "n" },
];

// FFO / dividend: above 1 the fund pays out less than its recurring cash flow
function ratioFfo(f: Fundamentals): number | null {
  return f.ffoYield! > 0 && f.dy! > 0 ? f.ffoYield! / f.dy! : null;
}

export type FiiType = "papel" | "tijolo";
// The Fundamentus segment is not enough: paper funds show up as "Multicategoria" or "Outros" (e.g. KNCR11, HCTR11), so a fund
// with no property of its own or with a receivables name also counts as paper. Hybrids with properties (e.g. KNRI11) are brick.
export function fiiType(segment: string | null | undefined, { properties, name }: { properties?: number | null; name?: string | null } = {}): FiiType {
  const s = noAccent(segment), n = noAccent(name);
  if (/papel|\bcri\b|titulos|val\.? ?mob|fundo de fundos|fundos de fundos|\bfof\b/.test(s)) return "papel";
  if (properties === 0) return "papel";
  if (/receb|securit|\bcri\b|credito imob|rendimentos imob/.test(n)) return "papel";
  return "tijolo";
}

export type CriterionRow = { id: string; name: string; weight: number; value: number | null; fmt: CriterionFormat; score: number | null };
// Weighted score (0–100), coverage (share of the weight with data) and the rows.
function scoreOf(criteria: Criterion[], fund: Fundamentals) {
  const rows: CriterionRow[] = criteria.map(c => {
    const v = c.value(fund);
    const absent = v == null || !isFinite(v) || v === 0;
    let score: number | null = null;
    if (!absent) {
      score = c.negativeScoresZero && v < 0 ? 0 : c.range ? bandScore(v, ...c.range) : linearScore(v, c.zero, c.hundred);
    }
    return { id: c.id, name: c.name, weight: c.weight, value: absent ? null : v, fmt: c.fmt, score: score == null ? null : Math.round(score) };
  });
  const used = rows.filter((l): l is CriterionRow & { score: number } => l.score != null);
  const totalWeight = criteria.reduce((a, c) => a + c.weight, 0);
  const usedWeight = used.reduce((a, l) => a + l.weight, 0);
  const score = used.length ? used.reduce((a, l) => a + l.score * l.weight, 0) / usedWeight : null;
  return { score: score == null ? null : Math.round(score), coverage: usedWeight / totalWeight, criteria: rows };
}

export type ScoreBand = "sem dados" | "alta" | "média" | "baixa";
// Bands only describe the score; they are not a buy or sell recommendation.
const scoreBand = (n: number | null): ScoreBand => n == null ? "sem dados" : n >= 70 ? "alta" : n >= 50 ? "média" : "baixa";

export function analyzeStock(f: Fundamentals) {
  const r = scoreOf(STOCK_CRITERIA, f);
  const alerts: string[] = [];
  if (f.pl != null && f.pl < 0) alerts.push("Prejuízo nos últimos 12 meses (P/L negativo).");
  if (f.liquidez != null && f.liquidez > 0 && f.liquidez < 1000000) alerts.push("Liquidez baixa: negociação pequena, o preço pode se afastar do valor justo na venda.");
  return { kind: "acao" as const, typeLabel: "Ação", ...r, band: scoreBand(r.score), alerts };
}

export function analyzeFii(f: Fundamentals, { name }: { name?: string | null } = {}) {
  const kind = fiiType(f.segmento, { properties: f.imoveis, name });
  const r = scoreOf(kind === "papel" ? PAPER_FII_CRITERIA : PROPERTY_FII_CRITERIA, f);
  const seg = noAccent(f.segmento);
  const alerts: string[] = [];
  const dy = f.dy ?? 0, pvp = f.pvp ?? 0, ffo = f.ffoYield ?? 0;
  if (f.vacancia != null && f.vacancia >= 0.2 && kind === "tijolo") alerts.push(`Vacância alta (${pctBR(f.vacancia)}, dado do Fundamentus): imóvel vazio custa condomínio e IPTU. Confira no relatório do fundo.`);
  if (ffo > 0 && dy > 0 && ffo < dy) alerts.push("O dividendo passa do FFO: o fundo distribui mais do que gera de caixa, o que não se sustenta no longo prazo.");
  if (dy > 0.14) alerts.push(`Dividend yield muito alto (${pctBR(dy)}): pode ser calote nos recebíveis, venda de imóveis ou um pagamento extraordinário. Desconfie do "bom demais para ser verdade".`);
  if (pvp > 0 && pvp < 0.5) alerts.push(`P/VP muito baixo (${numBR(pvp)}): quando algo que vale R$ 1,00 sai por menos de R$ 0,50, o mercado costuma estar vendo um problema (vacância, imóvel obsoleto, inadimplência).`);
  if (kind === "tijolo" && f.imoveis === 1) alerts.push("Monoativo: um único imóvel. Se o inquilino sair, a renda vai a zero e a despesa continua.");
  if (/desenvolv/.test(seg)) alerts.push("Fundo de desenvolvimento: depende de obra e venda; mais arriscado e não indicado para quem quer viver de renda.");
  if (/hotel|hospital|educ|escola/.test(seg)) alerts.push("Hotéis, hospitais e escolas costumam ter um único inquilino e receitas mais sensíveis a ciclos.");
  if (/fundo de fundos|fundos de fundos|\bfof\b/.test(seg)) alerts.push("Fundo de fundos: você paga a taxa do FOF e também a dos fundos que ele compra.");
  if (f.liquidez != null && f.liquidez > 0 && f.liquidez < 1000000) alerts.push("Liquidez baixa para um FII.");
  return { kind: "fii" as const, typeLabel: kind === "papel" ? "Papel / fundo de fundos" : "Tijolo", segment: f.segmento || null, ...r, band: scoreBand(r.score), alerts };
}

// Graham fair price: √(22.5 × EPS × BVPS), with EPS = price ÷ P/E and BVPS = price ÷ P/B (AUVP, Module 4.1). Only for companies
// with positive earnings and equity. upside = how far the fair price is above (+) or below (−) the price.
export function grahamPrice(price: number, pl: number, pvp: number): { fairPrice: number; upside: number } | null {
  if (!(price > 0 && pl > 0 && pvp > 0)) return null;
  const fair = Math.sqrt(22.5 * (price / pl) * (price / pvp));
  return { fairPrice: fair, upside: fair / price - 1 };
}
// Bazin ceiling price: last 12 months' dividends ÷ 6% (the minimum yield Bazin considers attractive).
const BAZIN_DY = 0.06;
export function bazinPrice(price: number, dy: number): { ceilingPrice: number; upside: number } | null {
  if (!(price > 0 && dy > 0)) return null;
  const cap = price * dy / BAZIN_DY;
  return { ceilingPrice: cap, upside: cap / price - 1 };
}
// FII magic number: shares needed for one month's dividends to buy a new share (12 ÷ DY).
// AUVP, Module 4.2: a R$ 144 share paying R$ 1 a month needs 144 shares.
export function magicNumber(dy: number, price: number): { shares: number; investment: number } | null {
  if (!(dy > 0 && price > 0)) return null;
  const shares = Math.ceil(12 / dy - 1e-9);
  return { shares, investment: shares * price };
}

export type SectorType = "ciclico" | "atencao" | "perene" | "neutro";
// Defensive or cyclical sector (AUVP, Module 4.1): financials, basic materials, health care and utilities are recommended;
// oil, gas, biofuels, retail and consumer cyclicals need more attention; telecom and airlines are exposed to regulation.
// Yahoo's "Energy" sector mixes power utilities (defensive) and oil (cyclical), so the industry decides.
export function classifySector(sector: string | null | undefined, industry: string | null | undefined): { type: SectorType; text: string | null } {
  const s = noAccent(sector), i = noAccent(industry);
  if (/petroleo|\bgas\b|biocombust|combustiv/.test(i)) return { type: "ciclico", text: "Setor cíclico (petróleo, gás e combustíveis): pode ser lucrativo, mas tem mais risco e exige atenção." };
  if (/aere|aviac/.test(i)) return { type: "atencao", text: "Aviação: setor regulado, com custos (aeronaves, combustível, taxas) fora do controle da empresa." };
  if (/financ|banc|segur/.test(s) || /materiais basicos/.test(s) || /saude/.test(s) || /medicament|hospital|saude/.test(i)
    || /saneamento|utilidade/.test(s) || /energia eletrica|agua/.test(i)) return { type: "perene", text: "Setor perene, entre os que o AUVP recomenda (financeiro, materiais básicos, saúde ou utilidade pública)." };
  if (/consumo ciclico/.test(s) || /varejo/.test(i)) return { type: "ciclico", text: "Consumo cíclico e varejo: setor sensível à economia, com maior taxa de falência." };
  if (/telecom/.test(s)) return { type: "atencao", text: "Telecomunicações: setor exposto a regulação e a mudanças tecnológicas." };
  return { type: "neutro", text: null };
}

// Comparison within a sector (AUVP: a company can only be judged against others in its sector). For each sector with 2 or more
// companies, who has the best value of each indicator. Zero is "no data" (Fundamentus); P/E and P/B only count when positive.
export type SectorIndicator = { id: string; name: string; field: keyof Fundamentals & string; better: "menor" | "maior"; positiveOnly?: boolean; fmt: "x" | "%" };
export const SECTOR_INDICATORS: SectorIndicator[] = [
  { id: "pl", name: "P/L", field: "pl", better: "menor", positiveOnly: true, fmt: "x" },
  { id: "pvp", name: "P/VP", field: "pvp", better: "menor", positiveOnly: true, fmt: "x" },
  { id: "dy", name: "DY", field: "dy", better: "maior", fmt: "%" },
  { id: "roe", name: "ROE", field: "roe", better: "maior", fmt: "%" },
  { id: "margem", name: "Margem líquida", field: "margemLiq", better: "maior", fmt: "%" },
  { id: "divida", name: "Dív. líq./patrimônio", field: "divLiqPatrim", better: "menor", fmt: "x" },
  { id: "cresc", name: "Cresc. receita 5a", field: "crescRec5a", better: "maior", fmt: "%" },
];
export type SectorItem = { ticker: string; sector?: string | null; fund?: Fundamentals | null };
export function compareSector(items: SectorItem[]): { sector: string; tickers: string[]; best: Record<string, string[]> }[] {
  const groups = new Map<string, (SectorItem & { fund: Fundamentals })[]>();
  for (const it of items) {
    if (!it.sector || !it.fund) continue;
    if (!groups.has(it.sector)) groups.set(it.sector, []);
    groups.get(it.sector)!.push(it as SectorItem & { fund: Fundamentals });
  }
  const out: { sector: string; tickers: string[]; best: Record<string, string[]> }[] = [];
  for (const [sector, list] of groups) {
    if (list.length < 2) continue;
    const bestOnes: Record<string, string[]> = {};
    for (const ind of SECTOR_INDICATORS) {
      const validItems = list.map(it => ({ t: it.ticker, v: it.fund[ind.field] }))
        .filter((x): x is { t: string; v: number } => typeof x.v === "number" && isFinite(x.v) && x.v !== 0 && (!ind.positiveOnly || x.v > 0));
      if (validItems.length < 2) continue;
      const target = ind.better === "menor" ? Math.min(...validItems.map(x => x.v)) : Math.max(...validItems.map(x => x.v));
      bestOnes[ind.id] = validItems.filter(x => x.v === target).map(x => x.t);
    }
    out.push({ sector, tickers: list.map(it => it.ticker), best: bestOnes });
  }
  return out;
}

// Dates are "YYYY-MM-DD" in local time; today is a parameter so the math stays pure and testable.
/** Fixed income holding (/api/carteira → rendaFixa). taxa: % of CDI, % p.a. or the IPCA+ real rate. */
export type FixedIncomeHolding = {
  id: string; nome: string; tipo: string; idx: IndexType; taxa: number; aplicado: number;
  data: string; venc?: string | null; isento?: boolean;
  instituicao?: string | null; liquidezDiaria?: boolean; // bank or broker (FGC total) and same-day redemption (emergency reserve)
};
/** Central Bank series (/api/rates): daily CDI (% per business day) and monthly IPCA (%), both [date, value]. */
export type BcbRates = { cdi: DailySeries; ipca: DailySeries };

export const addDays = (iso: string, n: number): string => { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + n); return d.toLocaleDateString("sv-SE"); };
export const addMonths = (iso: string, n: number): string => { const d = new Date(iso + "T12:00:00"); d.setMonth(d.getMonth() + n); return d.toLocaleDateString("sv-SE"); };
export const daysBetween = (a: string, b: string): number => Math.round((new Date(b + "T12:00:00").getTime() - new Date(a + "T12:00:00").getTime()) / 864e5);
// Business days (Mon–Fri) from a (inclusive) to b (exclusive). Holidays are not removed.
export function weekdays(a: string, b: string): number {
  const n = daysBetween(a, b);
  if (n <= 0) return 0;
  let count = Math.floor(n / 7) * 5;
  const start = new Date(a + "T12:00:00");
  for (let i = Math.floor(n / 7) * 7; i < n; i++) {
    const wd = (start.getDay() + i) % 7;
    if (wd !== 0 && wd !== 6) count++;
  }
  return count;
}

export type FixedIncomeValue = { gross: number; yieldValue: number; tax: number; taxRate: number; net: number; matured: boolean };
// Estimated mark-to-curve value of a bond today (or at maturity, if it has matured), with the actual BCB CDI and IPCA
export function fixedIncomeCalc(e: FixedIncomeHolding, rates: BcbRates, today: string): FixedIncomeValue {
  const end = e.venc && e.venc < today ? e.venc : today;
  const days = rates.cdi.filter(([d]) => d >= e.data && d < end); // business days with a CDI rate
  const du = days.length;
  let f: number;
  if (e.idx === "cdi") f = days.reduce((acc, [, r]) => acc * (1 + (r / 100) * (e.taxa / 100)), 1);
  else if (e.idx === "pre") f = Math.pow(1 + e.taxa / 100, du / 252);
  else { // IPCA + rate: IPCA of the full months after the investment
    const m0 = e.data.slice(0, 7), m1 = end.slice(0, 7);
    const ipca = rates.ipca.filter(([d]) => d.slice(0, 7) > m0 && d.slice(0, 7) < m1).reduce((acc, [, v]) => acc * (1 + v / 100), 1);
    f = ipca * Math.pow(1 + e.taxa / 100, du / 252);
  }
  const gross = e.aplicado * f, yieldValue = gross - e.aplicado;
  const calendarDays = (new Date(end).getTime() - new Date(e.data).getTime()) / 864e5;
  const taxRate = calendarDays <= 180 ? 0.225 : calendarDays <= 360 ? 0.20 : calendarDays <= 720 ? 0.175 : 0.15;
  const taxAmount = e.isento ? 0 : Math.max(0, yieldValue) * taxRate;
  return { gross, yieldValue, tax: taxAmount, taxRate: e.isento ? 0 : taxRate, net: gross - taxAmount, matured: end !== today };
}

// Current assumptions: annualized CDI of the last day and 12-month IPCA (% p.a.)
export function currentRates(rates: BcbRates): { cdi: number; ipca: number } {
  const lastCdi = rates.cdi[rates.cdi.length - 1]?.[1] ?? 0;
  const ipca12 = rates.ipca.slice(-12).reduce((a, [, v]) => a * (1 + v / 100), 1);
  return { cdi: (Math.pow(1 + lastCdi / 100, 252) - 1) * 100, ipca: (ipca12 - 1) * 100 };
}

export type FixedIncomeProjectionData = { gross: number; tax: number; net: number; maturesBefore: boolean; end: string };
// Value of a bond on a future date (net = what a redemption on that day would pay).
// cfg: projected CDI and IPCA (% p.a.) and whether what matures earlier is reinvested at 100% of CDI.
export function projectOne(e: FixedIncomeHolding, target: string, cfg: { cdi: number; ipca: number; reinvest: boolean }, rates: BcbRates, today: string): FixedIncomeProjectionData {
  const c = fixedIncomeCalc(e, rates, today);
  const rCdi = Math.pow(1 + cfg.cdi / 100, 1 / 252) - 1;
  let gross: number, taxAmount: number, net: number, end: string;
  if (e.venc && e.venc <= today) { // already matured
    end = e.venc; gross = c.gross; taxAmount = c.tax; net = c.net;
  } else {
    end = e.venc && e.venc < target ? e.venc : target;
    const du = weekdays(today, end);
    const f = e.idx === "cdi" ? Math.pow(1 + rCdi * e.taxa / 100, du)
      : e.idx === "pre" ? Math.pow(1 + e.taxa / 100, du / 252)
      : Math.pow((1 + cfg.ipca / 100) * (1 + e.taxa / 100), du / 252);
    gross = c.gross * f;
    taxAmount = e.isento ? 0 : Math.max(0, gross - e.aplicado) * incomeTaxRate(daysBetween(e.data, end));
    net = gross - taxAmount;
  }
  const maturesBefore = end < target;
  if (maturesBefore && cfg.reinvest) { // reinvest the net amount at 100% of CDI (taxable) until the date
    const base = net, b2 = base * Math.pow(1 + rCdi, weekdays(end, target));
    const taxAmount2 = Math.max(0, b2 - base) * incomeTaxRate(daysBetween(end, target));
    return { gross: b2, tax: taxAmount + taxAmount2, net: b2 - taxAmount2, maturesBefore, end };
  }
  return { gross, tax: taxAmount, net, maturesBefore, end };
}
