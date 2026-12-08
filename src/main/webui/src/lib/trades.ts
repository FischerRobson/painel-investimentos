// Trades and dividends live in the portfolio document (/api/carteira: operacoes and proventos). The portfolio only changes
// through trades: recording appends, reversing appends a reversal (nothing is edited or deleted; the server refuses). Each
// change recomputes, in the same save, the portfolio lists (acoesFiis, cripto, rendaFixa and moedas) of assets with trades,
// so the daily snapshot and the Portfolio page keep reading the usual lists. Assets without trades stay as they are.
import { portfolioStore, usePortfolio, type PortfolioDoc, type CurrencyHolding } from "./portfolio";
import {
  reversal, governed, portfolioCurrencies, portfolioQuantities, portfolioBonds, tradeAmount, presentValueBefore,
  type Trade, type Dividend, type FixedIncomeHolding,
} from "../engine";
import { newId } from "./newId";
import { todayIso } from "./todayIso";

type Pos = { t: string; q: number };

// Keeps the previous order, replaces what comes from trades and appends new ones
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

// Buys and sales store the amount in reais and the position's present value (right before) if the page did not provide them
export function complete(o: Trade, ops: Trade[]): Trade {
  if (o.tipo !== "compra" && o.tipo !== "venda") return o;
  return { ...o, valor: o.valor ?? round2(tradeAmount(o)), valorPresente: o.valorPresente ?? (o.inicial ? 0 : presentValueBefore(ops, o)) };
}

export const tradesStore = {
  // Appends trades (in the given order; each one sees the earlier ones for the present value)
  post(...newOnes: Trade[]): void {
    portfolioStore.update(d => {
      let ops = d.operacoes ?? [];
      // registrado here is only for display: the server stores its own time
      for (const o of newOnes) ops = [...ops, { ...complete(o, ops), registrado: new Date().toISOString() }];
      return withTrades(d, ops);
    });
  },
  reverse(o: Trade, reason?: string): void {
    portfolioStore.update(d => withTrades(d, [...(d.operacoes ?? []), { ...reversal(o, { id: newId(), data: todayIso(), motivo: reason }), registrado: new Date().toISOString() }]));
  },
  // Converts old bonds (idempotent: looks at the current document)
  migrateBonds(): void {
    const d = portfolioStore.get().doc;
    if (!d || !investmentsFromLegacyBonds(d).length) return;
    portfolioStore.update(doc => withTrades(doc, [...(doc.operacoes ?? []), ...investmentsFromLegacyBonds(doc)]));
  },
  changeDividends(fn: (ps: Dividend[]) => Dividend[]): void {
    portfolioStore.update(d => ({ ...d, proventos: fn(d.proventos ?? []) }));
  },
};

// Fixed income bonds from before trades become an investment (opening balance) with the same data: nothing is lost, and
// from then on the bond only changes by redemption. Returns the trades to append (empty when there is nothing to migrate).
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
  return { ...c, trades: c.doc?.operacoes ?? [], dividends: c.doc?.proventos ?? [] };
}

// Display name of a trade's asset: fixed income shows the bond name, everything else the ticker
export function assetNamer(trades: Trade[]): (o: Trade) => string {
  const bonds = new Map<string, string>(trades.filter(o => o.titulo).map(o => [o.ativo, o.titulo!.nome]));
  return o => o.classe === "rf" ? bonds.get(o.ativo) ?? "título" : o.ativo;
}
