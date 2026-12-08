import { describe, expect, it } from "vitest";
import { monteCarlo, percentile, randomizer, type MonteCarloConfig } from "./monteCarlo";

const fixed = (v: number) => ({ today: v, average: v, deviation: 0, persistence: 0.5 });
const base: MonteCarloConfig = {
  initial: 10_000, monthlyContribution: 0, years: 5, inflation: { today: 5, average: 4.5, deviation: 1.5, persistence: 0.6 },
  realInterest: { today: 7, average: 5, deviation: 2, persistence: 0.7 }, cdiPercent: 100, ipcaRate: 6, fixedRate: 12, simulations: 500,
};

describe("monteCarlo", () => {
  it("sorteio normal tem média 0 e desvio 1", () => {
    const n = randomizer(1), v = Array.from({ length: 50_000 }, n);
    const average = v.reduce((a, b) => a + b, 0) / v.length;
    expect(Math.abs(average)).toBeLessThan(0.02);
    expect(Math.sqrt(v.reduce((a, b) => a + (b - average) ** 2, 0) / v.length)).toBeCloseTo(1, 1);
  });
  it("percentil interpola", () => expect(percentile([1, 2, 3, 4, 5], 0.1)).toBeCloseTo(1.4));
  it("sem variação, bate com a conta à mão (IR de 15% e valor em reais de hoje)", () => {
    const r = monteCarlo({ ...base, inflation: fixed(4), realInterest: fixed(6), simulations: 3 });
    const cdi = 1.06 * 1.04 - 1;
    const expected = (rate: number) => { const gross = 10_000 * (1 + rate) ** 5; return (gross - (gross - 10_000) * 0.15) / 1.04 ** 5; };
    expect(r.strategies.pos.end.p50).toBeCloseTo(expected(cdi), 4);
    expect(r.strategies.pre.end.p10).toBeCloseTo(expected(0.12), 4);
    expect(r.strategies.ipca.end.p90).toBeCloseTo(expected(1.04 * 1.06 - 1), 4);
    expect(r.strategies.pre.bestChance).toBe(1);
  });
  it("mesmas premissas dão o mesmo resultado; outra semente muda", () => {
    expect(monteCarlo(base)).toEqual(monteCarlo(base));
    expect(monteCarlo({ ...base, seed: 7 }).strategies.pos.end.p50).not.toBe(monteCarlo(base).strategies.pos.end.p50);
  });
  it("faixas ordenadas e chances entre 0 e 1", () => {
    const r = monteCarlo({ ...base, monthlyContribution: 500, target: 40_000 });
    expect(r.realInvested).toBe(40_000);
    for (const e of Object.values(r.strategies)) {
      for (const a of e.years) { expect(a.p10).toBeLessThanOrEqual(a.p50); expect(a.p50).toBeLessThanOrEqual(a.p90); }
      expect(e.goalChance!).toBeGreaterThanOrEqual(0);
      expect(e.goalChance!).toBeLessThanOrEqual(1);
    }
    expect(Object.values(r.strategies).reduce((s, e) => s + e.bestChance, 0)).toBeCloseTo(1);
  });
  it("inflação mais incerta pesa mais no prefixado que no IPCA+", () => {
    const r = monteCarlo({ ...base, inflation: { ...base.inflation, deviation: 5 }, realInterest: fixed(5) });
    const width = (f: { p10: number; p90: number }) => f.p90 - f.p10;
    expect(width(r.strategies.pre.end)).toBeGreaterThan(width(r.strategies.ipca.end) * 2);
  });
});
