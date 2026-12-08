// Rebalancing by selling: sells what is above target beyond the tolerance, computes the tax and spreads the money over the
// classes below target. The tax comes from the same calculations as the Trades page (computeIncomeTax and computeForeignTax):
// the sales become simulated trades and the tax is the difference with and without them (so the monthly exemption, sales
// already made and carried losses all count).
import { TARGET_CLASSES, computeAllocation, type TargetClass } from "./health";
import { computeForeignTax, computeIncomeTax, STOCKS_LIMIT, processTrades, type AssetClass, type Trade } from "./trades";

export const DEFAULT_BAND = 5; // percentage points above target that do not justify selling yet

export type Sellable = {
  id: string; name: string; assetClass: TargetClass; value: number; score: number | null;
  units: number | null;  // null for fixed income (redeemed by value)
  fractional: boolean;
  taxClass: AssetClass | null;  // null for fixed income: tax is withheld on redemption and the value is already net
  cost: number | null;     // acquisition cost; null = no trades, so the tax cannot be computed
  withheldTax: number;         // fixed income: tax withheld when redeeming everything
  reserve: boolean;         // counts as emergency reserve
  block: string | null;  // why it cannot be sold now
  warning: string | null;
};
export type PlannedSale = {
  id: string; name: string; assetClass: TargetClass; value: number; qty: number | null; total: boolean;
  profit: number | null; withheldTax: number; taxClass: AssetClass | null; warning: string | null;
};
export type Plan = {
  sales: PlannedSale[]; purchases: { assetClass: TargetClass; value: number }[];
  sold: number; withheldTax: number; taxToPay: number; taxFree: string[]; /* sales without trades: unknown tax */
  cash: number; after: ReturnType<typeof computeAllocation>; before: ReturnType<typeof computeAllocation>;
  unsold: { assetClass: TargetClass; value: number; reason: string }[];
  contributionWithoutSelling: number; exemptionNotice: string | null;
};

// The month's tax (stocks, ETF, BDR, FII and crypto) plus the year's foreign tax
function tax(ops: Trade[], today: string): number {
  const { realized: realizedItems } = processTrades(ops);
  const month = computeIncomeTax(realizedItems).find(m => m.month === today.slice(0, 7));
  const ext = computeForeignTax(realizedItems).find(a => a.year === +today.slice(0, 4));
  return (month ? month.equityTax + month.cryptoTax : 0) + (ext?.tax ?? 0);
}

export function salesTax(ops: Trade[], sales: { asset: string; assetClass: AssetClass; qty: number; value: number }[], today: string): number {
  const simulated: Trade[] = sales.filter(v => v.qty > 0).map((v, i) => ({
    id: `simulada-${i}`, data: today, tipo: "venda", classe: v.assetClass, ativo: v.asset, qtd: v.qty, preco: v.value / v.qty,
  }));
  return tax([...ops, ...simulated], today) - tax(ops, today);
}

// Within a class, sell first: known tax, then the lowest score (no score = 60), then the smallest gain (less tax)
function order(a: Sellable, b: Sellable): number {
  const gain = (v: Sellable) => v.taxClass == null ? v.withheldTax / v.value : v.cost == null ? 0 : (v.value - v.cost) / v.value;
  const noCost = (v: Sellable) => v.taxClass != null && v.cost == null ? 1 : 0;
  return noCost(a) - noCost(b) || (a.score ?? 60) - (b.score ?? 60) || gain(a) - gain(b);
}

export function planRebalance({ assets, values, targets, contribution = 0, band = DEFAULT_BAND, reserveTarget = 0, trades, today }: {
  assets: Sellable[]; values: Record<TargetClass, number>; targets: Record<TargetClass, number>;
  contribution?: number; band?: number; reserveTarget?: number; trades: Trade[]; today: string;
}): Plan {
  const newItem = Math.max(0, contribution);
  const before = computeAllocation(values, targets);
  const total = before.total + newItem;
  const target = Object.fromEntries(before.rows.map(l => [l.assetClass, total * l.target / 100])) as Record<TargetClass, number>;
  let reserveSlack = Math.max(0, assets.filter(a => a.reserve).reduce((s, a) => s + a.value, 0) - reserveTarget);

  const sales: PlannedSale[] = [];
  const unsold: Plan["unsold"] = [];
  for (const assetClass of TARGET_CLASSES) {
    const excessAmount = (values[assetClass] || 0) - target[assetClass];
    if (!total || excessAmount / total * 100 <= band + 1e-9) continue;
    let rest = excessAmount;
    const reasons = new Set<string>();
    for (const a of assets.filter(x => x.assetClass === assetClass && x.value > 0).sort(order)) {
      if (rest < 0.01) break;
      if (a.block) { reasons.add(a.block); continue; }
      let wants = Math.min(rest, a.value);
      if (a.reserve && wants > reserveSlack) { wants = reserveSlack; reasons.add("o restante é a sua reserva de emergência"); }
      if (wants < 0.01) continue;
      let amount = wants, qty: number | null = null;
      if (a.units != null) {
        const price = a.value / a.units;
        qty = wants >= a.value - 0.005 ? a.units : a.fractional ? +(wants / price).toFixed(8) : Math.floor(wants / price + 1e-9);
        if (!(qty > 0)) { reasons.add("sobra menos que o preço de uma unidade"); continue; }
        amount = qty * price;
      }
      const fraction = amount / a.value;
      if (a.reserve) reserveSlack -= amount;
      rest -= amount;
      sales.push({
        id: a.id, name: a.name, assetClass, value: amount, qty, total: fraction > 1 - 1e-6, taxClass: a.taxClass,
        profit: a.taxClass != null && a.cost != null ? amount - a.cost * fraction : null, withheldTax: a.withheldTax * fraction, warning: a.warning,
      });
    }
    // rounding leftovers (under 0.5 p.p.) are fine
    if (rest / total * 100 > 0.5) unsold.push({ assetClass, value: rest, reason: [...reasons].join("; ") || "não há ativo para vender" });
  }

  const withTax = sales.filter(v => v.taxClass != null && v.profit != null);
  const taxToPay = Math.max(0, salesTax(trades, withTax.map(v => ({ asset: v.id, assetClass: v.taxClass!, qty: v.qty!, value: v.value })), today));
  const sold = sales.reduce((s, v) => s + v.value, 0);
  const cash = Math.max(0, sold - taxToPay + newItem);

  // the money goes to classes below target, in proportion to the gap; anything beyond that follows the targets
  const leftover = Object.fromEntries(TARGET_CLASSES.map(c => [c, (values[c] || 0) - sales.filter(v => v.assetClass === c).reduce((s, v) => s + v.value, 0)])) as Record<TargetClass, number>;
  const missingAmount = Object.fromEntries(TARGET_CLASSES.map(c => [c, Math.max(0, target[c] - leftover[c])])) as Record<TargetClass, number>;
  const missingSum = TARGET_CLASSES.reduce((s, c) => s + missingAmount[c], 0);
  const purchases = before.rows.map(l => ({
    assetClass: l.assetClass,
    value: missingSum >= cash ? (missingSum ? cash * missingAmount[l.assetClass] / missingSum : 0) : missingAmount[l.assetClass] + (cash - missingSum) * l.target / 100,
  }));
  const after = computeAllocation(Object.fromEntries(purchases.map(c => [c.assetClass, leftover[c.assetClass] + c.value])) as Record<TargetClass, number>, targets);

  const month = today.slice(0, 7);
  const alreadySold = processTrades(trades).realized.filter(r => r.assetClass === "acao" && !r.dayTrade && r.date.startsWith(month)).reduce((s, r) => s + r.sale, 0);
  const stocks = sales.filter(v => v.taxClass === "acao");
  const stocksTotal = alreadySold + stocks.reduce((s, v) => s + v.value, 0);
  const exemptionNotice = taxToPay > 0 && stocksTotal > STOCKS_LIMIT && stocks.reduce((s, v) => s + (v.profit ?? 0), 0) > 0
    ? `As vendas de ações somariam R$ ${Math.round(stocksTotal).toLocaleString("pt-BR")} no mês, acima da isenção de R$ 20 mil. Dividir as vendas em mais de um mês pode reduzir o IR.` : null;

  return {
    sales, purchases, sold, taxToPay, withheldTax: sales.reduce((s, v) => s + v.withheldTax, 0),
    taxFree: sales.filter(v => v.taxClass != null && v.profit == null).map(v => v.name),
    cash, before, after, unsold, exemptionNotice,
    contributionWithoutSelling: before.rows.reduce((s, l) => s + l.missing, 0),
  };
}
