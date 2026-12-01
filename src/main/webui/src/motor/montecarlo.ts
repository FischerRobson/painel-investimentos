// Monte Carlo de inflação e juros: sorteia muitos futuros e mede como pós-fixado, IPCA+ e prefixado se saem em CADA UM deles
// (os mesmos sorteios valem para os três). Sorteio com semente fixa: as mesmas premissas dão sempre o mesmo resultado.
//
// Modelo (anual): inflação e juro real voltam para a média, x(t) = média + persistência × (x(t−1) − média) + choque.
// `desvio` é o quanto a variável costuma se afastar da média no longo prazo. CDI = (1 + juro real) × (1 + inflação) − 1, nunca negativo.
// Limites: choques normais e independentes (não prevê crises), taxa do IPCA+ e do prefixado mantida pelo prazo todo,
// sem marcação a mercado, sem risco de crédito; IR sobre o ganho nominal total pela tabela regressiva do prazo.
import { incomeTaxRate } from "./motor";

export type AnnualProcess = { today: number; average: number; deviation: number; persistence: number }; // % a.a.; persistência de 0 a 0,99
export type MonteCarloConfig = {
  inicial: number; aporte: number; /* por mês, corrigido pela inflação */ anos: number; meta?: number | null; /* em reais de hoje */
  inflacao: AnnualProcess; juroReal: AnnualProcess;
  pctCdi: number; taxaIpca: number; taxaPre: number;
  simulacoes?: number; semente?: number;
};
export type Strategy = "pos" | "ipca" | "pre";
export const STRATEGIES: Strategy[] = ["pos", "ipca", "pre"];
export type Band = { p10: number; p50: number; p90: number };
export type StrategyResult = {
  years: ({ year: number } & Band)[]; end: Band; // líquido de IR, em reais de hoje
  goalChance: number | null; lossChance: number; /* terminar com menos poder de compra do que aplicou */ bestChance: number;
};

// Gerador com semente (mulberry32) e normal padrão por Box-Muller
export function randomizer(seed: number): () => number {
  let a = seed >>> 0;
  const uniform = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () => Math.sqrt(-2 * Math.log(1 - uniform())) * Math.cos(2 * Math.PI * uniform());
}

export function percentil(sortedItem: number[], p: number): number {
  const i = (sortedItem.length - 1) * p, base = Math.floor(i);
  return sortedItem[base] + (sortedItem[Math.min(base + 1, sortedItem.length - 1)] - sortedItem[base]) * (i - base);
}

const nextItem = (x: number, p: AnnualProcess, shock: number) => {
  const phi = Math.min(0.99, Math.max(0, p.persistence));
  return p.average + phi * (x - p.average) + Math.max(0, p.deviation) * Math.sqrt(1 - phi * phi) * shock;
};

export function monteCarlo(c: MonteCarloConfig) {
  const years = Math.min(50, Math.max(1, Math.round(c.anos))), n = Math.max(1, c.simulacoes ?? 2000);
  const normalValue = randomizer(c.semente ?? 42);
  const values = Object.fromEntries(STRATEGIES.map(e => [e, Array.from({ length: years }, () => new Array<number>(n))])) as Record<Strategy, number[][]>;
  const averageInflation: number[] = [], averageCdi: number[] = [];
  const realInvested = c.inicial + c.aporte * 12 * years;
  const bestOnes = { pos: 0, ipca: 0, pre: 0 }, losses = { pos: 0, ipca: 0, pre: 0 }, targets = { pos: 0, ipca: 0, pre: 0 };
  for (let s = 0; s < n; s++) {
    let inf = c.inflacao.today, real = c.juroReal.today, price = 1, inflationSum = 0, cdiSum = 0;
    const balance = { pos: c.inicial, ipca: c.inicial, pre: c.inicial };
    let contributed = c.inicial; // nominal, base do IR
    for (let a = 0; a < years; a++) {
      inf = nextItem(inf, c.inflacao, normalValue());
      real = nextItem(real, c.juroReal, normalValue());
      const pi = Math.max(-0.02, inf / 100);
      const cdi = Math.max(0, (1 + real / 100) * (1 + pi) - 1);
      inflationSum += pi * 100; cdiSum += cdi * 100;
      const ratesData = { pos: cdi * c.pctCdi / 100, ipca: (1 + pi) * (1 + c.taxaIpca / 100) - 1, pre: c.taxaPre / 100 };
      const r = { pos: Math.pow(1 + ratesData.pos, 1 / 12) - 1, ipca: Math.pow(1 + ratesData.ipca, 1 / 12) - 1, pre: Math.pow(1 + ratesData.pre, 1 / 12) - 1 };
      const piMes = Math.pow(1 + pi, 1 / 12);
      for (let m = 0; m < 12; m++) {
        price *= piMes;
        const ap = c.aporte * price;
        contributed += ap;
        for (const e of STRATEGIES) balance[e] = balance[e] * (1 + r[e]) + ap;
      }
      const taxAmount = incomeTaxRate((a + 1) * 365);
      for (const e of STRATEGIES) values[e][a][s] = (balance[e] - Math.max(0, balance[e] - contributed) * taxAmount) / price;
    }
    averageInflation.push(inflationSum / years); averageCdi.push(cdiSum / years);
    const finals = STRATEGIES.map(e => values[e][years - 1][s]), max = Math.max(...finals);
    STRATEGIES.forEach((e, k) => {
      if (finals[k] === max) bestOnes[e]++;
      if (finals[k] < realInvested - 0.005) losses[e]++;
      if (c.meta && finals[k] >= c.meta) targets[e]++;
    });
  }
  const band = (v: number[]): Band => { const o = [...v].sort((a, b) => a - b); return { p10: percentil(o, 0.1), p50: percentil(o, 0.5), p90: percentil(o, 0.9) }; };
  const strategies = Object.fromEntries(STRATEGIES.map(e => {
    const byYear = values[e].map((v, a) => ({ year: a + 1, ...band(v) }));
    const { p10, p50, p90 } = byYear[years - 1];
    return [e, { years: byYear, end: { p10, p50, p90 }, goalChance: c.meta ? targets[e] / n : null, lossChance: losses[e] / n, bestChance: bestOnes[e] / n }];
  })) as Record<Strategy, StrategyResult>;
  return { anos: years, simulacoes: n, investidoReal: realInvested, estrategias: strategies, inflacao: band(averageInflation), cdi: band(averageCdi) };
}
