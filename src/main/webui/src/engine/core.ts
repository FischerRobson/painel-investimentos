export type Point = { date: string; value: number };
/** Série diária do BCB: [data "YYYY-MM-DD", valor]. */
export type DailySeries = [string, number][];

// Tabela regressiva do IR da renda fixa, por dias corridos desde a aplicação
export const incomeTaxRate = (days: number): number => days <= 180 ? 0.225 : days <= 360 ? 0.20 : days <= 720 ? 0.175 : 0.15;

// Simulador de aportes
// Aporte no fim de cada mês, rentabilidade constante, sem IR. Até 50 anos.
// real = true desconta a inflação (valores em reais de hoje).
// Renda possível = juros do mês menos uma margem de segurança (padrão 25%, para impostos e reinvestimento),
// como na regra do AUVP (Módulo 2: "olhe os juros do último mês e subtraia 25%").
export const INCOME_MARGIN = 0.25;
export type SimulateCfg = {
  inicial: number; aporte: number; taxa: number; inflacao: number; real?: boolean;
  meta?: number | null; renda?: number | null; margemRenda?: number;
};
export type SimulateRow = { m: number; balance: number; contributed: number };
export function simulate(cfg: SimulateCfg) {
  const margin = cfg.margemRenda ?? INCOME_MARGIN;
  const nominal = Math.pow(1 + cfg.taxa / 100, 1 / 12) - 1;
  const r = cfg.real ? Math.pow((1 + cfg.taxa / 100) / (1 + cfg.inflacao / 100), 1 / 12) - 1 : nominal;
  let balance = cfg.inicial, contributed = cfg.inicial;
  let targetMonth: number | null = null, incomeMonth: number | null = null;
  const rows: SimulateRow[] = [{ m: 0, balance, contributed }];
  for (let m = 1; m <= 600; m++) {
    balance = balance * (1 + r) + cfg.aporte;
    contributed += cfg.aporte;
    rows.push({ m, balance, contributed });
    if (targetMonth == null && cfg.meta && balance >= cfg.meta) targetMonth = m;
    if (incomeMonth == null && cfg.renda && balance * r * (1 - margin) >= cfg.renda) incomeMonth = m;
  }
  return { rows, r, mMeta: targetMonth, mRenda: incomeMonth, margem: margin };
}
// Taxa nominal (% a.a.) que entrega `real` % acima da inflação (Fisher). Premissa do AUVP: 8% reais no longo prazo.
export const REAL_RATE_ASSUMPTION = 8;
export const nominalFromReal = (real: number, inflation: number): number => ((1 + real / 100) * (1 + inflation / 100) - 1) * 100;

// IPCA+ × Prefixado
// Taxas em % a.a. Equação de Fisher: (1 + pré) = (1 + IPCA) × (1 + juro real).
// A inflação de equilíbrio é a média geométrica anual do IPCA que faz os dois renderem o mesmo.
export const breakEvenIpca = (pre: number, real: number): number => ((1 + pre / 100) / (1 + real / 100) - 1) * 100;
export const fixedRateFactor = (pre: number, years: number): number => Math.pow(1 + pre / 100, years);
export const ipcaFactor = (real: number, ipca: number, years: number): number => Math.pow((1 + ipca / 100) * (1 + real / 100), years);

export type Redemption = { gross: number; tax: number; net: number; real: number };
function redemption(amount: number, factor: number, years: number, ipca: number): Redemption {
  const gross = amount * factor;
  const taxAmount = Math.max(0, gross - amount) * incomeTaxRate(Math.round(years * 365));
  const netValue = gross - taxAmount;
  return { gross, tax: taxAmount, net: netValue, real: netValue / Math.pow(1 + ipca / 100, years) };
}

export type Winner = "empate" | "ipca" | "pre";
export function ipcaVsFixed({ valor: amount, anos: years, pre, real, ipca }: { valor: number; anos: number; pre: number; real: number; ipca: number }) {
  const p = redemption(amount, fixedRateFactor(pre, years), years, ipca);
  const i = redemption(amount, ipcaFactor(real, ipca, years), years, ipca);
  const diff = i.net - p.net;
  const winner: Winner = Math.abs(diff) < 0.005 ? "empate" : diff > 0 ? "ipca" : "pre";
  return { pre: p, ipca: i, dif: diff, vencedor: winner, equilibrio: breakEvenIpca(pre, real) };
}

export function trailing12(monthly: Point[]): Point[] {
  const out: Point[] = [];
  for (let i = 11; i < monthly.length; i++) {
    const factor = monthly.slice(i - 11, i + 1).reduce((a, p) => a * (1 + p.value / 100), 1);
    out.push({ date: monthly[i].date, value: (factor - 1) * 100 });
  }
  return out;
}
// CDI diário (% ao dia útil) para taxa anual equivalente em base 252 dias úteis (%).
export const annualCdi = (daily: number): number => (Math.pow(1 + daily / 100, 252) - 1) * 100;
// Juro real ex-post: taxa nominal (Selic) descontada do IPCA acumulado em 12 meses (%).
export const realRate = (nominal: number, inflation: number): number => ((1 + nominal / 100) / (1 + inflation / 100) - 1) * 100;

// Comparador de renda fixa
// Taxas do cenário em % a.a., médias do período. CDI = Selic − 0,10 p.p. (AUVP, Módulo 3: "o CDI rende 0,10% abaixo da Selic";
// exemplo: Selic 13% e CDB de 108% do CDI = 12,90% × 1,08 = 13,932%). O Tesouro Selic (p.selic) rende a própria Selic.
// Estimativa: IR pela tabela regressiva com o prazo total da comparação; vencimento antes do prazo é reaplicado no CDI.
export const SPREAD_CDI = 0.10;
export const cdiFromSelic = (selic: number): number => selic - SPREAD_CDI;
export type IndexType = "cdi" | "pre" | "ipca";
export type FixedIncomeProduct = {
  nome?: string; tipo?: string; idx: IndexType; taxa: number; isento?: boolean; anosVenc: number; selic?: boolean;
  /** Investimento que já existe: base do IR (valor aplicado) e dias desde a aplicação até o fim do prazo. */
  irBase?: number | null; irDias?: number;
  [extra: string]: unknown;
};
export type StatusRF = "ok" | "antes" | "depois";
export type FixedIncomeResult<P extends FixedIncomeProduct> = P & {
  status: StatusRF; bruto: number | null; ir: number | null; liquido: number | null; real: number | null;
};
export function compareFixedIncome<P extends FixedIncomeProduct>({ valor: amount, anos: years, selic, ipca, produtos: products }:
  { valor: number; anos: number; selic: number; ipca: number; produtos: P[] }): FixedIncomeResult<P>[] {
  const cdi = cdiFromSelic(selic);
  return products.map(p => {
    const m = Math.min(p.anosVenc, years);
    const base = p.selic ? selic : cdi;
    const factor = p.idx === "cdi" ? Math.pow(1 + (base / 100) * (p.taxa / 100), m)
      : p.idx === "pre" ? fixedRateFactor(p.taxa, m)
      : ipcaFactor(p.taxa, ipca, m);
    let gross = amount * factor;
    if (p.anosVenc < years) gross *= Math.pow(1 + cdi / 100, years - p.anosVenc); // reaplica a 100% do CDI após o vencimento
    const status: StatusRF = p.anosVenc > years ? "depois" : p.anosVenc < years ? "antes" : "ok";
    if (status === "depois") return { ...p, status, bruto: null, ir: null, liquido: null, real: null };
    // Investimento que já existe: o IR incide sobre o ganho desde a aplicação, com a alíquota do prazo total (irDias).
    const taxAmount = p.isento ? 0 : p.irBase != null ? Math.max(0, gross - p.irBase) * incomeTaxRate(p.irDias ?? NaN) /* sem irDias o JS antigo caía em 15% */
      : Math.max(0, gross - amount) * incomeTaxRate(Math.round(years * 365));
    const netValue = gross - taxAmount;
    return { ...p, status, bruto: gross, ir: taxAmount, liquido: netValue, real: netValue / Math.pow(1 + ipca / 100, years) };
  });
}

export type FocusRow = { indicador: string; ano: string | number; mediana: number; minimo: number; maximo: number };
export type ScenarioMode = "base" | "juros-caem" | "juros-sobem" | "inflacao-sobe";
// Taxas de um cenário a partir do Boletim Focus: média dos anos do prazo (o último ano vale para os seguintes).
// modo: "base" (medianas), "juros-caem" (Selic no mínimo), "juros-sobem" (Selic no máximo), "inflacao-sobe" (IPCA no máximo).
export function focusScenario(focus: FocusRow[], startYear: number, years: number, mode: ScenarioMode) {
  type FocusField = "mediana" | "minimo" | "maximo";
  const at = (ind: string, year: number, field: FocusField) => {
    const rows = focus.filter(f => f.indicador === ind);
    const target = rows.filter(f => Number(f.ano) <= year).sort((a, b) => Number(b.ano) - Number(a.ano))[0]
      || rows.sort((a, b) => Number(a.ano) - Number(b.ano))[0];
    return target ? target[field] : null;
  };
  const termYears = Array.from({ length: Math.max(1, Math.ceil(years)) }, (_, k) => startYear + k);
  const average = (ind: string, field: FocusField) => {
    const v = termYears.map(a => at(ind, a, field)).filter((x): x is number => x != null);
    return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null;
  };
  const selicField: FocusField = mode === "juros-caem" ? "minimo" : mode === "juros-sobem" ? "maximo" : "mediana";
  const ipcaField: FocusField = mode === "inflacao-sobe" ? "maximo" : "mediana";
  return { selic: average("Selic", selicField), ipca: average("IPCA", ipcaField) };
}

// Marcação a mercado (Tesouro Prefixado e IPCA+)
// Datas "YYYY-MM-DD". Dias úteis = seg a sex, sem feriados (aproximação da convenção de 252 dias úteis).
const DAY_MS = 86400000;
const localTime = (d: string) => new Date(d + "T12:00:00").getTime();
export const calendarDaysBetween = (a: string, b: string): number => Math.round((localTime(b) - localTime(a)) / DAY_MS);
export function businessDays(a: string, b: string): number {
  let n = 0;
  for (let t = localTime(a) + DAY_MS; t <= localTime(b); t += DAY_MS) {
    const w = new Date(t).getDay();
    if (w !== 0 && w !== 6) n++;
  }
  return n;
}
// Inflação acumulada de inicio até fim (mês a mês). Meses sem IPCA divulgado usam ipcaProj.
// O VNA do IPCA+ reflete o IPCA com defasagem; aqui usamos o mês da data.
export function ipcaPeriodFactor(monthly: Point[], start: string, end: string, projectedIpca: number): number {
  const lookup = new Map(monthly.map(p => [p.date.slice(0, 7), p.value]));
  let [y, m] = start.slice(0, 7).split("-").map(Number);
  const [fy, fm] = end.slice(0, 7).split("-").map(Number);
  let f = 1;
  while (y < fy || (y === fy && m < fm)) {
    const k = `${y}-${String(m).padStart(2, "0")}`;
    const v = lookup.get(k);
    f *= v !== undefined ? 1 + v / 100 : Math.pow(1 + projectedIpca / 100, 1 / 12);
    if (++m > 12) { m = 1; y++; }
  }
  return f;
}
export type MarkToMarketConfig = {
  qtd: number; puCompra: number; taxaCont: number; taxaMerc: number;
  dataCompra: string; dataAnalise: string; dataVenc: string;
  accrHoje?: number; accrVenc?: number; cdiTaxa: number; reinvestPct?: number;
};
// Valor de um título comprado a PU puCompra e taxa contratada taxaCont (% a.a.; real no IPCA+).
// accrHoje/accrVenc: fator de correção pelo IPCA (1 no prefixado). Mercado: taxaMerc (mesma convenção).
// Vender agora: IR pelo tempo da compra até hoje. Manter: IR pelo prazo total. Reaplicar: taxa = reinvestPct% do CDI (cdiTaxa), IR pelo prazo restante.
export function markToMarket({ qtd: qty, puCompra: buyUnitPrice, taxaCont: contractRate, taxaMerc: marketRate, dataCompra: purchaseDate, dataAnalise: analysisDate, dataVenc: maturityDate, accrHoje = 1, accrVenc = 1, cdiTaxa: cdiRate, reinvestPct = 100 }: MarkToMarketConfig) {
  if (analysisDate >= maturityDate) return null;
  const r = contractRate / 100, rm = marketRate / 100;
  const elapsedBusinessDays = businessDays(purchaseDate, analysisDate), remainingBusinessDays = businessDays(analysisDate, maturityDate), totalBusinessDays = businessDays(purchaseDate, maturityDate);
  const elapsedCalendarDays = calendarDaysBetween(purchaseDate, analysisDate), remainingCalendarDays = calendarDaysBetween(analysisDate, maturityDate), totalCalendarDays = calendarDaysBetween(purchaseDate, maturityDate);
  const theoreticalUnitPrice = buyUnitPrice * accrHoje * Math.pow(1 + r, elapsedBusinessDays / 252);          // valor na curva, à taxa contratada
  const marketUnitPrice = theoreticalUnitPrice * Math.pow((1 + r) / (1 + rm), remainingBusinessDays / 252);       // preço se a taxa de mercado for taxaMerc
  const maturityUnitPrice = buyUnitPrice * Math.pow(1 + r, totalBusinessDays / 252) * accrVenc;             // valor de vencimento (face)
  const cost = qty * buyUnitPrice;
  const grossSale = qty * marketUnitPrice;
  const saleTax = Math.max(0, grossSale - cost) * incomeTaxRate(elapsedCalendarDays);
  const netSale = grossSale - saleTax;
  const reinvestRate = cdiRate * reinvestPct / 100;
  const reinvestGross = netSale * Math.pow(1 + reinvestRate / 100, remainingBusinessDays / 252);
  const reinvestTax = Math.max(0, reinvestGross - netSale) * incomeTaxRate(remainingCalendarDays);
  const netReinvested = reinvestGross - reinvestTax;
  const grossAtMaturity = qty * maturityUnitPrice;
  const maturityTax = Math.max(0, grossAtMaturity - cost) * incomeTaxRate(totalCalendarDays);
  const netAtMaturity = grossAtMaturity - maturityTax;
  return {
    puTeorico: theoreticalUnitPrice, puMercado: marketUnitPrice, puVenc: maturityUnitPrice,
    valorTeorico: qty * theoreticalUnitPrice, valorMercado: grossSale,
    lucroBruto: grossSale - cost, irVenda: saleTax, liqVenda: netSale,
    vendaReaplicada: netReinvested, taxaReinv: reinvestRate,
    brutoVenc: grossAtMaturity, irVenc: maturityTax, liqVenc: netAtMaturity,
    diferenca: netReinvested - netAtMaturity,
    // Fração do ganho até o vencimento que a venda de hoje já entrega (bruto, antes do IR).
    // AUVP, Módulo 3: "se o título, muito antecipadamente, entregou 90% ou até 80% da rentabilidade contratada, você já pode vender".
    ganhoAntecipado: grossAtMaturity > cost ? (grossSale - cost) / (grossAtMaturity - cost) : null,
    duRem: remainingBusinessDays, dcRem: remainingCalendarDays,
  };
}

// Investimento que você já tem
// Valor de hoje de uma aplicação de renda fixa feita em `data`. Usa a série diária do CDI (BCB, % ao dia) e
// o IPCA mensal; meses sem IPCA divulgado usam ipcaProj. Retorna valor null sem a série do CDI.
// cobertura = false quando a série começa depois da aplicação (o valor fica subestimado).
export function fixedIncomeCurrentValue({ aplicado: invested, idx, taxa: rate, data, hoje: today, cdiSerie: cdiSeries = [], ipcaMensal: monthlyIpca = [], ipcaProj: projectedIpca = 0 }: {
  aplicado: number; idx: IndexType; taxa: number; data: string; hoje: string;
  cdiSerie?: DailySeries; ipcaMensal?: Point[]; ipcaProj?: number;
}): { valor: number | null; cobertura: boolean } {
  const years = calendarDaysBetween(data, today) / 365;
  if (idx === "pre") return { valor: invested * Math.pow(1 + rate / 100, years), cobertura: true };
  if (idx === "ipca") {
    const factor = ipcaPeriodFactor(monthlyIpca, data, today, projectedIpca) * Math.pow(1 + rate / 100, years);
    return { valor: invested * factor, cobertura: monthlyIpca.length > 0 };
  }
  if (!cdiSeries.length) return { valor: null, cobertura: false };
  let factor = 1;
  for (const [d, v] of cdiSeries) {
    if (d >= data && d < today) factor *= 1 + (rate / 100) * (v / 100);
  }
  return { valor: invested * factor, cobertura: cdiSeries[0][0] <= data };
}

// Planejador de metas
// Taxa mensal equivalente à anual (mesma convenção do simulador). Sem IR: é uma estimativa bruta.
const monthlyRate = (annualRate: number) => Math.pow(1 + annualRate / 100, 1 / 12) - 1;

// Aporte mensal (no fim de cada mês) para chegar em `alvo` em `meses`, partindo de `atual`.
// Zero se o patrimônio atual já basta. Null se o prazo não for positivo.
export function monthlyContribution({ alvo: target, atual: current = 0, meses: months, taxaAa: annualRate }: { alvo: number; atual?: number; meses: number; taxaAa: number }): number | null {
  if (!(months > 0)) return null;
  const r = monthlyRate(annualRate), n = months;
  const currentFuture = current * Math.pow(1 + r, n);
  if (currentFuture >= target) return 0;
  if (r === 0) return (target - current) / n;
  return (target - currentFuture) * r / (Math.pow(1 + r, n) - 1);
}

// Meses até chegar em `alvo` com aporte fixo mensal. Zero se já atingiu. Null se nunca chega (aporte e patrimônio zerados).
export function monthsToTarget({ alvo: target, atual: current = 0, aporte: contribution, taxaAa: annualRate }: { alvo: number; atual?: number; aporte: number; taxaAa: number }): number | null {
  if (current >= target) return 0;
  const r = monthlyRate(annualRate);
  if (r === 0) return contribution > 0 ? (target - current) / contribution : null;
  const num = target * r + contribution, den = current * r + contribution;
  if (num <= 0 || den <= 0) return null;
  return Math.log(num / den) / Math.log(1 + r);
}

// Analisador de ações e FIIs
/** Indicadores do Fundamentus (frações: 0,15 = 15%). Zero quer dizer "sem dado". */
export type Fundamentals = {
  pl?: number | null; pvp?: number | null; evEbitda?: number | null; roe?: number | null; roic?: number | null;
  margemLiq?: number | null; divLiqPatrim?: number | null; crescRec5a?: number | null; dy?: number | null;
  liquidez?: number | null; ffoYield?: number | null; vacancia?: number | null; capRate?: number | null;
  imoveis?: number | null; segmento?: string | null;
  [extra: string]: unknown;
};
export type CriterionFormat = "x" | "%" | "R$" | "n";
type Criterion = {
  id: string; name: string; weight: number; value: (f: Fundamentals) => number | null | undefined; fmt: CriterionFormat;
  negativeScoresZero?: boolean;
} & ({ zero: number; hundred: number; range?: undefined } | { range: [number, number, number, number]; zero?: undefined; hundred?: undefined });

// Cada critério vira nota de 0 a 100 por interpolação linear entre `zero` (nota 0) e `cem` (nota 100).
// Vale para métrica em que subir é bom (zero < cem) e para a que é ruim (zero > cem, como dívida e P/L).
// Valor 0 ou ausente é "sem dado" (o Fundamentus usa 0 quando não tem o número): o critério sai da média e o peso se redistribui.
// Negativo em múltiplos de preço (P/L, P/VP, EV/EBITDA) não é "barato": nota 0.
export const linearScore = (v: number, zero: number, hundred: number): number => Math.max(0, Math.min(100, (v - zero) / (hundred - zero) * 100));
// Nota por faixa ideal: 0 abaixo de zeroBaixo, sobe até 100 em cemBaixo, fica em 100 até cemAlto e cai a 0 em zeroAlto.
// Para métricas em que pouco é ruim e muito é suspeito, como o P/VP e o DY de FIIs (AUVP, Módulo 4.2).
export function bandScore(v: number, zeroLow: number, hundredLow: number, hundredHigh: number, zeroHigh: number): number {
  if (v <= zeroLow || v >= zeroHigh) return 0;
  if (v < hundredLow) return linearScore(v, zeroLow, hundredLow);
  if (v > hundredHigh) return linearScore(v, zeroHigh, hundredHigh);
  return 100;
}
const pctBR = (v: number, d = 1) => (v * 100).toFixed(d).replace(".", ",") + "%";
const numBR = (v: number, d = 2) => v.toFixed(d).replace(".", ",");
const noAccent = (s: string | null | undefined) => (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const STOCK_CRITERIA: Criterion[] = [
  { id: "pl", name: "P/L", weight: 13, zero: 25, hundred: 8, negativeScoresZero: true, value: f => f.pl, fmt: "x" },
  { id: "pvp", name: "P/VP", weight: 10, zero: 4, hundred: 1, negativeScoresZero: true, value: f => f.pvp, fmt: "x" },
  { id: "evEbitda", name: "EV/EBITDA", weight: 9, zero: 15, hundred: 5, negativeScoresZero: true, value: f => f.evEbitda, fmt: "x" },
  { id: "roe", name: "ROE", weight: 13, zero: 0, hundred: 0.20, value: f => f.roe, fmt: "%" },
  { id: "roic", name: "ROIC", weight: 10, zero: 0, hundred: 0.15, value: f => f.roic, fmt: "%" },
  { id: "margem", name: "Margem líquida", weight: 10, zero: 0, hundred: 0.20, value: f => f.margemLiq, fmt: "%" },
  { id: "divida", name: "Dívida líquida / patrimônio", weight: 10, zero: 3, hundred: 0, value: f => f.divLiqPatrim, fmt: "x" },
  { id: "cresc", name: "Crescimento da receita (5 anos)", weight: 10, zero: -0.10, hundred: 0.15, value: f => f.crescRec5a, fmt: "%" },
  { id: "dy", name: "Dividend yield", weight: 15, zero: 0, hundred: 0.10, value: f => f.dy, fmt: "%" },
];

// FIIs de tijolo (imóveis físicos) são avaliados também por vacância, cap rate e diversificação.
// FIIs de papel e fundos de fundos não têm imóvel próprio para medir isso.
// P/VP e DY por faixa (AUVP, Módulo 4.2): o ideal é P/VP abaixo de 1 ou no preço justo, um pouco acima de 1 só tira margem de
// segurança, e P/VP "extremamente baixo (0,20 ou 0,30)" costuma esconder um problema. DY de 15% a 20% ao ano é "bom demais
// para ser verdade" até prova em contrário (calote, venda de imóveis, pagamento extraordinário).
const FII_PB_RANGE: [number, number, number, number] = [0.5, 0.8, 1.0, 1.3];
const FII_DY_RANGE: [number, number, number, number] = [0.04, 0.08, 0.12, 0.20];
const PAPER_FII_CRITERIA: Criterion[] = [
  { id: "dy", name: "Dividend yield", weight: 30, range: FII_DY_RANGE, value: f => f.dy, fmt: "%" },
  { id: "pvp", name: "P/VP", weight: 25, range: FII_PB_RANGE, negativeScoresZero: true, value: f => f.pvp, fmt: "x" },
  { id: "ffo", name: "FFO cobre o dividendo", weight: 25, zero: 0.6, hundred: 1.0, value: f => ratioFfo(f), fmt: "x" },
  { id: "liq", name: "Liquidez", weight: 20, zero: 100000, hundred: 2000000, value: f => f.liquidez, fmt: "R$" },
];
const PROPERTY_FII_CRITERIA: Criterion[] = [
  { id: "dy", name: "Dividend yield", weight: 25, range: FII_DY_RANGE, value: f => f.dy, fmt: "%" },
  { id: "pvp", name: "P/VP", weight: 20, range: FII_PB_RANGE, negativeScoresZero: true, value: f => f.pvp, fmt: "x" },
  { id: "ffo", name: "FFO cobre o dividendo", weight: 15, zero: 0.6, hundred: 1.0, value: f => ratioFfo(f), fmt: "x" },
  { id: "liq", name: "Liquidez", weight: 10, zero: 100000, hundred: 2000000, value: f => f.liquidez, fmt: "R$" },
  { id: "vacancia", name: "Vacância média", weight: 15, zero: 0.20, hundred: 0, value: f => f.vacancia, fmt: "%" },
  { id: "capRate", name: "Cap rate", weight: 10, zero: 0.05, hundred: 0.10, value: f => f.capRate, fmt: "%" },
  { id: "imoveis", name: "Número de imóveis", weight: 5, zero: 1, hundred: 10, value: f => f.imoveis, fmt: "n" },
];

// FFO / dividendo: acima de 1 o fundo distribui menos do que gera de caixa recorrente
function ratioFfo(f: Fundamentals): number | null {
  return f.ffoYield! > 0 && f.dy! > 0 ? f.ffoYield! / f.dy! : null;
}

export type FiiType = "papel" | "tijolo";
// Tipo de critério de um FII. O segmento do Fundamentus não basta: fundos de papel aparecem como "Multicategoria" ou "Outros"
// (ex.: KNCR11, HCTR11). Por isso também conta como papel o fundo sem imóvel próprio (imoveis = 0) ou com nome de recebíveis.
// Híbrido com imóveis (ex.: KNRI11, lajes e galpões) é tijolo: tem vacância e cap rate a medir.
export function fiiType(segment: string | null | undefined, { imoveis: properties, nome: name }: { imoveis?: number | null; nome?: string | null } = {}): FiiType {
  const s = noAccent(segment), n = noAccent(name);
  if (/papel|\bcri\b|titulos|val\.? ?mob|fundo de fundos|fundos de fundos|\bfof\b/.test(s)) return "papel";
  if (properties === 0) return "papel";
  if (/receb|securit|\bcri\b|credito imob|rendimentos imob/.test(n)) return "papel";
  return "tijolo";
}

export type CriterionRow = { id: string; name: string; weight: number; value: number | null; fmt: CriterionFormat; score: number | null };
// Avalia um conjunto de critérios. Retorna nota ponderada (0–100), cobertura (fração do peso com dado) e as linhas.
function scoreOf(criteria: Criterion[], fund: Fundamentals) {
  const rows: CriterionRow[] = criteria.map(c => {
    const v = c.value(fund);
    const absent = v == null || !isFinite(v) || v === 0;
    let score: number | null = null;
    if (!absent) {
      score = c.negativeScoresZero && v < 0 ? 0 : c.range ? bandScore(v, ...c.range) : linearScore(v, c.zero, c.hundred);
    }
    return { id: c.id, name: c.name, weight: c.weight, value: absent ? null : v, fmt: c.fmt, score: score == null ? null : Math.round(score) };
  });
  const used = rows.filter((l): l is CriterionRow & { score: number } => l.score != null);
  const totalWeight = criteria.reduce((a, c) => a + c.weight, 0);
  const usedWeight = used.reduce((a, l) => a + l.weight, 0);
  const score = used.length ? used.reduce((a, l) => a + l.score * l.weight, 0) / usedWeight : null;
  return { nota: score == null ? null : Math.round(score), cobertura: usedWeight / totalWeight, criterios: rows };
}

export type ScoreBand = "sem dados" | "alta" | "média" | "baixa";
// Faixas da nota: só descrevem a pontuação, não são recomendação de compra ou venda.
const scoreBand = (n: number | null): ScoreBand => n == null ? "sem dados" : n >= 70 ? "alta" : n >= 50 ? "média" : "baixa";

export function analyzeStock(f: Fundamentals) {
  const r = scoreOf(STOCK_CRITERIA, f);
  const alerts: string[] = [];
  if (f.pl != null && f.pl < 0) alerts.push("Prejuízo nos últimos 12 meses (P/L negativo).");
  if (f.liquidez != null && f.liquidez > 0 && f.liquidez < 1000000) alerts.push("Liquidez baixa: negociação pequena, o preço pode se afastar do valor justo na venda.");
  return { kind: "acao" as const, tipo: "Ação", ...r, faixa: scoreBand(r.nota), alertas: alerts };
}

export function analyzeFii(f: Fundamentals, { name }: { name?: string | null } = {}) {
  const kind = fiiType(f.segmento, { imoveis: f.imoveis, nome: name });
  const r = scoreOf(kind === "papel" ? PAPER_FII_CRITERIA : PROPERTY_FII_CRITERIA, f);
  const seg = noAccent(f.segmento);
  const alerts: string[] = [];
  const dy = f.dy ?? 0, pvp = f.pvp ?? 0, ffo = f.ffoYield ?? 0;
  if (f.vacancia != null && f.vacancia >= 0.2 && kind === "tijolo") alerts.push(`Vacância alta (${pctBR(f.vacancia)}, dado do Fundamentus): imóvel vazio custa condomínio e IPTU. Confira no relatório do fundo.`);
  if (ffo > 0 && dy > 0 && ffo < dy) alerts.push("O dividendo passa do FFO: o fundo distribui mais do que gera de caixa, o que não se sustenta no longo prazo.");
  if (dy > 0.14) alerts.push(`Dividend yield muito alto (${pctBR(dy)}): pode ser calote nos recebíveis, venda de imóveis ou um pagamento extraordinário. Desconfie do "bom demais para ser verdade".`);
  if (pvp > 0 && pvp < 0.5) alerts.push(`P/VP muito baixo (${numBR(pvp)}): quando algo que vale R$ 1,00 sai por menos de R$ 0,50, o mercado costuma estar vendo um problema (vacância, imóvel obsoleto, inadimplência).`);
  if (kind === "tijolo" && f.imoveis === 1) alerts.push("Monoativo: um único imóvel. Se o inquilino sair, a renda vai a zero e a despesa continua.");
  if (/desenvolv/.test(seg)) alerts.push("Fundo de desenvolvimento: depende de obra e venda; mais arriscado e não indicado para quem quer viver de renda.");
  if (/hotel|hospital|educ|escola/.test(seg)) alerts.push("Hotéis, hospitais e escolas costumam ter um único inquilino e receitas mais sensíveis a ciclos.");
  if (/fundo de fundos|fundos de fundos|\bfof\b/.test(seg)) alerts.push("Fundo de fundos: você paga a taxa do FOF e também a dos fundos que ele compra.");
  if (f.liquidez != null && f.liquidez > 0 && f.liquidez < 1000000) alerts.push("Liquidez baixa para um FII.");
  return { kind: "fii" as const, tipo: kind === "papel" ? "Papel / fundo de fundos" : "Tijolo", segmento: f.segmento || null, ...r, faixa: scoreBand(r.nota), alertas: alerts };
}

// Preço justo de Graham: √(22,5 × LPA × VPA), com LPA = preço ÷ P/L e VPA = preço ÷ P/VP (AUVP, Módulo 4.1).
// Só faz sentido para empresa com lucro e patrimônio positivos. margem = quanto o preço justo está acima (+) ou abaixo (−) do preço.
export function grahamPrice(price: number, pl: number, pvp: number): { justo: number; margem: number } | null {
  if (!(price > 0 && pl > 0 && pvp > 0)) return null;
  const fair = Math.sqrt(22.5 * (price / pl) * (price / pvp));
  return { justo: fair, margem: fair / price - 1 };
}
// Preço-teto de Bazin: dividendos dos últimos 12 meses ÷ 6% (dividendo mínimo que Bazin considera atrativo).
const BAZIN_DY = 0.06;
export function bazinPrice(price: number, dy: number): { teto: number; margem: number } | null {
  if (!(price > 0 && dy > 0)) return null;
  const cap = price * dy / BAZIN_DY;
  return { teto: cap, margem: cap / price - 1 };
}
// Número mágico de um FII: cotas necessárias para que os dividendos de um mês comprem uma cota nova (12 ÷ DY).
// AUVP, Módulo 4.2: cota de R$ 144 pagando R$ 1 por mês pede 144 cotas.
export function magicNumber(dy: number, price: number): { cotas: number; investimento: number } | null {
  if (!(dy > 0 && price > 0)) return null;
  const shares = Math.ceil(12 / dy - 1e-9);
  return { cotas: shares, investimento: shares * price };
}

export type SectorType = "ciclico" | "atencao" | "perene" | "neutro";
// Setor perene ou cíclico (AUVP, Módulo 4.1). Recomendados: financeiro, materiais básicos, saúde e utilidade pública.
// Petróleo, gás, biocombustíveis, varejo e consumo cíclico "exigem maior atenção"; telefonia e aviação são expostas a regulação.
// O setor "Energia" do Yahoo junta elétricas (perenes) e petróleo (cíclico), então a indústria decide.
export function classifySector(sector: string | null | undefined, industry: string | null | undefined): { tipo: SectorType; texto: string | null } {
  const s = noAccent(sector), i = noAccent(industry);
  if (/petroleo|\bgas\b|biocombust|combustiv/.test(i)) return { tipo: "ciclico", texto: "Setor cíclico (petróleo, gás e combustíveis): pode ser lucrativo, mas tem mais risco e exige atenção." };
  if (/aere|aviac/.test(i)) return { tipo: "atencao", texto: "Aviação: setor regulado, com custos (aeronaves, combustível, taxas) fora do controle da empresa." };
  if (/financ|banc|segur/.test(s) || /materiais basicos/.test(s) || /saude/.test(s) || /medicament|hospital|saude/.test(i)
    || /saneamento|utilidade/.test(s) || /energia eletrica|agua/.test(i)) return { tipo: "perene", texto: "Setor perene, entre os que o AUVP recomenda (financeiro, materiais básicos, saúde ou utilidade pública)." };
  if (/consumo ciclico/.test(s) || /varejo/.test(i)) return { tipo: "ciclico", texto: "Consumo cíclico e varejo: setor sensível à economia, com maior taxa de falência." };
  if (/telecom/.test(s)) return { tipo: "atencao", texto: "Telecomunicações: setor exposto a regulação e a mudanças tecnológicas." };
  return { tipo: "neutro", texto: null };
}

// Comparação dentro do setor (AUVP: "é impossível avaliar se uma empresa é boa ou ruim sem compará-la com outras do mesmo setor").
// Para cada setor com 2 ou mais empresas, diz quem tem o melhor valor de cada indicador.
// Zero é "sem dado" (Fundamentus); P/L e P/VP só contam quando positivos.
export type SectorIndicator = { id: string; name: string; field: keyof Fundamentals & string; better: "menor" | "maior"; positiveOnly?: boolean; fmt: "x" | "%" };
export const SECTOR_INDICATORS: SectorIndicator[] = [
  { id: "pl", name: "P/L", field: "pl", better: "menor", positiveOnly: true, fmt: "x" },
  { id: "pvp", name: "P/VP", field: "pvp", better: "menor", positiveOnly: true, fmt: "x" },
  { id: "dy", name: "DY", field: "dy", better: "maior", fmt: "%" },
  { id: "roe", name: "ROE", field: "roe", better: "maior", fmt: "%" },
  { id: "margem", name: "Margem líquida", field: "margemLiq", better: "maior", fmt: "%" },
  { id: "divida", name: "Dív. líq./patrimônio", field: "divLiqPatrim", better: "menor", fmt: "x" },
  { id: "cresc", name: "Cresc. receita 5a", field: "crescRec5a", better: "maior", fmt: "%" },
];
export type SectorItem = { ticker: string; sector?: string | null; fund?: Fundamentals | null };
export function compareSector(items: SectorItem[]): { setor: string; tickers: string[]; melhores: Record<string, string[]> }[] {
  const groups = new Map<string, (SectorItem & { fund: Fundamentals })[]>();
  for (const it of items) {
    if (!it.sector || !it.fund) continue;
    if (!groups.has(it.sector)) groups.set(it.sector, []);
    groups.get(it.sector)!.push(it as SectorItem & { fund: Fundamentals });
  }
  const out: { setor: string; tickers: string[]; melhores: Record<string, string[]> }[] = [];
  for (const [sector, list] of groups) {
    if (list.length < 2) continue;
    const bestOnes: Record<string, string[]> = {};
    for (const ind of SECTOR_INDICATORS) {
      const validItems = list.map(it => ({ t: it.ticker, v: it.fund[ind.field] }))
        .filter((x): x is { t: string; v: number } => typeof x.v === "number" && isFinite(x.v) && x.v !== 0 && (!ind.positiveOnly || x.v > 0));
      if (validItems.length < 2) continue;
      const target = ind.better === "menor" ? Math.min(...validItems.map(x => x.v)) : Math.max(...validItems.map(x => x.v));
      bestOnes[ind.id] = validItems.filter(x => x.v === target).map(x => x.t);
    }
    out.push({ setor: sector, tickers: list.map(it => it.ticker), melhores: bestOnes });
  }
  return out;
}

// Renda fixa da carteira: valor na curva e projeção
// Datas "YYYY-MM-DD" no fuso local. hoje entra como parâmetro para as contas serem puras (e testáveis).
/** Título de renda fixa da carteira (/api/carteira → rendaFixa). taxa: % do CDI, % a.a. ou o juro real do IPCA+. */
export type FixedIncomeHolding = {
  id: string; nome: string; tipo: string; idx: IndexType; taxa: number; aplicado: number;
  data: string; venc?: string | null; isento?: boolean;
  instituicao?: string | null; liquidezDiaria?: boolean; // banco ou corretora (soma do FGC) e se resgata no mesmo dia (reserva de emergência)
};
/** Séries do Banco Central (/api/rates): CDI diário (% ao dia útil) e IPCA mensal (%), ambos [data, valor]. */
export type BcbRates = { cdi: DailySeries; ipca: DailySeries };

export const addDays = (iso: string, n: number): string => { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + n); return d.toLocaleDateString("sv-SE"); };
export const addMonths = (iso: string, n: number): string => { const d = new Date(iso + "T12:00:00"); d.setMonth(d.getMonth() + n); return d.toLocaleDateString("sv-SE"); };
export const daysBetween = (a: string, b: string): number => Math.round((new Date(b + "T12:00:00").getTime() - new Date(a + "T12:00:00").getTime()) / 864e5);
// Dias úteis (seg–sex) de a (inclusive) até b (exclusive). Não desconta feriados.
export function weekdays(a: string, b: string): number {
  const n = daysBetween(a, b);
  if (n <= 0) return 0;
  let count = Math.floor(n / 7) * 5;
  const start = new Date(a + "T12:00:00");
  for (let i = Math.floor(n / 7) * 7; i < n; i++) {
    const wd = (start.getDay() + i) % 7;
    if (wd !== 0 && wd !== 6) count++;
  }
  return count;
}

export type FixedIncomeValue = { gross: number; yieldValue: number; tax: number; taxRate: number; net: number; matured: boolean };
// Valor estimado de um título "na curva" hoje (ou no vencimento, se já venceu), com CDI e IPCA reais do Banco Central
export function fixedIncomeCalc(e: FixedIncomeHolding, rates: BcbRates, today: string): FixedIncomeValue {
  const end = e.venc && e.venc < today ? e.venc : today;
  const days = rates.cdi.filter(([d]) => d >= e.data && d < end); // dias úteis com CDI
  const du = days.length;
  let f: number;
  if (e.idx === "cdi") f = days.reduce((acc, [, r]) => acc * (1 + (r / 100) * (e.taxa / 100)), 1);
  else if (e.idx === "pre") f = Math.pow(1 + e.taxa / 100, du / 252);
  else { // IPCA + taxa: IPCA dos meses completos após a aplicação
    const m0 = e.data.slice(0, 7), m1 = end.slice(0, 7);
    const ipca = rates.ipca.filter(([d]) => d.slice(0, 7) > m0 && d.slice(0, 7) < m1).reduce((acc, [, v]) => acc * (1 + v / 100), 1);
    f = ipca * Math.pow(1 + e.taxa / 100, du / 252);
  }
  const gross = e.aplicado * f, yieldValue = gross - e.aplicado;
  const calendarDays = (new Date(end).getTime() - new Date(e.data).getTime()) / 864e5;
  const taxRate = calendarDays <= 180 ? 0.225 : calendarDays <= 360 ? 0.20 : calendarDays <= 720 ? 0.175 : 0.15;
  const taxAmount = e.isento ? 0 : Math.max(0, yieldValue) * taxRate;
  return { gross, yieldValue, tax: taxAmount, taxRate: e.isento ? 0 : taxRate, net: gross - taxAmount, matured: end !== today };
}

// Premissas atuais: CDI anualizado do último dia e IPCA acumulado em 12 meses (% a.a.)
export function currentRates(rates: BcbRates): { cdi: number; ipca: number } {
  const lastCdi = rates.cdi[rates.cdi.length - 1]?.[1] ?? 0;
  const ipca12 = rates.ipca.slice(-12).reduce((a, [, v]) => a * (1 + v / 100), 1);
  return { cdi: (Math.pow(1 + lastCdi / 100, 252) - 1) * 100, ipca: (ipca12 - 1) * 100 };
}

export type FixedIncomeProjectionData = { gross: number; tax: number; net: number; maturesBefore: boolean; end: string };
// Valor de um título numa data futura (líquido = o que você receberia resgatando nesse dia).
// cfg: CDI e IPCA projetados (% a.a.) e se o que vencer antes é reaplicado a 100% do CDI.
export function projectOne(e: FixedIncomeHolding, target: string, cfg: { cdi: number; ipca: number; reinvest: boolean }, rates: BcbRates, today: string): FixedIncomeProjectionData {
  const c = fixedIncomeCalc(e, rates, today);
  const rCdi = Math.pow(1 + cfg.cdi / 100, 1 / 252) - 1;
  let gross: number, taxAmount: number, net: number, end: string;
  if (e.venc && e.venc <= today) { // já venceu
    end = e.venc; gross = c.gross; taxAmount = c.tax; net = c.net;
  } else {
    end = e.venc && e.venc < target ? e.venc : target;
    const du = weekdays(today, end);
    const f = e.idx === "cdi" ? Math.pow(1 + rCdi * e.taxa / 100, du)
      : e.idx === "pre" ? Math.pow(1 + e.taxa / 100, du / 252)
      : Math.pow((1 + cfg.ipca / 100) * (1 + e.taxa / 100), du / 252);
    gross = c.gross * f;
    taxAmount = e.isento ? 0 : Math.max(0, gross - e.aplicado) * incomeTaxRate(daysBetween(e.data, end));
    net = gross - taxAmount;
  }
  const maturesBefore = end < target;
  if (maturesBefore && cfg.reinvest) { // reaplica o líquido a 100% do CDI (tributável) até a data
    const base = net, b2 = base * Math.pow(1 + rCdi, weekdays(end, target));
    const taxAmount2 = Math.max(0, b2 - base) * incomeTaxRate(daysBetween(end, target));
    return { gross: b2, tax: taxAmount + taxAmount2, net: b2 - taxAmount2, maturesBefore, end };
  }
  return { gross, tax: taxAmount, net, maturesBefore, end };
}
