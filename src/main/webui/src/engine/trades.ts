// Trades (buys, sales and corporate events), average price, realized gains, income tax, the yearly return, dividends and
// the time-weighted return. Pure math: pages only fetch the data and render it. All amounts in reais.
// 
// Rules (individual taxpayer, checked Nov 2026; not a substitute for an accountant):
// - Average price: cost of purchases + fees, divided by the quantity. A sale does not change it; once zeroed, it restarts.
// - Day trade (buy and sell of the same asset on the same day, for stocks, FIIs, ETFs and BDRs): the matched part uses that
//   day's prices and is computed separately (20%, 1% withholding on the profit).
// - Regular trades: stocks, ETFs and BDRs pay 15%, losses offset each other. Stocks are exempt when the month's stock sales
//   (regular trades) total up to R$ 20k; ETFs and BDRs are not. 0.005% withholding on sales.
// - FII: 20% of the profit, no exemption; losses only offset FII gains. Monthly FII distributions are exempt.
// - Crypto (Brazilian exchange): exempt when the month's sales total up to R$ 35k; above that, 15% of the month's gain
//   (no loss offset; higher rates above R$ 5 million are not handled).
// - Foreign assets (Law 14.754/2023): 15% of the yearly gain in reais, in the annual return; losses carry forward.
// - DARF: code 6015 (equities) and 4600 (crypto), due on the last business day of the next month; under R$ 10 it accumulates.

// Every portfolio change is a trade, and a recorded trade is never edited or deleted: a mistake is undone with a reversal that
// points to the original (both stay in the history). The server refuses to change or remove trades and builds the portfolio
// lists from them (WalletLedger.java, with the same rules as portfolioQuantities, portfolioBonds and portfolioCurrencies below).
// - qtd: units of the asset (shares, units, currency); for fixed income, the principal entering or leaving the bond.
// - valor: reais that left the account (buy, investment, fees included) or came in (sale, redemption, net of fees and tax).
// - valorPresente: the position's value on the trade date, right before it (for auditing).
// - registrado: when the server received the trade (it fills this in). estorna: id of the reversed trade.

import type { IndexType, FixedIncomeHolding } from "./core";

export type AssetClass = "acao" | "fii" | "etf" | "bdr" | "exterior" | "cripto";
export type TradeClass = AssetClass | "rf" | "moeda";
export type TradeType = "compra" | "venda" | "desdobramento" | "grupamento" | "bonificacao" | "aplicacao" | "resgate" | "estorno";
export type BondTerms = {
  nome: string; tipo: string; idx: IndexType; taxa: number; venc?: string | null; isento?: boolean;
  instituicao?: string | null; liquidezDiaria?: boolean;
};
export type Trade = {
  id: string; data: string; tipo: TradeType; classe: TradeClass; ativo: string;
  qtd?: number; preco?: number; taxas?: number; cambio?: number; fator?: number; inicial?: boolean; obs?: string;
  valor?: number; valorPresente?: number; registrado?: string; estorna?: string; titulo?: BondTerms;
};
export type DividendType = "dividendo" | "jcp" | "rendimento" | "outro";
export type Dividend = { id: string; data: string; ativo: string; tipo: DividendType; valor: number; irRetido?: number };

export const CLASS_NAME: Record<AssetClass, string> = { acao: "Ação", fii: "FII", etf: "ETF", bdr: "BDR", exterior: "Exterior", cripto: "Cripto" };
export const TRADE_CLASS_NAME: Record<TradeClass, string> = { ...CLASS_NAME, rf: "Renda fixa", moeda: "Moeda" };
export const TYPE_NAME: Record<TradeType, string> = {
  compra: "Compra", venda: "Venda", desdobramento: "Desdobramento", grupamento: "Grupamento", bonificacao: "Bonificação",
  aplicacao: "Aplicação", resgate: "Resgate", estorno: "Estorno",
};
export const EQUITY_TYPES: TradeType[] = ["compra", "venda", "desdobramento", "grupamento", "bonificacao"];
export type EquityTrade = Trade & { classe: AssetClass };
export const isEquity = (o: Trade): o is EquityTrade => o.classe !== "rf" && o.classe !== "moeda";

const ODD_LOT = /^([A-Z]{4}\d{1,2})F$/;
const ODD_LOT_CLASSES: TradeClass[] = ["acao", "fii", "etf", "bdr"];
export const lotTicker = (asset: string): string => asset.match(ODD_LOT)?.[1] ?? asset;
const inLot = (o: Trade): Trade => ODD_LOT_CLASSES.includes(o.classe) && ODD_LOT.test(o.ativo) ? { ...o, ativo: lotTicker(o.ativo) } : o;

// Trades that count: without reversals and without the trades they reversed
export function effectiveTrades(ops: Trade[]): Trade[] {
  const reversedList = new Set(ops.filter(o => o.tipo === "estorno").map(o => o.estorna));
  return ops.filter(o => o.tipo !== "estorno" && !reversedList.has(o.id)).map(inLot);
}
export const reversedList = (ops: Trade[]): Set<string> => new Set(ops.filter(o => o.tipo === "estorno" && o.estorna).map(o => o.estorna!));

// Reversal of a trade (the original stays in the history, marked as reversed)
export function reversal(o: Trade, { id, data, motivo: reason }: { id: string; data: string; motivo?: string }): Trade {
  return { id, data, tipo: "estorno", classe: o.classe, ativo: o.ativo, estorna: o.id, ...(reason?.trim() ? { obs: reason.trim().slice(0, 200) } : {}) };
}
const HAS_DAY_TRADE: AssetClass[] = ["acao", "fii", "etf", "bdr"];

export type Position = { asset: string; assetClass: AssetClass; qty: number; cost: number; averagePrice: number; realized: number };
export type Realized = {
  date: string; asset: string; assetClass: AssetClass; qty: number;
  sale: number;   // gross sale value (qty × price × fx): what counts for the exemption limits
  net: number; // sale − fees
  cost: number; profit: number; dayTrade: boolean;
};

const EPS = 1e-9;
const inBrl = (o: Trade) => (o.preco ?? 0) * (o.cambio ?? 1);

// Walks the trades by date and returns the positions, the realized sales and warnings (selling more than held).
// until: only trades up to that date (inclusive), for the position on Dec 31.
// Stocks, FIIs, ETFs, BDRs, foreign assets and crypto only; reversals and reversed trades are left out.
export function processTrades(all: Trade[], until?: string): { positions: Record<string, Position>; realized: Realized[]; alerts: string[] } {
  const ops = effectiveTrades(all).filter(isEquity) as EquityTrade[];
  const positions: Record<string, Position> = {};
  const realizedItems: Realized[] = [];
  const alerts: string[] = [];
  const byDay = new Map<string, EquityTrade[]>();
  for (const o of ops) {
    if (until && o.data > until) continue;
    const k = o.data + "|" + o.ativo;
    byDay.set(k, [...(byDay.get(k) ?? []), o]);
  }
  for (const k of [...byDay.keys()].sort()) {
    const day = byDay.get(k)!;
    const { data, ativo: asset } = day[0];
    const assetClass = day[day.length - 1].classe;
    const p = positions[asset] ??= { asset, assetClass, qty: 0, cost: 0, averagePrice: 0, realized: 0 };
    p.assetClass = assetClass;
    // corporate events apply before the day's trades
    for (const o of day) {
      if (o.tipo === "desdobramento" && o.fator) p.qty *= o.fator;
      if (o.tipo === "grupamento" && o.fator) p.qty /= o.fator;
      if (o.tipo === "bonificacao") { p.qty += o.qtd ?? 0; p.cost += (o.qtd ?? 0) * inBrl(o); }
    }
    const purchases = day.filter(o => o.tipo === "compra"), sales = day.filter(o => o.tipo === "venda");
    let bq = total(purchases, o => o.qtd ?? 0), bCost = total(purchases, o => (o.qtd ?? 0) * inBrl(o) + (o.taxas ?? 0));
    let sq = total(sales, o => o.qtd ?? 0), grossBalance = total(sales, o => (o.qtd ?? 0) * inBrl(o)), ratesSlice = total(sales, o => o.taxas ?? 0);
    // day trade: the part matched within the day
    const dt = HAS_DAY_TRADE.includes(assetClass) ? Math.min(bq, sq) : 0;
    if (dt > EPS) {
      const cost = bCost * dt / bq, sale = grossBalance * dt / sq, netValue = (grossBalance - ratesSlice) * dt / sq;
      realizedItems.push({ date: data, asset, assetClass, qty: dt, sale, net: netValue, cost, profit: netValue - cost, dayTrade: true });
      p.realized += netValue - cost;
      bCost -= cost; bq -= dt; grossBalance -= sale; ratesSlice -= (ratesSlice * dt / sq); sq -= dt;
    }
    if (bq > EPS) { p.qty += bq; p.cost += bCost; }
    if (sq > EPS) {
      let q = sq;
      if (q > p.qty + EPS) {
        alerts.push(`${asset} em ${data.split("-").reverse().join("/")}: venda de ${formatQty(q)} com só ${formatQty(p.qty)} em carteira`);
        const factor = p.qty / q; grossBalance *= factor; ratesSlice *= factor; q = p.qty;
      }
      if (q > EPS) {
        const pm = p.qty ? p.cost / p.qty : 0, cost = pm * q, netValue = grossBalance - ratesSlice;
        realizedItems.push({ date: data, asset, assetClass, qty: q, sale: grossBalance, net: netValue, cost, profit: netValue - cost, dayTrade: false });
        p.realized += netValue - cost;
        p.qty -= q; p.cost -= cost;
      }
    }
    if (p.qty < EPS) { p.qty = 0; p.cost = 0; }
    p.averagePrice = p.qty ? p.cost / p.qty : 0;
  }
  return { positions, realized: realizedItems, alerts };
}

const total = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((a, x) => a + f(x), 0);
const formatQty = (q: number) => (+q.toFixed(8)).toLocaleString("pt-BR", { maximumFractionDigits: 8 });

export type TaxMonth = {
  month: string; // YYYY-MM
  stockSales: number; stockProfit: number; exemptStocks: boolean;
  etfBdrProfit: number; dayTradeProfit: number; fiiProfit: number;
  cryptoSales: number; cryptoProfit: number; exemptCrypto: boolean;
  commonBase: number; dayTradeBase: number; fiiBase: number; cryptoBase: number;
  equityTax: number; withholdingTax: number; equityDarf: number; equityAccum: number; // darfRV: due this month (≥ R$ 10)
  cryptoTax: number; cryptoDarf: number; cryptoAccum: number;
  commonLoss: number; dayTradeLoss: number; fiiLoss: number; // losses to carry after the month
  dueDate: string;
};
export const STOCKS_LIMIT = 20_000, CRYPTO_LIMIT = 35_000, MIN_DARF = 10;

export function computeIncomeTax(realizedItems: Realized[]): TaxMonth[] {
  const months = [...new Set(realizedItems.filter(r => r.assetClass !== "exterior").map(r => r.date.slice(0, 7)))].sort();
  let pCommon = 0, pDT = 0, pFii = 0, irrfCredit = 0, equityAccum = 0, cryptoAccum = 0;
  const out: TaxMonth[] = [];
  for (const month of months) {
    const rs = realizedItems.filter(r => r.assetClass !== "exterior" && r.date.startsWith(month));
    const commons = rs.filter(r => !r.dayTrade);
    const stocks = commons.filter(r => r.assetClass === "acao"), etfBdr = commons.filter(r => r.assetClass === "etf" || r.assetClass === "bdr");
    const stockSales = total(stocks, r => r.sale), stockProfit = total(stocks, r => r.profit);
    const exemptStocks = stockSales <= STOCKS_LIMIT;
    const etfBdrProfit = total(etfBdr, r => r.profit);
    const dayTradeProfit = total(rs.filter(r => r.dayTrade && r.assetClass !== "fii"), r => r.profit);
    const fiiProfit = total(rs.filter(r => r.assetClass === "fii"), r => r.profit);
    const crypto = rs.filter(r => r.assetClass === "cripto");
    const cryptoSales = total(crypto, r => r.sale), cryptoProfit = total(crypto, r => r.profit);
    const exemptCrypto = cryptoSales <= CRYPTO_LIMIT;

    // regular trades: exempt stock gains stay out; stock losses count even in an exempt month
    const common = (exemptStocks ? Math.min(0, stockProfit) : stockProfit) + etfBdrProfit;
    const worthIt = (r: number, p: number): [number, number] => r > 0 ? [r - Math.min(r, p), p - Math.min(r, p)] : [0, p - r];
    let commonBase, dayTradeBase, fiiBase;
    [commonBase, pCommon] = worthIt(common, pCommon);
    [dayTradeBase, pDT] = worthIt(dayTradeProfit, pDT);
    [fiiBase, pFii] = worthIt(fiiProfit, pFii);
    const equityTax = commonBase * 0.15 + dayTradeBase * 0.20 + fiiBase * 0.20;
    // Withholding by the broker: 0.005% of regular sales and 1% of day trade profit; it reduces the tax (any excess stays as credit)
    const totalDayTradeProfit = total(rs.filter(r => r.dayTrade), r => r.profit);
    const withholdingTax = 0.00005 * total(commons.filter(r => r.assetClass !== "cripto"), r => r.sale) + 0.01 * Math.max(0, totalDayTradeProfit);
    irrfCredit += withholdingTax;
    const offset = Math.min(irrfCredit, equityTax);
    irrfCredit -= offset;
    const equityDue = equityTax - offset + equityAccum;
    const equityDarf = equityDue >= MIN_DARF ? equityDue : 0;
    equityAccum = equityDue >= MIN_DARF ? 0 : equityDue;

    const cryptoBase = exemptCrypto ? 0 : Math.max(0, cryptoProfit);
    const cryptoTax = cryptoBase * 0.15;
    const cryptoDue = cryptoTax + cryptoAccum;
    const cryptoDarf = cryptoDue >= MIN_DARF ? cryptoDue : 0;
    cryptoAccum = cryptoDue >= MIN_DARF ? 0 : cryptoDue;

    out.push({
      month, stockSales, stockProfit, exemptStocks, etfBdrProfit, dayTradeProfit, fiiProfit, cryptoSales, cryptoProfit, exemptCrypto,
      commonBase, dayTradeBase, fiiBase, cryptoBase, equityTax, withholdingTax, equityDarf, equityAccum,
      cryptoTax, cryptoDarf, cryptoAccum,
      commonLoss: pCommon, dayTradeLoss: pDT, fiiLoss: pFii, dueDate: lastBusinessDay(nextMonth(month)),
    });
  }
  return out;
}

// Foreign: the year's gain in reais, offsetting losses from earlier years
export type ForeignYear = { year: number; profit: number; base: number; tax: number; loss: number };
export function computeForeignTax(realizedItems: Realized[]): ForeignYear[] {
  const years = [...new Set(realizedItems.filter(r => r.assetClass === "exterior").map(r => +r.date.slice(0, 4)))].sort();
  let loss = 0;
  return years.map(year => {
    const profit = total(realizedItems.filter(r => r.assetClass === "exterior" && r.date.startsWith(String(year))), r => r.profit);
    const base = profit > 0 ? profit - Math.min(profit, loss) : 0;
    loss = profit > 0 ? loss - Math.min(profit, loss) : loss - profit;
    return { year, profit, base, tax: base * 0.15, loss };
  });
}

export type TaxAsset = { asset: string; assetClass: AssetClass; group: string; code: string; qtyBefore: number; costBefore: number; qty: number; cost: number; description: string };
const STABLES = ["USDT", "USDC"];
export function assetCode(assetClass: AssetClass, asset: string): { group: string; code: string } {
  switch (assetClass) {
    case "acao": case "exterior": return { group: "03 – Participações societárias", code: "01 – Ações" };
    case "fii": return { group: "07 – Fundos", code: "03 – Fundos de investimento imobiliário (FII)" };
    case "etf": return { group: "07 – Fundos", code: "confira no programa (fundo de índice/ETF)" };
    case "bdr": return { group: "04 – Aplicações e investimentos", code: "04 – Ativos negociados em bolsa no Brasil (BDR)" };
    case "cripto": return asset === "BTC" ? { group: "08 – Criptoativos", code: "01 – Bitcoin" }
      : STABLES.includes(asset) ? { group: "08 – Criptoativos", code: "03 – Stablecoins" } : { group: "08 – Criptoativos", code: "02 – Outras criptomoedas (altcoins)" };
  }
}

// Assets and rights: position on Dec 31 of the previous year and of the year, at acquisition cost
export function taxAssets(ops: Trade[], year: number): TaxAsset[] {
  const before = processTrades(ops, `${year - 1}-12-31`).positions, now = processTrades(ops, `${year}-12-31`).positions;
  const assets = [...new Set([...Object.keys(before), ...Object.keys(now)])].sort();
  return assets.map(asset => {
    const a = before[asset], z = now[asset];
    const assetClass = (z ?? a).assetClass;
    const { group, code } = assetCode(assetClass, asset);
    const qty = z?.qty ?? 0, cost = z?.cost ?? 0;
    const unit = assetClass === "fii" ? "cotas" : assetClass === "cripto" ? "unidades" : "ações";
    const taxDescription = qty
      ? `${formatQty(qty)} ${unit} de ${asset}${assetClass === "exterior" ? " (exterior)" : ""}, custo médio de R$ ${(cost / qty).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}. Corretora/CNPJ: ____`
      : `${asset}: vendido durante o ano`;
    return { asset, assetClass, group, code, qtyBefore: a?.qty ?? 0, costBefore: a?.cost ?? 0, qty, cost, description: taxDescription };
  }).filter(b => b.qty || b.qtyBefore);
}

// The year's income for the tax return: exempt and taxed at source
export type YearIncome = {
  dividends: { asset: string; amount: number }[];
  fiiIncome: { asset: string; amount: number }[];
  jcp: { asset: string; amount: number; withheldTax: number }[];
  others: { asset: string; amount: number }[];
  exemptStockProfit: number;  // stock sales up to R$ 20k in the month
  exemptCryptoProfit: number; // crypto sales up to R$ 35k in the month
};
export function yearIncomeOf(dividends: Dividend[], realizedItems: Realized[], year: number): YearIncome {
  const ofYear = dividends.filter(p => p.data.startsWith(String(year)));
  const byAsset = (kind: DividendType) => {
    const m = new Map<string, { amount: number; withheldTax: number }>();
    for (const p of ofYear.filter(x => x.tipo === kind)) {
      const v = m.get(p.ativo) ?? { amount: 0, withheldTax: 0 };
      m.set(p.ativo, { amount: v.amount + p.valor, withheldTax: v.withheldTax + (p.irRetido ?? 0) });
    }
    return [...m.entries()].sort((a, b) => b[1].amount - a[1].amount).map(([asset, v]) => ({ asset, ...v }));
  };
  const months = computeIncomeTax(realizedItems).filter(m => m.month.startsWith(String(year)));
  return {
    dividends: byAsset("dividendo").map(({ asset, amount }) => ({ asset, amount })),
    fiiIncome: byAsset("rendimento").map(({ asset, amount }) => ({ asset, amount })),
    jcp: byAsset("jcp"),
    others: byAsset("outro").map(({ asset, amount }) => ({ asset, amount })),
    exemptStockProfit: total(months.filter(m => m.exemptStocks && m.stockProfit > 0), m => m.stockProfit),
    exemptCryptoProfit: total(months.filter(m => m.exemptCrypto && m.cryptoProfit > 0), m => m.cryptoProfit),
  };
}

// Each payment in the history (ex-date and amount per share) × the quantity held the day before the ex-date.
// FIIs become "rendimento"; the rest "dividendo" (Yahoo does not tell JCP apart: change the type if needed).
export function suggestDividends(ops: Trade[], history: Record<string, { date: string; amount: number }[]>, ja: Dividend[]): Dividend[] {
  const out: Dividend[] = [];
  for (const [asset, payments] of Object.entries(history)) {
    for (const pg of payments) {
      const eve = addDaysTo(pg.date, -1);
      const p = processTrades(ops.filter(o => lotTicker(o.ativo) === asset), eve).positions[asset];
      if (!p?.qty) continue;
      if (ja.some(x => x.ativo === asset && Math.abs(daysBetweenDates(x.data, pg.date)) <= 40 && Math.abs(x.valor - p.qty * pg.amount) < 0.02 * p.qty * pg.amount + 0.01)) continue;
      out.push({ id: `sug-${asset}-${pg.date}`, data: pg.date, ativo: asset, tipo: p.assetClass === "fii" ? "rendimento" : "dividendo", valor: +(p.qty * pg.amount).toFixed(2) });
    }
  }
  return out.sort((a, b) => b.data.localeCompare(a.data));
}

// Time-weighted return. Between two snapshots the return is (today's value − money that came in) ÷ previous value. Buys and
// fixed income investments count as money coming in; sales and dividends as money going out (the app does not track cash).
// Fixed income investments count on their own date even when entered as opening balance (that is the real date).
// bondsWithoutTrades: old bonds not yet turned into trades (they count as invested on their date).
export type CashFlow = { date: string; amount: number };
export function cashFlowsFromTrades(all: Trade[], dividends: Dividend[], bondsWithoutTrade: { data: string; aplicado: number }[] = []): CashFlow[] {
  const ops = effectiveTrades(all);
  return [
    ...ops.filter(o => (o.tipo === "compra" && !o.inicial) || o.tipo === "venda" || o.tipo === "resgate" || o.tipo === "aplicacao").map(o => ({
      date: o.data, amount: (o.tipo === "compra" || o.tipo === "aplicacao" ? 1 : -1) * tradeAmount(o),
    })),
    ...dividends.map(p => ({ date: p.data, amount: -p.valor })),
    ...bondsWithoutTrade.map(a => ({ date: a.data, amount: a.aplicado })),
  ];
}

// Reais that left (buy, investment) or came into (sale, redemption) the account. Old trades with no stored amount use
// quantity × price × fx, with fees.
export function tradeAmount(o: Trade): number {
  if (o.valor != null) return o.valor;
  if (o.classe === "rf") return o.qtd ?? 0;
  const gross = (o.qtd ?? 0) * inBrl(o);
  return o.tipo === "compra" ? gross + (o.taxas ?? 0) : o.tipo === "venda" ? gross - (o.taxas ?? 0) : gross;
}
export function profitability(points: { date: string; value: number }[], cashFlows: CashFlow[]): { series: { date: string; accumulated: number }[]; total: number | null } {
  const ps = [...points].sort((a, b) => a.date.localeCompare(b.date));
  if (ps.length < 2) return { series: [], total: null };
  let f = 1;
  const series = [{ date: ps[0].date, accumulated: 0 }];
  for (let i = 1; i < ps.length; i++) {
    const prev = ps[i - 1], at = ps[i];
    const cameIn = total(cashFlows.filter(x => x.date > prev.date && x.date <= at.date), x => x.amount);
    if (prev.value > 0) f *= (at.value - cameIn) / prev.value;
    series.push({ date: at.date, accumulated: (f - 1) * 100 });
  }
  return { series, total: (f - 1) * 100 };
}

const nextMonth = (month: string) => { const [y, m] = month.split("-").map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`; };
const addDaysTo = (iso: string, n: number) => { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + n); return d.toLocaleDateString("sv-SE"); };
const daysBetweenDates = (a: string, b: string) => Math.round((new Date(b + "T12:00:00").getTime() - new Date(a + "T12:00:00").getTime()) / 864e5);

// B3 holidays (same as the backend's util/B3Calendar): fixed dates, Dec 24, Dec 31 and the Easter-based ones
function easter(year: number): Date {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = (h + l - 7 * m + 114) % 31 + 1;
  return new Date(year, month - 1, day, 12);
}
export function isTradingDay(iso: string): boolean {
  const d = new Date(iso + "T12:00:00"), dow = d.getDay();
  if (dow === 0 || dow === 6) return false;
  const md = iso.slice(5);
  if (["01-01", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "12-24", "12-25", "12-31"].includes(md)) return false;
  if (md === "11-20" && d.getFullYear() >= 2024) return false;
  const p = easter(d.getFullYear()).getTime(), day = 864e5;
  return ![-48, -47, -2, 60].some(n => Math.round((d.getTime() - p) / day) === n);
}
export function lastBusinessDay(month: string): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m, 0, 12); // last day of the month
  let iso = d.toLocaleDateString("sv-SE");
  while (!isTradingDay(iso)) iso = addDaysTo(iso, -1);
  return iso;
}

// The whole portfolio comes from the trades. For assets with at least one trade (even a reversed one) the portfolio list is
// the one computed here; assets with no trade at all (from before trades were recorded) stay as they are.
export function governed(ops: Trade[]): { equities: Set<string>; fixedIncome: Set<string>; currencies: Set<string> } {
  const g = { equities: new Set<string>(), fixedIncome: new Set<string>(), currencies: new Set<string>() };
  for (const o of ops) {
    if (o.classe === "rf") g.fixedIncome.add(o.ativo);
    else if (o.classe === "moeda") g.currencies.add(o.ativo);
    else g.equities.add(o.ativo).add(inLot(o).ativo);
  }
  return g;
}

const byDate = (ops: Trade[], assetClass: TradeClass) => effectiveTrades(ops).filter(o => o.classe === assetClass)
  .map((o, i) => ({ o, i })).sort((a, b) => a.o.data.localeCompare(b.o.data) || a.i - b.i).map(x => x.o);
const round = (v: number, decimals: number) => Math.round(v * 10 ** decimals) / 10 ** decimals;

// Fixed income: the investment opens the bond with the principal (qtd) and its terms; a redemption removes principal (a full
// redemption removes it all and the bond leaves the portfolio). until: only trades up to that date (inclusive).
export function portfolioBonds(ops: Trade[], until?: string): FixedIncomeHolding[] {
  const out = new Map<string, FixedIncomeHolding>();
  for (const o of byDate(ops, "rf")) {
    if (until && o.data > until) continue;
    const t = out.get(o.ativo);
    if (o.tipo === "aplicacao" && o.titulo && !t) {
      out.set(o.ativo, { id: o.ativo, ...o.titulo, venc: o.titulo.venc ?? null, isento: !!o.titulo.isento, instituicao: o.titulo.instituicao ?? null,
        liquidezDiaria: !!o.titulo.liquidezDiaria, aplicado: round(o.qtd ?? 0, 2), data: o.data });
    } else if (o.tipo === "resgate" && t) {
      const remainder = round(t.aplicado - (o.qtd ?? 0), 2);
      if (remainder <= 0.005) out.delete(o.ativo); else out.set(o.ativo, { ...t, aplicado: remainder });
    }
  }
  return [...out.values()];
}

// Foreign currencies: a buy adds, a sale removes (down to zero)
export function portfolioCurrencies(ops: Trade[], until?: string): Record<string, number> {
  const q: Record<string, number> = {};
  for (const o of byDate(ops, "moeda")) {
    if (until && o.data > until) continue;
    const before = q[o.ativo] ?? 0;
    q[o.ativo] = o.tipo === "compra" ? before + (o.qtd ?? 0) : before - Math.min(o.qtd ?? 0, before);
  }
  return Object.fromEntries(Object.entries(q).filter(([, v]) => v > EPS).map(([c, v]) => [c, round(v, 8)]));
}

// Present value before a buy or sale (stock, FII, crypto or currency): the quantity held right before it, on the same day, at
// the trade's own price, in reais. Fixed income uses the bond's curve value (computed on the page, with the rates).
export function presentValueBefore(ops: Trade[], o: Trade): number {
  const price = o.classe === "moeda" ? (o.qtd ? tradeAmount(o) / o.qtd : 0) : inBrl(o);
  let qty: number;
  if (o.classe === "moeda") qty = portfolioCurrencies(ops, o.data)[o.ativo] ?? 0;
  else {
    const asset = inLot(o).ativo;
    const p = processTrades(ops.filter(x => inLot(x).ativo === asset), o.data).positions[asset];
    qty = p?.qty ?? 0;
  }
  return round(qty * price, 2);
}
// Quantities the portfolio should hold for assets with trades (stocks/FIIs/ETFs/BDRs/foreign in acoesFiis; crypto in cripto)
export function portfolioQuantities(ops: Trade[]): { acoesFiis: Record<string, number>; cripto: Record<string, number> } {
  const { positions } = processTrades(ops);
  const stocksAndFiis: Record<string, number> = {}, crypto: Record<string, number> = {};
  for (const p of Object.values(positions)) (p.assetClass === "cripto" ? crypto : stocksAndFiis)[p.asset] = +p.qty.toFixed(8);
  return { acoesFiis: stocksAndFiis, cripto: crypto };
}
