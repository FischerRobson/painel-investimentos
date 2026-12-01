// Operações e proventos ficam no documento da carteira (/api/carteira: operacoes e proventos). A carteira só muda por
// operações: lançar acrescenta, estornar acrescenta um estorno (nada é editado ou apagado, o servidor recusa). Cada mudança
// recalcula, na mesma gravação, as listas da carteira (acoesFiis, cripto, rendaFixa e moedas) dos ativos que têm operações,
// então a foto diária e a página Carteira continuam lendo as listas de sempre. Ativos sem operações ficam como estão.
import { portfolioStore, usePortfolio, type PortfolioDoc, type CurrencyHolding } from "./portfolio";
import {
  reversal, governed, portfolioCurrencies, portfolioQuantities, portfolioBonds, tradeAmount, presentValueBefore,
  type Trade, type Dividend, type FixedIncomeHolding,
} from "../engine";
import { newId } from "./newId";
import { todayIso } from "./todayIso";

type Pos = { t: string; q: number };

// Mantém a ordem de antes, troca o que vem das operações e põe os novos no fim
function join<T>(list: T[], key: (x: T) => string, governedItem: Set<string>, calculated: Map<string, T>): T[] {
  const out: T[] = [], posts = new Set<string>();
  for (const x of list) {
    const k = key(x);
    if (!governedItem.has(k)) out.push(x);
    else if (calculated.has(k) && !posts.has(k)) { out.push(calculated.get(k)!); posts.add(k); }
  }
  for (const [k, v] of calculated) if (!posts.has(k)) out.push(v);
  return out;
}

export function withTrades(doc: PortfolioDoc, trades: Trade[]): PortfolioDoc {
  const g = governed(trades);
  const { acoesFiis: stocksAndFiis, cripto: crypto } = portfolioQuantities(trades);
  const position = (target: Record<string, number>) => new Map(Object.entries(target).filter(([, q]) => q > 0).map(([t, q]) => [t, { t, q }]));
  return {
    ...doc, operacoes: trades,
    acoesFiis: join((doc.acoesFiis ?? []) as Pos[], p => p.t, g.equities, position(stocksAndFiis)),
    cripto: join((doc.cripto ?? []) as Pos[], p => p.t, g.equities, position(crypto)),
    rendaFixa: join((doc.rendaFixa ?? []) as FixedIncomeHolding[], t => t.id, g.fixedIncome, new Map(portfolioBonds(trades).map(t => [t.id, t]))),
    moedas: join((doc.moedas ?? []) as CurrencyHolding[], m => m.c, g.currencies, new Map(Object.entries(portfolioCurrencies(trades)).map(([c, q]) => [c, { c, q }]))),
  };
}

const round2 = (v: number) => Math.round(v * 100) / 100;

// Compra e venda guardam o valor em reais e o valor presente da posição (logo antes) se a página não informou
export function complete(o: Trade, ops: Trade[]): Trade {
  if (o.tipo !== "compra" && o.tipo !== "venda") return o;
  return { ...o, valor: o.valor ?? round2(tradeAmount(o)), valorPresente: o.valorPresente ?? (o.inicial ? 0 : presentValueBefore(ops, o)) };
}

export const tradesStore = {
  // Acrescenta operações (na ordem dada; cada uma vê as anteriores para o valor presente)
  post(...newOnes: Trade[]): void {
    portfolioStore.update(d => {
      let ops = d.operacoes ?? [];
      // registrado aqui é só para a tela: o servidor grava a hora dele
      for (const o of newOnes) ops = [...ops, { ...complete(o, ops), registrado: new Date().toISOString() }];
      return withTrades(d, ops);
    });
  },
  reverse(o: Trade, reason?: string): void {
    portfolioStore.update(d => withTrades(d, [...(d.operacoes ?? []), { ...reversal(o, { id: newId(), data: todayIso(), motivo: reason }), registrado: new Date().toISOString() }]));
  },
  // Converte os títulos antigos (idempotente: olha o documento do momento)
  migrateBonds(): void {
    const d = portfolioStore.get().doc;
    if (!d || !investmentsFromLegacyBonds(d).length) return;
    portfolioStore.update(doc => withTrades(doc, [...(doc.operacoes ?? []), ...investmentsFromLegacyBonds(doc)]));
  },
  changeDividends(fn: (ps: Dividend[]) => Dividend[]): void {
    portfolioStore.update(d => ({ ...d, proventos: fn(d.proventos ?? []) }));
  },
};

// Títulos de renda fixa de antes das operações viram uma aplicação (saldo inicial) com os mesmos dados: nada se perde, e
// daí em diante o título só muda por resgate. Devolve as operações a acrescentar (vazio se não há o que migrar).
export function investmentsFromLegacyBonds(doc: PortfolioDoc): Trade[] {
  const g = governed(doc.operacoes ?? []);
  return ((doc.rendaFixa ?? []) as FixedIncomeHolding[])
    .filter(t => !g.fixedIncome.has(t.id) && /^[A-Za-z0-9^=\-._]{1,40}$/.test(t.id))
    .map(t => ({
      id: ("rf-" + t.id).slice(0, 40), data: t.data, tipo: "aplicacao", classe: "rf", ativo: t.id, qtd: t.aplicado, valor: t.aplicado,
      valorPresente: 0, inicial: true, obs: "título que já estava na carteira",
      titulo: {
        nome: t.nome, tipo: t.tipo, idx: t.idx, taxa: t.taxa, venc: t.venc || null, isento: !!t.isento,
        instituicao: t.instituicao || null, liquidezDiaria: !!t.liquidezDiaria,
      },
    }));
}

export function useTrades() {
  const c = usePortfolio();
  return { ...c, operacoes: c.doc?.operacoes ?? [], proventos: c.doc?.proventos ?? [] };
}
