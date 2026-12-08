// An asset's position over time: quantity, invested amount (average cost), gross value at each session's close and dividends
// received up to the day. Same math as processTrades (trades.ts): today's portfolio matches the last day's row.
import { processTrades, effectiveTrades, type Trade, type Dividend } from "./trades";

// Only what has a daily B3 quote (Yahoo uses "TICKER.SA"): foreign assets and crypto stay out of this page
const B3 = ["acao", "fii", "etf", "bdr"];
const onB3 = (o: Trade) => B3.includes(o.classe);

export type ClosingPrice = { data: string; fechamento: number };

export type PositionPoint = {
  date: string;
  qty: number;
  cost: number;             // what was paid, at average cost
  averagePrice: number;
  price: number;             // session close
  balance: number;
  dividends: number;
  discounted: number;
  averagePriceWithDividends: number;
};

// B3 assets with trades: those still held first, then alphabetical
export function assetsWithTrades(allOnes: Trade[]): { asset: string; assetClass: string; qty: number; firstDate: string }[] {
  const ops = effectiveTrades(allOnes).filter(onB3);
  const first = new Map<string, string>();
  for (const o of ops) if (!first.has(o.ativo) || o.data < first.get(o.ativo)!) first.set(o.ativo, o.data);
  const { positions } = processTrades(ops);
  return [...first.keys()]
    .map(asset => ({ asset, assetClass: positions[asset]?.assetClass ?? ops.find(o => o.ativo === asset)!.classe, qty: positions[asset]?.qty ?? 0, firstDate: first.get(asset)! }))
    .sort((a, b) => (b.qty > 0 ? 1 : 0) - (a.qty > 0 ? 1 : 0) || a.asset.localeCompare(b.asset));
}

// One row per session from the asset's first trade. Closing prices come from Yahoo (daily series).
export function positionSeries(allOnes: Trade[], dividends: Dividend[], closingPrices: ClosingPrice[], asset: string): PositionPoint[] {
  const ops = effectiveTrades(allOnes).filter(o => onB3(o) && o.ativo === asset);
  if (!ops.length) return [];
  const first = ops.reduce((m, o) => (o.data < m ? o.data : m), ops[0].data);
  const receivedItems = dividends.filter(p => p.ativo === asset).sort((a, b) => a.data.localeCompare(b.data));
  const out: PositionPoint[] = [];
  let i = 0, accumulated = 0;
  for (const f of [...closingPrices].sort((a, b) => a.data.localeCompare(b.data))) {
    if (f.data < first) continue;
    while (i < receivedItems.length && receivedItems[i].data <= f.data) accumulated += receivedItems[i++].valor;
    const position = processTrades(ops, f.data).positions[asset];
    const qty = position?.qty ?? 0, cost = position?.cost ?? 0;
    out.push({
      date: f.data, qty, cost, averagePrice: qty ? cost / qty : 0, price: f.fechamento, balance: qty * f.fechamento,
      dividends: accumulated, discounted: cost - accumulated, averagePriceWithDividends: qty ? (cost - accumulated) / qty : 0,
    });
  }
  return out;
}
