// Alugar × Financiar. Compara o patrimônio de quem compra com o de quem aluga e investe, gastando os dois o MESMO por mês:
// quem alugar começa investindo a entrada e os custos da compra, e em cada mês quem paga menos investe a diferença.
// Taxas em % a.a. (efetivas); valores nominais. Não trata a correção do saldo devedor (TR ou IPCA), FGTS nem os custos de vender o imóvel.
import { incomeTaxRate } from "./motor";

// AUVP, Módulo 2: aluguel mensal abaixo de 0,5% do valor do imóvel é barato (alugar e investir a diferença costuma sair melhor)
export const RENT_RULE = 0.005;

export type AmortizationSystem = "sac" | "price";
export type Installment = { m: number; interest: number; amortization: number; payment: number; balance: number };

const monthly = (aa: number) => Math.pow(1 + aa / 100, 1 / 12) - 1;

export function loanTable(financed: number, annualInterest: number, months: number, amortizationSystem: AmortizationSystem): Installment[] {
  if (!(financed > 0) || !(months >= 1)) return [];
  const i = monthly(annualInterest), n = Math.round(months);
  const fixedRate = i === 0 ? financed / n : financed * i / (1 - Math.pow(1 + i, -n)); // Price
  let balance = financed;
  return Array.from({ length: n }, (_, k) => {
    const interest = balance * i;
    const amortization = amortizationSystem === "sac" ? financed / n : fixedRate - interest;
    balance = Math.max(0, balance - amortization);
    return { m: k + 1, interest, amortization, payment: interest + amortization, balance };
  });
}

// Custo Efetivo Total (% a.a.): a taxa que iguala o que você recebe (financiado − tarifas) ao que paga (prestação + seguros)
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
  valor: number; entrada: number;
  custosCompra: number;   // ITBI, escritura e registro, % do valor
  juros: number; prazo: number /* meses */; sistema: AmortizationSystem;
  seguros: number;        // seguros (MIP e DFI) e taxa de administração, R$ por mês
  tarifas: number;        // tarifas do banco pagas na contratação (avaliação etc.), R$
  manutencao: number;     // custos que só o dono tem (obras, manutenção), % do valor do imóvel ao ano
  aluguel: number; reajuste: number; valorizacao: number;
  rendimento: number;     // rendimento bruto dos investimentos, % a.a. (IR de 15% a 22,5% sobre o ganho, pela tabela da renda fixa)
  anos: number;           // horizonte da comparação
};
export type HousingYear = { m: number; buy: number; rentAndInvest: number; outstandingBalance: number; propertyValue: number };

function iterate(c: HousingConfig, table: Installment[]) {
  const r = monthly(c.rendimento), months = Math.round(c.anos * 12);
  const initial = c.entrada + c.valor * c.custosCompra / 100 + c.tarifas;
  // [saldo, aportado] dos investimentos de cada um
  const inq = { saldo: initial, aportado: initial }, owner = { saldo: 0, aportado: 0 };
  const netValue = (x: { saldo: number; aportado: number }, m: number) => x.saldo - Math.max(0, x.saldo - x.aportado) * incomeTaxRate(m * 30);
  const points: HousingYear[] = [{ m: 0, buy: c.valor - (c.valor - c.entrada), rentAndInvest: initial, outstandingBalance: Math.max(0, c.valor - c.entrada), propertyValue: c.valor }];
  let ownerTotal = 0, rentTotal = 0;
  for (let m = 1; m <= months; m++) {
    const p = table[m - 1];
    const propertyBefore = c.valor * Math.pow(1 + c.valorizacao / 100, (m - 1) / 12);
    const ownerCost = (p ? p.payment + c.seguros : 0) + propertyBefore * c.manutencao / 100 / 12;
    const rent = c.aluguel * Math.pow(1 + c.reajuste / 100, Math.floor((m - 1) / 12)); // reajuste anual
    ownerTotal += ownerCost; rentTotal += rent;
    inq.saldo *= 1 + r; owner.saldo *= 1 + r;
    const diff = ownerCost - rent, who = diff > 0 ? inq : owner;
    who.saldo += Math.abs(diff); who.aportado += Math.abs(diff);
    const property = c.valor * Math.pow(1 + c.valorizacao / 100, m / 12);
    const outstandingBalance = p ? p.balance : 0;
    points.push({ m, propertyValue: property, outstandingBalance, buy: property - outstandingBalance + netValue(owner, m), rentAndInvest: netValue(inq, m) });
  }
  return { pontos: points, totalDono: ownerTotal, totalAluguel: rentTotal, inicial: initial };
}

export function simulateHousing(c: HousingConfig) {
  if (!(c.valor > 0) || !(c.entrada >= 0) || c.entrada > c.valor || !(c.prazo >= 1) || !(c.anos > 0)) return null;
  const financed = c.valor - c.entrada;
  const table = loanTable(financed, c.juros, c.prazo, c.sistema);
  const sim = iterate(c, table);
  const end = sim.pontos[sim.pontos.length - 1];
  // primeiro mês a partir do qual comprar fica na frente até o fim do horizonte
  let turnover: number | null = null;
  for (let k = sim.pontos.length - 1; k >= 1 && sim.pontos[k].buy > sim.pontos[k].rentAndInvest; k--) turnover = sim.pontos[k].m;
  // aluguel que empata no fim do horizonte: quanto maior o aluguel, pior para quem aluga
  const difference = (rent: number) => { const p = iterate({ ...c, aluguel: rent }, table).pontos; const u = p[p.length - 1]; return u.rentAndInvest - u.buy; };
  let breakEven: number | null = null;
  if (difference(0) > 0 && difference(c.valor * 0.05) < 0) {
    let lo = 0, hi = c.valor * 0.05;
    for (let k = 0; k < 60; k++) { const middle = (lo + hi) / 2; if (difference(middle) > 0) lo = middle; else hi = middle; }
    breakEven = lo;
  }
  return {
    ...sim, tabela: table, financiado: financed, fim: end, virada: turnover, equilibrio: breakEven,
    totalJuros: table.reduce((s, p) => s + p.interest, 0),
    totalPrestacoes: table.reduce((s, p) => s + p.payment + c.seguros, 0),
    cet: cet(financed, c.tarifas, table.map(p => p.payment + c.seguros)),
    razaoAluguel: c.aluguel / c.valor,
    vencedor: Math.abs(end.buy - end.rentAndInvest) < 0.5 ? "empate" as const : end.buy > end.rentAndInvest ? "comprar" as const : "alugar" as const,
  };
}
