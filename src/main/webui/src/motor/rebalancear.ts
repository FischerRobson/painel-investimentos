// Rebalanceamento com venda: vende o que passa da meta além da tolerância, calcula o IR e distribui o dinheiro nas classes abaixo.
// O IR sai das mesmas apurações da página Operações (apurarIR e apurarExterior): as vendas viram operações simuladas e o
// imposto é a diferença entre apurar com e sem elas (entram a isenção do mês, as vendas já feitas e os prejuízos acumulados).
import { TARGET_CLASSES, computeAllocation, type TargetClass } from "./saude";
import { computeForeignTax, computeIncomeTax, STOCKS_LIMIT, processTrades, type AssetClass, type Trade } from "./operacoes";

export const DEFAULT_BAND = 5; // pontos percentuais acima da meta que ainda não justificam vender

export type Sellable = {
  id: string; name: string; assetClass: TargetClass; value: number; score: number | null;
  units: number | null;  // null na renda fixa (resgata por valor)
  fractional: boolean;     // cripto
  taxClass: AssetClass | null;  // null na renda fixa: o IR é retido no resgate e o valor já vem líquido
  cost: number | null;     // custo de aquisição; null = sem operações, o IR não dá para calcular
  withheldTax: number;         // renda fixa: IR retido ao resgatar tudo
  reserve: boolean;         // conta como reserva de emergência
  block: string | null;  // por que não dá para vender agora
  warning: string | null;
};
export type PlannedSale = {
  id: string; name: string; assetClass: TargetClass; value: number; qty: number | null; total: boolean;
  profit: number | null; withheldTax: number; taxClass: AssetClass | null; warning: string | null;
};
export type Plan = {
  sales: PlannedSale[]; purchases: { assetClass: TargetClass; value: number }[];
  sold: number; withheldTax: number; taxToPay: number; taxFree: string[]; /* vendas sem operações: IR desconhecido */
  cash: number; after: ReturnType<typeof computeAllocation>; before: ReturnType<typeof computeAllocation>;
  unsold: { assetClass: TargetClass; value: number; reason: string }[];
  contributionWithoutSelling: number; exemptionNotice: string | null;
};

// IR do mês (ações, ETF, BDR, FII e cripto) mais o do ano no exterior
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

// Dentro da classe, vende primeiro: quem tem o IR conhecido, depois a menor nota (sem nota = 60) e o menor ganho (menos imposto)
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
    // sobra de arredondamento (menos de 0,5 p.p.) não é problema
    if (rest / total * 100 > 0.5) unsold.push({ assetClass, value: rest, reason: [...reasons].join("; ") || "não há ativo para vender" });
  }

  const withTax = sales.filter(v => v.taxClass != null && v.profit != null);
  const taxToPay = Math.max(0, salesTax(trades, withTax.map(v => ({ asset: v.id, assetClass: v.taxClass!, qty: v.qty!, value: v.value })), today));
  const sold = sales.reduce((s, v) => s + v.value, 0);
  const cash = Math.max(0, sold - taxToPay + newItem);

  // o dinheiro vai para quem está abaixo da meta, na proporção da falta; o que passar disso segue as metas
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
