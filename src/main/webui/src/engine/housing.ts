// Rent vs buy. Compares the wealth of a buyer with that of a renter who invests, both spending the SAME each month: the renter
// starts by investing the down payment and purchase costs, and each month whoever pays less invests the difference.
// Rates in % p.a. (effective); nominal values. Ignores the loan balance correction (TR or IPCA), FGTS and the cost of selling.
import { incomeTaxRate } from "./core";

// AUVP, Module 2: monthly rent below 0.5% of the property value is cheap (renting and investing the difference usually wins)
export const RENT_RULE = 0.005;

export type AmortizationSystem = "sac" | "price";
export type Installment = { m: number; interest: number; amortization: number; payment: number; balance: number };

const monthly = (aa: number) => Math.pow(1 + aa / 100, 1 / 12) - 1;

export function loanTable(financed: number, annualInterest: number, months: number, amortizationSystem: AmortizationSystem): Installment[] {
  if (!(financed > 0) || !(months >= 1)) return [];
  const i = monthly(annualInterest), n = Math.round(months);
  const fixedRate = i === 0 ? financed / n : financed * i / (1 - Math.pow(1 + i, -n));
  let balance = financed;
  return Array.from({ length: n }, (_, k) => {
    const interest = balance * i;
    const amortization = amortizationSystem === "sac" ? financed / n : fixedRate - interest;
    balance = Math.max(0, balance - amortization);
    return { m: k + 1, interest, amortization, payment: interest + amortization, balance };
  });
}

// Total effective cost (% p.a.): the rate that equates what you receive (financed − fees) with what you pay (installments + insurance)
export function cet(financed: number, fees: number, payments: number[]): number | null {
  const received = financed - fees;
  if (!(received > 0) || !payments.length) return null;
  const vp = (r: number) => payments.reduce((s, p, k) => s + p / Math.pow(1 + r, k + 1), 0);
  if (vp(0) < received) return null;
  let lo = 0, hi = 1;
  for (let k = 0; k < 100; k++) {
    const middle = (lo + hi) / 2;
    if (vp(middle) > received) lo = middle; else hi = middle;
  }
  return (Math.pow(1 + lo, 12) - 1) * 100;
}

export type HousingConfig = {
  propertyValue: number; downPayment: number;
  purchaseCosts: number;   // transfer tax, deed and registry, % of the value
  interestRate: number; termMonths: number ; amortizationSystem: AmortizationSystem;
  insurance: number;        // insurance (MIP and DFI) and admin fee, R$ per month
  fees: number;        // bank fees paid at signing (appraisal etc.), R$
  maintenance: number;     // owner-only costs (repairs, maintenance), % of the property value per year
  rent: number; rentIncrease: number; appreciation: number;
  investmentReturn: number;     // gross investment return, % p.a. (15% to 22.5% tax on the gain, per the fixed income table)
  years: number;           // comparison horizon
};
export type HousingYear = { m: number; buy: number; rentAndInvest: number; outstandingBalance: number; propertyValue: number };

function iterate(c: HousingConfig, table: Installment[]) {
  const r = monthly(c.investmentReturn), months = Math.round(c.years * 12);
  const initial = c.downPayment + c.propertyValue * c.purchaseCosts / 100 + c.fees;
  const inq = { balance: initial, contributed: initial }, owner = { balance: 0, contributed: 0 };
  const netValue = (x: { balance: number; contributed: number }, m: number) => x.balance - Math.max(0, x.balance - x.contributed) * incomeTaxRate(m * 30);
  const points: HousingYear[] = [{ m: 0, buy: c.propertyValue - (c.propertyValue - c.downPayment), rentAndInvest: initial, outstandingBalance: Math.max(0, c.propertyValue - c.downPayment), propertyValue: c.propertyValue }];
  let ownerTotal = 0, rentTotal = 0;
  for (let m = 1; m <= months; m++) {
    const p = table[m - 1];
    const propertyBefore = c.propertyValue * Math.pow(1 + c.appreciation / 100, (m - 1) / 12);
    const ownerCost = (p ? p.payment + c.insurance : 0) + propertyBefore * c.maintenance / 100 / 12;
    const rent = c.rent * Math.pow(1 + c.rentIncrease / 100, Math.floor((m - 1) / 12)); // yearly increase
    ownerTotal += ownerCost; rentTotal += rent;
    inq.balance *= 1 + r; owner.balance *= 1 + r;
    const diff = ownerCost - rent, who = diff > 0 ? inq : owner;
    who.balance += Math.abs(diff); who.contributed += Math.abs(diff);
    const property = c.propertyValue * Math.pow(1 + c.appreciation / 100, m / 12);
    const outstandingBalance = p ? p.balance : 0;
    points.push({ m, propertyValue: property, outstandingBalance, buy: property - outstandingBalance + netValue(owner, m), rentAndInvest: netValue(inq, m) });
  }
  return { points, ownerTotal, rentTotal, initial };
}

export function simulateHousing(c: HousingConfig) {
  if (!(c.propertyValue > 0) || !(c.downPayment >= 0) || c.downPayment > c.propertyValue || !(c.termMonths >= 1) || !(c.years > 0)) return null;
  const financed = c.propertyValue - c.downPayment;
  const table = loanTable(financed, c.interestRate, c.termMonths, c.amortizationSystem);
  const sim = iterate(c, table);
  const end = sim.points[sim.points.length - 1];
  // first month from which buying stays ahead until the end of the horizon
  let turnover: number | null = null;
  for (let k = sim.points.length - 1; k >= 1 && sim.points[k].buy > sim.points[k].rentAndInvest; k--) turnover = sim.points[k].m;
  // rent that ties at the end of the horizon: the higher the rent, the worse for the renter
  const difference = (rent: number) => { const p = iterate({ ...c, rent }, table).points; const u = p[p.length - 1]; return u.rentAndInvest - u.buy; };
  let breakEven: number | null = null;
  if (difference(0) > 0 && difference(c.propertyValue * 0.05) < 0) {
    let lo = 0, hi = c.propertyValue * 0.05;
    for (let k = 0; k < 60; k++) { const middle = (lo + hi) / 2; if (difference(middle) > 0) lo = middle; else hi = middle; }
    breakEven = lo;
  }
  return {
    ...sim, table, financed, end, turnover, breakEvenRent: breakEven,
    totalInterest: table.reduce((s, p) => s + p.interest, 0),
    totalPayments: table.reduce((s, p) => s + p.payment + c.insurance, 0),
    cet: cet(financed, c.fees, table.map(p => p.payment + c.insurance)),
    rentRatio: c.rent / c.propertyValue,
    winner: Math.abs(end.buy - end.rentAndInvest) < 0.5 ? "empate" as const : end.buy > end.rentAndInvest ? "comprar" as const : "alugar" as const,
  };
}
