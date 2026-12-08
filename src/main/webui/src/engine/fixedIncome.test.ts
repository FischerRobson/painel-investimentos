// Portfolio fixed income: curve value (fixedIncomeCalc), current assumptions and projection (projectOne).
import { describe, expect, test } from "vitest";
import { currentRates, projectOne, fixedIncomeCalc, weekdays, type BcbRates, type FixedIncomeHolding } from "./core";

// 10 business days of CDI at 0.05% a day (from Mon 2026-01-05 to 2026-01-16) and IPCA of 0.5% a month in 2026
const days = ["05", "06", "07", "08", "09", "12", "13", "14", "15", "16"].map(d => `2026-01-${d}`);
const rates: BcbRates = {
  cdi: days.map(d => [d, 0.05] as [string, number]),
  ipca: Array.from({ length: 12 }, (_, i) => [`2026-${String(i + 1).padStart(2, "0")}-01`, 0.5] as [string, number]),
};
const title = (t: Partial<FixedIncomeHolding>): FixedIncomeHolding => ({ id: "x", nome: "X", tipo: "CDB", idx: "cdi", taxa: 100, aplicado: 1000, data: "2026-01-05", venc: "2030-01-01", ...t });
const near = (a: number, b: number, tol = 1e-6) => expect(Math.abs(a - b)).toBeLessThanOrEqual(tol);

describe("rfCalc", () => {
  test("CDI: acumula o % do CDI de cada dia útil até hoje (exclusive)", () => {
    const r = fixedIncomeCalc(title({ taxa: 100 }), rates, "2026-01-12");
    near(r.gross, 1000 * Math.pow(1.0005, 5)); // 05 to 09
    expect(r.taxRate).toBe(0.225);
    near(r.tax, (r.gross - 1000) * 0.225);
    expect(r.matured).toBe(false);
  });

  test("CDI a 110% e título isento (LCI)", () => {
    const r = fixedIncomeCalc(title({ taxa: 110, isento: true }), rates, "2026-01-17");
    near(r.gross, 1000 * Math.pow(1 + 0.0005 * 1.1, 10));
    expect(r.tax).toBe(0);
    expect(r.taxRate).toBe(0);
    near(r.net, r.gross);
  });

  test("prefixado: taxa anual elevada a dias úteis ÷ 252", () => {
    const r = fixedIncomeCalc(title({ idx: "pre", taxa: 12 }), rates, "2026-01-17");
    near(r.gross, 1000 * Math.pow(1.12, 10 / 252));
  });

  test("IPCA+: IPCA dos meses completos depois da aplicação", () => {
    // invested in January, today is April: February and March count
    const r = fixedIncomeCalc(title({ idx: "ipca", taxa: 6 }), rates, "2026-04-10");
    near(r.gross, 1000 * 1.005 * 1.005 * Math.pow(1.06, 10 / 252));
  });

  test("título vencido para de render no vencimento", () => {
    const r = fixedIncomeCalc(title({ venc: "2026-01-09" }), rates, "2026-06-01");
    near(r.gross, 1000 * Math.pow(1.0005, 4)); // 05 to 08
    expect(r.matured).toBe(true);
  });
});

test("currentRates: CDI do último dia anualizado em 252 e IPCA de 12 meses", () => {
  const c = currentRates(rates);
  near(c.cdi, (Math.pow(1.0005, 252) - 1) * 100);
  near(c.ipca, (Math.pow(1.005, 12) - 1) * 100);
});

test("dias úteis: segunda a sexta, de a (inclusive) até b (exclusive)", () => {
  expect(weekdays("2026-01-05", "2026-01-12")).toBe(5);
  expect(weekdays("2026-01-10", "2026-01-12")).toBe(0); // Saturday and Sunday
  expect(weekdays("2026-01-12", "2026-01-05")).toBe(0);
});

describe("projectOne", () => {
  const today = "2026-01-17"; // Saturday, after the 10 days of CDI
  const cfg = { cdi: 14, ipca: 5, reinvest: true };

  test("prefixado sem vencer antes: valor de hoje × (1 + taxa)^(du ÷ 252), IR pelo prazo desde a aplicação", () => {
    const e = title({ idx: "pre", taxa: 12, venc: "2030-01-01" });
    const p = projectOne(e, "2027-01-15", cfg, rates, today);
    const grossToday = fixedIncomeCalc(e, rates, today).gross;
    near(p.gross, grossToday * Math.pow(1.12, weekdays(today, "2027-01-15") / 252), 1e-6);
    near(p.tax, (p.gross - 1000) * 0.175, 1e-6); // 375 days since the investment
    expect(p.maturesBefore).toBe(false);
  });

  test("vence antes da data: reaplica o líquido a 100% do CDI e soma o IR das duas etapas", () => {
    const e = title({ idx: "pre", taxa: 12, venc: "2026-07-01" });
    const without = projectOne(e, "2027-01-15", { ...cfg, reinvest: false }, rates, today);
    const withValue = projectOne(e, "2027-01-15", cfg, rates, today);
    expect(without.maturesBefore).toBe(true);
    expect(without.end).toBe("2026-07-01");
    expect(withValue.net).toBeGreaterThan(without.net);
    expect(withValue.tax).toBeGreaterThan(without.tax);
  });

  test("título já vencido fica com o valor do vencimento", () => {
    const e = title({ venc: "2026-01-09" });
    const p = projectOne(e, "2027-01-15", { ...cfg, reinvest: false }, rates, today);
    near(p.net, fixedIncomeCalc(e, rates, today).net);
  });
});
