// Posição de um ativo ao longo do tempo: quantidade, valor aplicado (custo médio), saldo bruto pelo fechamento de cada
// pregão e proventos recebidos até o dia. Usa as mesmas contas de processar() (operacoes.ts): o que a carteira mostra hoje
// é o que a linha do último dia mostra.
import { processar, efetivas, type Operacao, type Provento } from "./operacoes";

// Só o que tem cotação diária na B3 (o Yahoo da B3 é "TICKER.SA"): exterior e cripto ficam fora desta tela
const B3 = ["acao", "fii", "etf", "bdr"];
const naB3 = (o: Operacao) => B3.includes(o.classe);

export type Fechamento = { data: string; fechamento: number };

export type PontoPosicao = {
  data: string;
  qtd: number;
  custo: number;             // valor aplicado: o que foi pago, pelo custo médio
  pm: number;                // preço médio
  preco: number;             // fechamento do pregão
  saldo: number;             // quantidade × fechamento
  proventos: number;         // recebidos até o dia
  descontado: number;        // valor aplicado − proventos recebidos
  pmComProventos: number;    // (valor aplicado − proventos) ÷ quantidade
};

// Ativos da B3 com operação: quem ainda está na carteira vem antes, depois por ordem alfabética
export function ativosComOperacao(todas: Operacao[]): { ativo: string; classe: string; qtd: number; primeira: string }[] {
  const ops = efetivas(todas).filter(naB3);
  const primeira = new Map<string, string>();
  for (const o of ops) if (!primeira.has(o.ativo) || o.data < primeira.get(o.ativo)!) primeira.set(o.ativo, o.data);
  const { posicoes } = processar(ops);
  return [...primeira.keys()]
    .map(ativo => ({ ativo, classe: posicoes[ativo]?.classe ?? ops.find(o => o.ativo === ativo)!.classe, qtd: posicoes[ativo]?.qtd ?? 0, primeira: primeira.get(ativo)! }))
    .sort((a, b) => (b.qtd > 0 ? 1 : 0) - (a.qtd > 0 ? 1 : 0) || a.ativo.localeCompare(b.ativo));
}

// Uma linha por pregão, a partir da primeira operação do ativo. Os fechamentos vêm do Yahoo (série diária).
export function serieDaPosicao(todas: Operacao[], proventos: Provento[], fechamentos: Fechamento[], ativo: string): PontoPosicao[] {
  const ops = efetivas(todas).filter(o => naB3(o) && o.ativo === ativo);
  if (!ops.length) return [];
  const primeira = ops.reduce((m, o) => (o.data < m ? o.data : m), ops[0].data);
  const recebidos = proventos.filter(p => p.ativo === ativo).sort((a, b) => a.data.localeCompare(b.data));
  const out: PontoPosicao[] = [];
  let i = 0, acumulado = 0;
  for (const f of [...fechamentos].sort((a, b) => a.data.localeCompare(b.data))) {
    if (f.data < primeira) continue;
    while (i < recebidos.length && recebidos[i].data <= f.data) acumulado += recebidos[i++].valor;
    const pos = processar(ops, f.data).posicoes[ativo];
    const qtd = pos?.qtd ?? 0, custo = pos?.custo ?? 0;
    out.push({
      data: f.data, qtd, custo, pm: qtd ? custo / qtd : 0, preco: f.fechamento, saldo: qtd * f.fechamento,
      proventos: acumulado, descontado: custo - acumulado, pmComProventos: qtd ? (custo - acumulado) / qtd : 0,
    });
  }
  return out;
}
