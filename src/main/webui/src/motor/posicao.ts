// Posição de um ativo ao longo do tempo: quantidade, valor aplicado (custo médio), saldo bruto pelo fechamento de cada
// pregão e proventos recebidos até o dia. Usa as mesmas contas de processar() (operacoes.ts): o que a carteira mostra hoje
// é o que a linha do último dia mostra.
import { processTrades, effectiveTrades, type Trade, type Dividend } from "./operacoes";

// Só o que tem cotação diária na B3 (o Yahoo da B3 é "TICKER.SA"): exterior e cripto ficam fora desta tela
const B3 = ["acao", "fii", "etf", "bdr"];
const onB3 = (o: Trade) => B3.includes(o.classe);

export type ClosingPrice = { data: string; fechamento: number };

export type PositionPoint = {
  date: string;
  qty: number;
  cost: number;             // valor aplicado: o que foi pago, pelo custo médio
  averagePrice: number;                // preço médio
  price: number;             // fechamento do pregão
  balance: number;             // quantidade × fechamento
  dividends: number;         // recebidos até o dia
  discounted: number;        // valor aplicado − proventos recebidos
  averagePriceWithDividends: number;    // (valor aplicado − proventos) ÷ quantidade
};

// Ativos da B3 com operação: quem ainda está na carteira vem antes, depois por ordem alfabética
export function assetsWithTrades(allOnes: Trade[]): { asset: string; assetClass: string; qty: number; firstDate: string }[] {
  const ops = effectiveTrades(allOnes).filter(onB3);
  const first = new Map<string, string>();
  for (const o of ops) if (!first.has(o.ativo) || o.data < first.get(o.ativo)!) first.set(o.ativo, o.data);
  const { positions } = processTrades(ops);
  return [...first.keys()]
    .map(asset => ({ asset, assetClass: positions[asset]?.assetClass ?? ops.find(o => o.ativo === asset)!.classe, qty: positions[asset]?.qty ?? 0, firstDate: first.get(asset)! }))
    .sort((a, b) => (b.qty > 0 ? 1 : 0) - (a.qty > 0 ? 1 : 0) || a.asset.localeCompare(b.asset));
}

// Uma linha por pregão, a partir da primeira operação do ativo. Os fechamentos vêm do Yahoo (série diária).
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
