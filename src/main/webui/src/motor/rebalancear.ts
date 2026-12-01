// Rebalanceamento com venda: vende o que passa da meta além da tolerância, calcula o IR e distribui o dinheiro nas classes abaixo.
// O IR sai das mesmas apurações da página Operações (apurarIR e apurarExterior): as vendas viram operações simuladas e o
// imposto é a diferença entre apurar com e sem elas (entram a isenção do mês, as vendas já feitas e os prejuízos acumulados).
import { TARGET_CLASSES, computeAllocation, type TargetClass } from "./saude";
import { computeForeignTax, computeIncomeTax, STOCKS_LIMIT, processTrades, type AssetClass, type Trade } from "./operacoes";

export const DEFAULT_BAND = 5; // pontos percentuais acima da meta que ainda não justificam vender

export type Sellable = {
  id: string; nome: string; classe: TargetClass; valor: number; nota: number | null;
  unidades: number | null;  // null na renda fixa (resgata por valor)
  fracionavel: boolean;     // cripto
  classeIR: AssetClass | null;  // null na renda fixa: o IR é retido no resgate e o valor já vem líquido
  custo: number | null;     // custo de aquisição; null = sem operações, o IR não dá para calcular
  irRetido: number;         // renda fixa: IR retido ao resgatar tudo
  reserva: boolean;         // conta como reserva de emergência
  bloqueio: string | null;  // por que não dá para vender agora
  aviso: string | null;
};
export type PlannedSale = {
  id: string; nome: string; classe: TargetClass; valor: number; qtd: number | null; total: boolean;
  lucro: number | null; irRetido: number; classeIR: AssetClass | null; aviso: string | null;
};
export type Plan = {
  vendas: PlannedSale[]; compras: { classe: TargetClass; valor: number }[];
  vendido: number; irRetido: number; impostoAPagar: number; semIR: string[]; /* vendas sem operações: IR desconhecido */
  caixa: number; depois: ReturnType<typeof computeAllocation>; antes: ReturnType<typeof computeAllocation>;
  naoVendido: { classe: TargetClass; valor: number; motivo: string }[];
  aporteSemVender: number; avisoIsencao: string | null;
};

// IR do mês (ações, ETF, BDR, FII e cripto) mais o do ano no exterior
function tax(ops: Trade[], today: string): number {
  const { realizados: realizedItems } = processTrades(ops);
  const month = computeIncomeTax(realizedItems).find(m => m.mes === today.slice(0, 7));
  const ext = computeForeignTax(realizedItems).find(a => a.ano === +today.slice(0, 4));
  return (month ? month.impostoRV + month.impostoCripto : 0) + (ext?.imposto ?? 0);
}

export function salesTax(ops: Trade[], sales: { ativo: string; classe: AssetClass; qtd: number; valor: number }[], today: string): number {
  const simulated: Trade[] = sales.filter(v => v.qtd > 0).map((v, i) => ({
    id: `simulada-${i}`, data: today, tipo: "venda", classe: v.classe, ativo: v.ativo, qtd: v.qtd, preco: v.valor / v.qtd,
  }));
  return tax([...ops, ...simulated], today) - tax(ops, today);
}

// Dentro da classe, vende primeiro: quem tem o IR conhecido, depois a menor nota (sem nota = 60) e o menor ganho (menos imposto)
function order(a: Sellable, b: Sellable): number {
  const gain = (v: Sellable) => v.classeIR == null ? v.irRetido / v.valor : v.custo == null ? 0 : (v.valor - v.custo) / v.valor;
  const noCost = (v: Sellable) => v.classeIR != null && v.custo == null ? 1 : 0;
  return noCost(a) - noCost(b) || (a.nota ?? 60) - (b.nota ?? 60) || gain(a) - gain(b);
}

export function planRebalance({ ativos: assets, valores: values, metas: targets, aporte: contribution = 0, banda: band = DEFAULT_BAND, reservaAlvo: reserveTarget = 0, operacoes: trades, hoje: today }: {
  ativos: Sellable[]; valores: Record<TargetClass, number>; metas: Record<TargetClass, number>;
  aporte?: number; banda?: number; reservaAlvo?: number; operacoes: Trade[]; hoje: string;
}): Plan {
  const newItem = Math.max(0, contribution);
  const before = computeAllocation(values, targets);
  const total = before.total + newItem;
  const target = Object.fromEntries(before.linhas.map(l => [l.classe, total * l.meta / 100])) as Record<TargetClass, number>;
  let reserveSlack = Math.max(0, assets.filter(a => a.reserva).reduce((s, a) => s + a.valor, 0) - reserveTarget);

  const sales: PlannedSale[] = [];
  const unsold: Plan["naoVendido"] = [];
  for (const assetClass of TARGET_CLASSES) {
    const excessAmount = (values[assetClass] || 0) - target[assetClass];
    if (!total || excessAmount / total * 100 <= band + 1e-9) continue;
    let rest = excessAmount;
    const reasons = new Set<string>();
    for (const a of assets.filter(x => x.classe === assetClass && x.valor > 0).sort(order)) {
      if (rest < 0.01) break;
      if (a.bloqueio) { reasons.add(a.bloqueio); continue; }
      let wants = Math.min(rest, a.valor);
      if (a.reserva && wants > reserveSlack) { wants = reserveSlack; reasons.add("o restante é a sua reserva de emergência"); }
      if (wants < 0.01) continue;
      let amount = wants, qty: number | null = null;
      if (a.unidades != null) {
        const price = a.valor / a.unidades;
        qty = wants >= a.valor - 0.005 ? a.unidades : a.fracionavel ? +(wants / price).toFixed(8) : Math.floor(wants / price + 1e-9);
        if (!(qty > 0)) { reasons.add("sobra menos que o preço de uma unidade"); continue; }
        amount = qty * price;
      }
      const fraction = amount / a.valor;
      if (a.reserva) reserveSlack -= amount;
      rest -= amount;
      sales.push({
        id: a.id, nome: a.nome, classe: assetClass, valor: amount, qtd: qty, total: fraction > 1 - 1e-6, classeIR: a.classeIR,
        lucro: a.classeIR != null && a.custo != null ? amount - a.custo * fraction : null, irRetido: a.irRetido * fraction, aviso: a.aviso,
      });
    }
    // sobra de arredondamento (menos de 0,5 p.p.) não é problema
    if (rest / total * 100 > 0.5) unsold.push({ classe: assetClass, valor: rest, motivo: [...reasons].join("; ") || "não há ativo para vender" });
  }

  const withTax = sales.filter(v => v.classeIR != null && v.lucro != null);
  const taxToPay = Math.max(0, salesTax(trades, withTax.map(v => ({ ativo: v.id, classe: v.classeIR!, qtd: v.qtd!, valor: v.valor })), today));
  const sold = sales.reduce((s, v) => s + v.valor, 0);
  const cash = Math.max(0, sold - taxToPay + newItem);

  // o dinheiro vai para quem está abaixo da meta, na proporção da falta; o que passar disso segue as metas
  const leftover = Object.fromEntries(TARGET_CLASSES.map(c => [c, (values[c] || 0) - sales.filter(v => v.classe === c).reduce((s, v) => s + v.valor, 0)])) as Record<TargetClass, number>;
  const missingAmount = Object.fromEntries(TARGET_CLASSES.map(c => [c, Math.max(0, target[c] - leftover[c])])) as Record<TargetClass, number>;
  const missingSum = TARGET_CLASSES.reduce((s, c) => s + missingAmount[c], 0);
  const purchases = before.linhas.map(l => ({
    classe: l.classe,
    valor: missingSum >= cash ? (missingSum ? cash * missingAmount[l.classe] / missingSum : 0) : missingAmount[l.classe] + (cash - missingSum) * l.meta / 100,
  }));
  const after = computeAllocation(Object.fromEntries(purchases.map(c => [c.classe, leftover[c.classe] + c.valor])) as Record<TargetClass, number>, targets);

  const month = today.slice(0, 7);
  const alreadySold = processTrades(trades).realizados.filter(r => r.classe === "acao" && !r.dayTrade && r.data.startsWith(month)).reduce((s, r) => s + r.venda, 0);
  const stocks = sales.filter(v => v.classeIR === "acao");
  const stocksTotal = alreadySold + stocks.reduce((s, v) => s + v.valor, 0);
  const exemptionNotice = taxToPay > 0 && stocksTotal > STOCKS_LIMIT && stocks.reduce((s, v) => s + (v.lucro ?? 0), 0) > 0
    ? `As vendas de ações somariam R$ ${Math.round(stocksTotal).toLocaleString("pt-BR")} no mês, acima da isenção de R$ 20 mil. Dividir as vendas em mais de um mês pode reduzir o IR.` : null;

  return {
    vendas: sales, compras: purchases, vendido: sold, impostoAPagar: taxToPay, irRetido: sales.reduce((s, v) => s + v.irRetido, 0),
    semIR: sales.filter(v => v.classeIR != null && v.lucro == null).map(v => v.nome),
    caixa: cash, antes: before, depois: after, naoVendido: unsold, avisoIsencao: exemptionNotice,
    aporteSemVender: before.linhas.reduce((s, l) => s + l.falta, 0),
  };
}
