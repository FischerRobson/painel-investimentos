import { test } from "vitest";
import assert from "node:assert/strict";
import * as Motor from "./core";
import type { DailySeries, FixedIncomeProduct, Fundamentals, MarkToMarketConfig, Point } from "./core";

// Accepts the engine's nullable results: null or undefined fails the assertion instead of being compared
const near = (a: number | null | undefined, b: number | null | undefined, tol = 0.01) => {
  assert.ok(a != null && b != null, `${a} ≠ ${b}`);
  assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b} (±${tol})`);
};
// Narrows a value the test expects to exist
function defined<T>(v: T | null | undefined): T {
  assert.ok(v != null);
  return v;
}

test("tabela regressiva do IR", () => {
  assert.equal(Motor.incomeTaxRate(180), 0.225);
  assert.equal(Motor.incomeTaxRate(181), 0.20);
  assert.equal(Motor.incomeTaxRate(360), 0.20);
  assert.equal(Motor.incomeTaxRate(720), 0.175);
  assert.equal(Motor.incomeTaxRate(721), 0.15);
});

test("inflação de equilíbrio: 12% pré × IPCA + 6,5% ≈ 5,16%", () => {
  near(Motor.breakEvenIpca(12, 6.5), 5.164, 0.001);
});

test("no equilíbrio os dois títulos empatam, inclusive depois do IR", () => {
  const eq = Motor.breakEvenIpca(12, 6.5);
  const r = Motor.ipcaVsFixed({ amount: 10000, years: 5, pre: 12, real: 6.5, ipca: eq });
  near(r.pre.gross, r.ipca.gross);
  near(r.pre.net, r.ipca.net);
  assert.equal(r.winner, "empate");
});

test("prefixado 12% por 5 anos: R$ 10.000 viram R$ 17.623 brutos, IR de 15%", () => {
  const r = Motor.ipcaVsFixed({ amount: 10000, years: 5, pre: 12, real: 6.5, ipca: 3 });
  near(r.pre.gross, 17623.42);
  near(r.pre.tax, 7623.42 * 0.15);
  assert.equal(r.winner, "pre");
});

test("inflação acima do equilíbrio favorece o IPCA+", () => {
  const r = Motor.ipcaVsFixed({ amount: 10000, years: 5, pre: 12, real: 6.5, ipca: 6 });
  near(r.ipca.gross, 10000 * (1.06 * 1.065) ** 5);
  assert.equal(r.winner, "ipca");
  assert.ok(r.difference > 0);
});

test("valor real desconta a inflação do período", () => {
  const r = Motor.ipcaVsFixed({ amount: 10000, years: 2, pre: 10, real: 5, ipca: 4 });
  near(r.pre.real, r.pre.net / 1.04 ** 2);
});

test("simulador de aportes: sem rentabilidade, o saldo é a soma dos aportes", () => {
  const s = Motor.simulate({ initial: 1000, contribution: 100, rate: 0, inflation: 0, real: false, target: 2200, income: 0 });
  assert.equal(s.rows[12].balance, 2200);
  assert.equal(s.targetMonth, 12);
  assert.equal(s.incomeMonth, null);
});

test("simulador de aportes: juros compostos mensais equivalentes à taxa anual", () => {
  const s = Motor.simulate({ initial: 1000, contribution: 0, rate: 12, inflation: 4, real: false, target: 0, income: 0 });
  near(s.rows[12].balance, 1120);
  const real = Motor.simulate({ initial: 1000, contribution: 0, rate: 12, inflation: 4, real: true, target: 0, income: 0 });
  near(real.rows[12].balance, 1000 * 1.12 / 1.04);
});

test("IPCA acumulado em 12 meses: 12 meses de 1% dão 12,68%", () => {
  const monthly = Array.from({ length: 14 }, (_, i) => ({ date: `2025-${String(i + 1).padStart(2, "0")}-01`, value: 1 }));
  const out = Motor.trailing12(monthly);
  assert.equal(out.length, 3);
  near(out[0].value, (1.01 ** 12 - 1) * 100, 1e-9);
  assert.equal(out[0].date, "2025-12-01");
});

test("IPCA acumulado em 12 meses: série curta não gera pontos", () => {
  assert.equal(Motor.trailing12([{ date: "2025-01-01", value: 1 }]).length, 0);
});

test("CDI diário para anual em base 252", () => {
  near(Motor.annualCdi(0.050788), ((1.00050788) ** 252 - 1) * 100, 1e-9);
  near(Motor.annualCdi(0), 0);
});

test("juro real: Selic 15% com IPCA 5% dá 9,52% reais", () => {
  near(Motor.realRate(15, 5), (1.15 / 1.05 - 1) * 100, 1e-9);
  near(Motor.realRate(10, 10), 0, 1e-9);
});

const products: FixedIncomeProduct[] = [
  { nome: "Pre 12", tipo: "Tesouro Prefixado", idx: "pre", taxa: 12, isento: false, anosVenc: 5 },
  { nome: "IPCA+ 6", tipo: "Tesouro IPCA+", idx: "ipca", taxa: 6, isento: false, anosVenc: 5 },
  { nome: "CDB 110", tipo: "CDB", idx: "cdi", taxa: 110, isento: false, anosVenc: 5 },
  { nome: "LCI 90", tipo: "LCI", idx: "cdi", taxa: 90, isento: true, anosVenc: 5 },
];

test("comparador: prefixado bate com a conta direta e IR de 15% em 5 anos", () => {
  const [pre] = Motor.compareFixedIncome({ amount: 10000, years: 5, selic: 10, ipca: 4, products: [products[0]] });
  near(pre.gross, 10000 * 1.12 ** 5, 0.01);
  near(pre.tax, (defined(pre.gross) - 10000) * 0.15, 0.01);
  near(pre.net, defined(pre.gross) - defined(pre.tax), 0.01);
  assert.equal(pre.status, "ok");
});

test("comparador: CDB a 110% do CDI usa CDI = Selic − 0,10 p.p.", () => {
  const [cdb] = Motor.compareFixedIncome({ amount: 10000, years: 5, selic: 10, ipca: 4, products: [products[2]] });
  near(cdb.gross, 10000 * (1 + 0.099 * 1.10) ** 5, 0.01);
});

test("comparador: LCI é isenta de IR", () => {
  const [lci] = Motor.compareFixedIncome({ amount: 10000, years: 5, selic: 10, ipca: 4, products: [products[3]] });
  assert.equal(lci.tax, 0);
  assert.equal(lci.net, lci.gross);
});

test("comparador: IPCA+ depende da inflação do cenário, o prefixado não", () => {
  const a = Motor.compareFixedIncome({ amount: 10000, years: 5, selic: 10, ipca: 3, products })[1];
  const b = Motor.compareFixedIncome({ amount: 10000, years: 5, selic: 10, ipca: 8, products })[1];
  assert.ok(defined(b.gross) > defined(a.gross));
  const pa = Motor.compareFixedIncome({ amount: 10000, years: 5, selic: 10, ipca: 3, products })[0];
  const pb = Motor.compareFixedIncome({ amount: 10000, years: 5, selic: 10, ipca: 8, products })[0];
  assert.equal(pa.gross, pb.gross);
});

test("comparador: vencimento depois do prazo não é comparável; antes reaplica no CDI", () => {
  const long = { ...products[0], anosVenc: 10 };
  const short = { ...products[0], anosVenc: 2 };
  const [l, c] = Motor.compareFixedIncome({ amount: 10000, years: 5, selic: 10, ipca: 4, products: [long, short] });
  assert.equal(l.status, "depois");
  assert.equal(l.net, null);
  assert.equal(c.status, "antes");
  near(c.gross, 10000 * 1.12 ** 2 * 1.099 ** 3, 0.01); // reinvested at 100% of CDI (Selic − 0.10)
});

test("cenário Focus: média do prazo e o último ano vale para os seguintes", () => {
  const focus = [
    { indicador: "Selic", ano: "2026", mediana: 14, minimo: 13, maximo: 15 },
    { indicador: "Selic", ano: "2027", mediana: 12, minimo: 10, maximo: 14 },
    { indicador: "IPCA", ano: "2026", mediana: 5, minimo: 4, maximo: 6 },
    { indicador: "IPCA", ano: "2027", mediana: 4, minimo: 3, maximo: 7 },
  ];
  const base = Motor.focusScenario(focus, 2026, 2, "base");
  near(base.selic, 13, 1e-9);
  near(base.ipca, 4.5, 1e-9);
  const long = Motor.focusScenario(focus, 2026, 4, "base");
  near(long.selic, (14 + 12 + 12 + 12) / 4, 1e-9);
  assert.equal(Motor.focusScenario(focus, 2026, 2, "juros-caem").selic, 11.5);
  assert.equal(Motor.focusScenario(focus, 2026, 2, "juros-sobem").selic, 14.5);
  assert.equal(Motor.focusScenario(focus, 2026, 2, "inflacao-sobe").ipca, 6.5);
});

// ---------- Mark to market ----------
const mtm = (cfg: MarkToMarketConfig) => defined(Motor.markToMarket(cfg));
const base: Omit<MarkToMarketConfig, "buyUnitPrice" | "contractRate" | "marketRate"> = { quantity: 1, purchaseDate: "2025-01-02", analysisDate: "2026-01-02", maturityDate: "2030-01-01", cdiRate: 12, reinvestPct: 100 };

test("dias úteis e corridos", () => {
  assert.equal(Motor.businessDays("2026-11-13", "2026-11-20"), 5); // Fri 13 (excl.) to Fri 20
  assert.equal(Motor.calendarDaysBetween("2026-01-01", "2026-01-31"), 30);
});

test("prefixado: sem mudança de taxa, o preço de mercado é o valor na curva", () => {
  const r = mtm({ ...base, buyUnitPrice: 900, contractRate: 12, marketRate: 12 });
  near(r.marketUnitPrice, r.theoreticalUnitPrice, 1e-9);
  near(r.theoreticalUnitPrice, 900 * 1.12 ** (Motor.businessDays(base.purchaseDate, base.analysisDate) / 252), 1e-6);
});

test("prefixado: taxa de mercado sobe, preço cai; desce, preço sobe", () => {
  const rises = mtm({ ...base, buyUnitPrice: 900, contractRate: 12, marketRate: 13 });
  const falls = mtm({ ...base, buyUnitPrice: 900, contractRate: 12, marketRate: 11 });
  assert.ok(rises.marketUnitPrice < rises.theoreticalUnitPrice);
  assert.ok(falls.marketUnitPrice > falls.theoreticalUnitPrice);
});

test("prefixado comprado a PU de vencimento: valor de vencimento é o face de 1.000", () => {
  const du = Motor.businessDays("2025-01-02", "2030-01-01");
  const buyUnitPrice = 1000 / 1.12 ** (du / 252);
  const r = mtm({ ...base, maturityDate: "2030-01-01", buyUnitPrice, contractRate: 12, marketRate: 12 });
  near(r.maturityUnitPrice, 1000, 1e-6);
});

test("IPCA+: correção pelo IPCA entra no valor na curva e no vencimento", () => {
  const r = mtm({ ...base, buyUnitPrice: 1000, contractRate: 6, marketRate: 6, accrualToday: 1.05, accrualAtMaturity: 1.20 });
  near(r.theoreticalUnitPrice, 1000 * 1.05 * 1.06 ** (Motor.businessDays(base.purchaseDate, base.analysisDate) / 252), 1e-6);
  near(r.maturityUnitPrice, 1000 * 1.06 ** (Motor.businessDays(base.purchaseDate, base.maturityDate) / 252) * 1.20, 1e-6);
});

test("IR da venda: lucro tributado pela alíquota do tempo de compra até hoje", () => {
  const r = mtm({ ...base, buyUnitPrice: 900, contractRate: 12, marketRate: 12 });
  const profit = r.marketValue - 900;
  near(r.saleTax, profit * 0.175, 1e-6); // 365 calendar days: 17.5% bracket (361 to 720 days)
  near(r.netSale, r.marketValue - r.saleTax, 1e-9);
});

test("sem prejuízo fiscal: prejuízo na venda não gera IR", () => {
  const r = mtm({ ...base, buyUnitPrice: 900, contractRate: 12, marketRate: 20 });
  assert.equal(r.saleTax, 0);
});

test("data de análise depois do vencimento não é calculada", () => {
  assert.equal(Motor.markToMarket({ ...base, analysisDate: "2031-01-01", buyUnitPrice: 900, contractRate: 12, marketRate: 12 }), null);
});

test("fator de IPCA: meses realizados e projeção para os demais", () => {
  const monthly = [{ date: "2025-01-01", value: 1 }, { date: "2025-02-01", value: 2 }];
  const f = Motor.ipcaPeriodFactor(monthly, "2025-01-15", "2025-04-01", 12);
  // Jan (1%) and Feb (2%) actual; Mar projected at 12% p.a. (≈ 0.949% in the month)
  near(f, 1.01 * 1.02 * 1.12 ** (1 / 12), 1e-9);
  near(Motor.ipcaPeriodFactor([], "2025-01-01", "2026-01-01", 10), 1.10, 1e-9);
});

// ---------- Stock and FII analyzer ----------
const stock = (o: Fundamentals): Fundamentals => o;
const fii = (o: Fundamentals): Fundamentals => o;
const criterion = (r: { criteria: { id: string; score: number | null }[] }, id: string) => defined(r.criteria.find(c => c.id === id));

test("nota linear: interpola entre zero e cem nos dois sentidos e limita entre 0 e 100", () => {
  assert.equal(Motor.linearScore(0.10, 0, 0.20), 50);
  assert.equal(Motor.linearScore(8, 25, 8), 100);      // low P/E is good
  assert.equal(Motor.linearScore(25, 25, 8), 0);
  assert.equal(Motor.linearScore(99, 0, 0.2), 100);
  assert.equal(Motor.linearScore(-5, 0, 0.2), 0);
});

test("ação com dados completos: cobertura total e nota dentro de 0–100", () => {
  // PETR4 as it came from Fundamentus
  const r = Motor.analyzeStock(stock({ pl: 4.04, pvp: 1.12, dy: 0.0829, roe: 0.2782, roic: 0.2141, margemLiq: 0.2385, evEbitda: 2.47, divLiqPatrim: 0.59, crescRec5a: -0.0175, liquidez: 2664320000 }));
  near(r.coverage, 1, 1e-9);
  const score = defined(r.score);
  assert.ok(score >= 0 && score <= 100);
  assert.equal(r.criteria.length, 9);
});

test("banco: zeros do Fundamentus (EV/EBITDA, ROIC, margem, dívida) saem da média e a cobertura cai", () => {
  // ITUB4: no net debt, EV/EBITDA, ROIC and margin in the Fundamentus format
  const r = Motor.analyzeStock(stock({ pl: 9.64, pvp: 2.06, dy: 0.0762, roe: 0.2137, roic: 0, margemLiq: 0, evEbitda: 0, divLiqPatrim: 0, crescRec5a: 0.0359, liquidez: 1635970000 }));
  const used = r.criteria.filter(c => c.score != null).map(c => c.id);
  assert.deepEqual(used, ["pl", "pvp", "roe", "cresc", "dy"]);
  near(r.coverage, 0.61, 1e-9);
});

test("ação com prejuízo: P/L negativo vale nota 0 e gera alerta", () => {
  const r = Motor.analyzeStock(stock({ pl: -3, pvp: 0.8, dy: 0.02, roe: -0.1, liquidez: 5000000 }));
  assert.equal(criterion(r, "pl").score, 0);
  assert.ok(r.alerts.some(a => a.includes("Prejuízo")));
});

test("dívida líquida negativa (caixa líquido) é a melhor nota; P/VP negativo é a pior", () => {
  const r = Motor.analyzeStock(stock({ divLiqPatrim: -1, pvp: -0.5 }));
  assert.equal(criterion(r, "divida").score, 100);
  assert.equal(criterion(r, "pvp").score, 0);
});

test("faixas da nota: tudo no melhor dá alta, tudo no pior dá baixa", () => {
  const best = Motor.analyzeStock(stock({ pl: 5, pvp: 0.5, evEbitda: 4, roe: 0.3, roic: 0.2, margemLiq: 0.3, divLiqPatrim: -1, crescRec5a: 0.2, dy: 0.12 }));
  assert.equal(best.score, 100);
  assert.equal(best.band, "alta");
  const worst = Motor.analyzeStock(stock({ pl: 30, pvp: 5, evEbitda: 20, roe: -0.1, roic: -0.1, margemLiq: -0.1, divLiqPatrim: 5, crescRec5a: -0.2, dy: 0.001 }));
  assert.equal(worst.score, 0);
  assert.equal(worst.band, "baixa");
});

test("tipo de FII pelo segmento: tijolo x papel, fundos de fundos e híbridos", () => {
  assert.equal(Motor.fiiType("Logística"), "tijolo");
  assert.equal(Motor.fiiType("Multicategoria"), "tijolo");
  assert.equal(Motor.fiiType("Papel"), "papel");
  assert.equal(Motor.fiiType("Títulos e Val. Mob."), "papel");
  assert.equal(Motor.fiiType("Fundo de Fundos"), "papel");
  assert.equal(Motor.fiiType("Híbrido"), "tijolo"); // hybrid with properties (e.g. KNRI11) has vacancy to measure
  assert.equal(Motor.fiiType(null), "tijolo");
});

test("FII de papel não é avaliado por vacância nem cap rate", () => {
  const r = Motor.analyzeFii(fii({ segmento: "Papel", dy: 0.12, pvp: 0.9, ffoYield: 0.12, liquidez: 3000000, vacancia: 0, capRate: 0 }));
  assert.equal(r.typeLabel, "Papel / fundo de fundos");
  assert.deepEqual(r.criteria.map(c => c.id), ["dy", "pvp", "ffo", "liq"]);
  near(r.coverage, 1, 1e-9);
});

test("FII de tijolo usa vacância e cap rate; vacância zero (sem dado) fica de fora", () => {
  const r = Motor.analyzeFii(fii({ segmento: "Logística", dy: 0.1361, pvp: 0.94, ffoYield: 0.1019, liquidez: 28518200, vacancia: 0, capRate: 0, imoveis: 18 }));
  assert.equal(r.typeLabel, "Tijolo");
  assert.equal(criterion(r, "vacancia").score, null);   // listed as "no data", out of the average
  assert.equal(criterion(r, "capRate").score, null);
  assert.notEqual(criterion(r, "imoveis").score, null);
  near(r.coverage, 0.75, 1e-9);   // no vacancy (15) and cap rate (10) out of 100
});

test("FII com vacância alta e dividendo acima do FFO gera alertas", () => {
  const r = Motor.analyzeFii(fii({ segmento: "Lajes Corporativas", dy: 0.12, pvp: 0.8, ffoYield: 0.08, liquidez: 500000, vacancia: 0.3, capRate: 0.09, imoveis: 4 }));
  assert.ok(r.alerts.some(a => a.includes("Vacância alta")));
  assert.ok(r.alerts.some(a => a.includes("passa do FFO")));
  assert.ok(r.alerts.some(a => a.includes("Liquidez baixa")));
});

test("aporte mensal: sem juro, o aporte é alvo ÷ meses", () => {
  near(Motor.monthlyContribution({ target: 12000, months: 12, annualRate: 0 }), 1000, 1e-9);
  near(Motor.monthlyContribution({ target: 12000, current: 2000, months: 10, annualRate: 0 }), 1000, 1e-9);
});

test("aporte mensal: com juro, o aporte acumulado chega no alvo", () => {
  const contribution = defined(Motor.monthlyContribution({ target: 100000, current: 5000, months: 60, annualRate: 12 }));
  // checked by a month-by-month simulation
  const r = Math.pow(1.12, 1 / 12) - 1;
  let balance = 5000;
  for (let m = 0; m < 60; m++) balance = balance * (1 + r) + contribution;
  near(balance, 100000, 0.01);
});

test("aporte mensal: patrimônio atual que já basta dá zero; prazo inválido dá null", () => {
  assert.equal(Motor.monthlyContribution({ target: 10000, current: 20000, months: 12, annualRate: 10 }), 0);
  assert.equal(Motor.monthlyContribution({ target: 10000, months: 0, annualRate: 10 }), null);
});

test("meses até a meta: inverso do aporte mensal", () => {
  const contribution = defined(Motor.monthlyContribution({ target: 100000, current: 5000, months: 60, annualRate: 12 }));
  near(Motor.monthsToTarget({ target: 100000, current: 5000, contribution, annualRate: 12 }), 60, 1e-6);
  near(Motor.monthsToTarget({ target: 12000, contribution: 1000, annualRate: 0 }), 12, 1e-9);
});

test("meses até a meta: sem aporte e sem patrimônio nunca chega; já atingido dá zero", () => {
  assert.equal(Motor.monthsToTarget({ target: 1000, current: 0, contribution: 0, annualRate: 10 }), null);
  assert.equal(Motor.monthsToTarget({ target: 1000, current: 2000, contribution: 0, annualRate: 10 }), 0);
});

// ---------- Existing investment ----------
test("valor atual de prefixado: aplicado × (1 + taxa)^(dias ÷ 365)", () => {
  const r = Motor.fixedIncomeCurrentValue({ invested: 10000, idx: "pre", rate: 12, date: "2025-01-01", today: "2026-01-01" });
  near(r.value, 11200, 1e-6);
});

test("valor atual de CDI: rende o % do CDI de cada dia da série", () => {
  const series: DailySeries = [["2025-01-02", 0.04], ["2025-01-03", 0.04], ["2025-01-06", 0.04], ["2025-01-10", 0.5]];
  const r = Motor.fixedIncomeCurrentValue({ invested: 1000, idx: "cdi", rate: 100, date: "2025-01-02", today: "2025-01-07", cdiSeries: series });
  // three days at 0.04% (Jan 10 is after today and stays out)
  near(r.value, 1000 * Math.pow(1.0004, 3), 1e-6);
  assert.equal(r.coverage, true);
});

test("valor atual de CDI sem a série desde a aplicação: sinaliza cobertura incompleta", () => {
  const series: DailySeries = [["2025-03-03", 0.04]];
  const r = Motor.fixedIncomeCurrentValue({ invested: 1000, idx: "cdi", rate: 100, date: "2025-01-02", today: "2025-04-01", cdiSeries: series });
  assert.equal(r.coverage, false);
});

test("valor atual de IPCA+: IPCA dos meses realizados × juro real", () => {
  const monthly: Point[] = [];
  for (let m = 1; m <= 12; m++) monthly.push({ date: `2025-${String(m).padStart(2, "0")}-01`, value: 1 });
  const r = Motor.fixedIncomeCurrentValue({ invested: 10000, idx: "ipca", rate: 6, date: "2025-01-01", today: "2026-01-01", monthlyIpca: monthly });
  near(r.value, 10000 * Math.pow(1.01, 12) * 1.06, 1e-6);
});

test("comparador: investimento que já existe paga IR pelo prazo total desde a aplicação", () => {
  // current value 11,200 (invested 10,000), 1 year left; whole term of 1,000 days → 15% rate
  const [r] = Motor.compareFixedIncome({ amount: 11200, years: 1, selic: 10, ipca: 4, products: [
    { id: 1, idx: "pre", taxa: 12, anosVenc: 1, isento: false, irBase: 10000, irDias: 1000 }] });
  near(r.gross, 12544, 1e-6);
  near(r.tax, (12544 - 10000) * 0.15, 1e-6);
  near(r.net, 12544 - (12544 - 10000) * 0.15, 1e-6);
});

// ---------- AUVP rules (AUVP Escola material) ----------
test("AUVP M7: R$ 200 mil + R$ 1.250/mês por 28 anos a 8% real chegam a R$ 3.207.211,51", () => {
  const s = Motor.simulate({ initial: 200000, contribution: 1250, rate: 8, inflation: 0, real: false });
  near(s.rows[28 * 12].balance, 3207211.51, 0.01);
});

test("AUVP M2: R$ 1 milhão a 8% ao ano rende R$ 6.434 no primeiro mês", () => {
  const s = Motor.simulate({ initial: 1000000, contribution: 0, rate: 8, inflation: 0, real: false });
  near(s.rows[1].balance - 1000000, 6434, 0.5);
});

test("simulador: renda possível desconta a margem de 25% dos juros do mês", () => {
  const r = Math.pow(1.12, 1 / 12) - 1;
  const base = { initial: 100000, contribution: 0, rate: 12, inflation: 0, real: false };
  assert.equal(Motor.simulate({ ...base, income: 100000 * r * 0.75 }).incomeMonth, 1);
  assert.ok(defined(Motor.simulate({ ...base, income: 100000 * r }).incomeMonth) > 1);
  assert.equal(Motor.simulate({ ...base, income: 100000 * r, incomeMargin: 0 }).incomeMonth, 1);
});

test("premissa de 8% reais: taxa nominal pela equação de Fisher", () => {
  near(Motor.nominalFromReal(8, 4), (1.08 * 1.04 - 1) * 100, 1e-9);
  assert.equal(Motor.REAL_RATE_ASSUMPTION, 8);
});

test("AUVP M3: Selic 13% e CDB de 108% do CDI rendem 13,932% ao ano", () => {
  const [cdb] = Motor.compareFixedIncome({ amount: 10000, years: 1, selic: 13, ipca: 4, products: [{ ...products[2], taxa: 108, anosVenc: 1 }] });
  near(cdb.gross, 11393.2, 0.01);
  near(Motor.cdiFromSelic(13), 12.9, 1e-9);
});

test("comparador: Tesouro Selic rende a Selic cheia, não o CDI", () => {
  const ts: FixedIncomeProduct = { nome: "TS", tipo: "Tesouro Selic", idx: "cdi", taxa: 100, isento: false, anosVenc: 1, selic: true };
  const [r] = Motor.compareFixedIncome({ amount: 10000, years: 1, selic: 10, ipca: 4, products: [ts] });
  near(r.gross, 11000, 0.01);
});

test("marcação: parte do ganho até o vencimento que a venda de hoje já entrega", () => {
  const na = mtm({ ...base, buyUnitPrice: 900, contractRate: 12, marketRate: 12 });
  const earned = defined(na.earnedShare);
  assert.ok(earned > 0 && earned < 1);
  const fell = mtm({ ...base, buyUnitPrice: 900, contractRate: 12, marketRate: 6 });
  assert.ok(defined(fell.earnedShare) > earned); // market rate falls, price rises, more is anticipated
});

test("nota por faixa: zero fora, sobe até a faixa ideal, cai depois dela", () => {
  assert.equal(Motor.bandScore(0.3, 0.5, 0.8, 1.0, 1.3), 0);
  assert.equal(Motor.bandScore(0.65, 0.5, 0.8, 1.0, 1.3), 50);
  assert.equal(Motor.bandScore(0.9, 0.5, 0.8, 1.0, 1.3), 100);
  near(Motor.bandScore(1.15, 0.5, 0.8, 1.0, 1.3), 50, 1e-9);
  assert.equal(Motor.bandScore(1.5, 0.5, 0.8, 1.0, 1.3), 0);
});

test("FII armadilha (perfil do HCTR11): P/VP 0,09 e DY 33% não ganham nota; viram alertas", () => {
  const r = Motor.analyzeFii(fii({ segmento: "Multicategoria", imoveis: 0, vacancia: 0, capRate: 0, dy: 0.3324, ffoYield: 0.3653, pvp: 0.09, liquidez: 3000000 }),
    { name: "Fundo de Investimento Imobiliario Hectare CE" });
  assert.equal(r.typeLabel, "Papel / fundo de fundos");
  assert.equal(criterion(r, "pvp").score, 0);
  assert.equal(criterion(r, "dy").score, 0);
  assert.ok(r.alerts.some(a => a.includes("muito alto")));
  assert.ok(r.alerts.some(a => a.includes("muito baixo")));
});

test("FII sólido (perfil do KNRI11): híbrido com imóveis é tijolo e tem nota alta", () => {
  const r = Motor.analyzeFii(fii({ segmento: "Multicategoria", imoveis: 17, vacancia: 0.0007, capRate: 0.0834, dy: 0.0898, ffoYield: 0.0743, pvp: 0.9, liquidez: 5000000 }),
    { name: "Kinea Renda Imobiliaria" });
  assert.equal(r.typeLabel, "Tijolo");
  assert.ok(defined(r.score) >= 70, `nota ${r.score}`);
});

test("FII de papel reconhecido pelo nome ou por não ter imóveis, mesmo com segmento genérico", () => {
  assert.equal(Motor.fiiType("Multicategoria", { properties: 0 }), "papel");
  assert.equal(Motor.fiiType("Outros", { name: "Capitania Securities II" }), "papel");
  assert.equal(Motor.fiiType("Multicategoria", { name: "Merito Recebiveis Imobiliarios", properties: 3 }), "papel");
  assert.equal(Motor.fiiType("Logística", { properties: 18 }), "tijolo");
});

test("FII monoativo gera alerta", () => {
  const r = Motor.analyzeFii(fii({ segmento: "Lajes Corporativas", imoveis: 1, dy: 0.09, pvp: 0.9, liquidez: 3000000 }));
  assert.ok(r.alerts.some(a => a.includes("Monoativo")));
});

test("AUVP M4.2: número mágico do KNRI11 (cota de R$ 144 pagando R$ 1/mês) é 144 cotas", () => {
  const m = defined(Motor.magicNumber(12 / 144, 144));
  assert.equal(m.shares, 144);
  near(m.investment, 144 * 144, 1e-6);
  assert.equal(Motor.magicNumber(0, 100), null);
});

test("preço justo de Graham: √(22,5 × LPA × VPA)", () => {
  const g = defined(Motor.grahamPrice(10, 5, 1)); // EPS 2, BVPS 10
  near(g.fairPrice, Math.sqrt(22.5 * 2 * 10), 1e-9);
  near(g.upside, Math.sqrt(450) / 10 - 1, 1e-9);
  assert.equal(Motor.grahamPrice(10, -3, 1), null);
});

test("preço-teto de Bazin: dividendos de 12 meses ÷ 6%", () => {
  const b = defined(Motor.bazinPrice(10, 0.09));
  near(b.ceilingPrice, 15, 1e-9);
  near(b.upside, 0.5, 1e-9);
});

test("setor perene x cíclico, com a indústria separando elétricas de petróleo", () => {
  const t = (s: string, i: string) => Motor.classifySector(s, i).type;
  assert.equal(t("Energia", "Petróleo e Gás Integrado"), "ciclico");
  assert.equal(t("Energia", "Energia Elétrica"), "perene");
  assert.equal(t("Serviços Financeiros", "Bancos Diversificados"), "perene");
  assert.equal(t("Materiais Básicos", "Mineração de Minerais Metálicos"), "perene");
  assert.equal(t("Saneamento", "Água e Saneamento"), "perene");
  assert.equal(t("Consumo Não Cíclico", "Medicamentos e Outros Produtos"), "perene");
  assert.equal(t("Consumo Cíclico", "Varejo Especializado"), "ciclico");
  assert.equal(t("Telecomunicações", "Telecomunicações"), "atencao");
  assert.equal(t("Consumo Não Cíclico", "Cervejas e Refrigerantes"), "neutro");
  assert.equal(t("Bens Industriais", "Máquinas e Equipamentos"), "neutro");
});

test("comparação no setor: melhor indicador entre empresas do mesmo setor, ignorando zeros", () => {
  const items = [
    { ticker: "BBAS3", sector: "Serviços Financeiros", fund: { pl: 4.9, pvp: 0.8, dy: 0.095, roe: 0.17, margemLiq: 0.107, divLiqPatrim: 0 } },
    { ticker: "ITUB4", sector: "Serviços Financeiros", fund: { pl: 9.6, pvp: 2.06, dy: 0.076, roe: 0.21, margemLiq: 0.126, divLiqPatrim: 0 } },
    { ticker: "VALE3", sector: "Materiais Básicos", fund: { pl: 7, pvp: 1.5, dy: 0.08 } },
  ];
  const [g] = Motor.compareSector(items);
  assert.equal(Motor.compareSector(items).length, 1);
  assert.deepEqual(g.tickers, ["BBAS3", "ITUB4"]);
  assert.deepEqual(g.best.pl, ["BBAS3"]);
  assert.deepEqual(g.best.roe, ["ITUB4"]);
  assert.deepEqual(g.best.margem, ["ITUB4"]);
  assert.equal(g.best.divida, undefined); // banks: net debt does not apply (zero = no data)
});
