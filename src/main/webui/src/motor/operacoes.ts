// Operações (compras, vendas e eventos), preço médio, lucro realizado, imposto de renda, declaração anual, proventos e
// rentabilidade sem aportes. Contas puras: as páginas só buscam os dados e mostram. Todos os valores em reais.
//
// Regras usadas (pessoa física, conferidas em nov/2026; não substituem o contador):
// - Preço médio: custo das compras + taxas, dividido pela quantidade. Venda não muda o preço médio; zerou, recomeça.
// - Day trade (compra e venda do mesmo ativo no mesmo dia, em ações, FIIs, ETFs e BDRs): a parte casada no dia usa os
//   preços do próprio dia e é apurada à parte (20%, IRRF de 1% sobre o lucro).
// - Operações comuns: ações, ETFs e BDRs pagam 15%, com prejuízo compensado entre si. Ações têm isenção quando as vendas
//   de ações no mês (operações comuns) somam até R$ 20 mil; ETF e BDR não têm. IRRF de 0,005% sobre as vendas.
// - FII: 20% sobre o lucro, sem isenção; prejuízo só compensa com FII. Rendimentos mensais de FII são isentos.
// - Cripto (exchange no Brasil): isenção quando as vendas do mês somam até R$ 35 mil; acima disso, 15% sobre o ganho do mês
//   (sem compensação de perdas; alíquotas maiores acima de R$ 5 milhões não são tratadas).
// - Exterior (Lei 14.754/2023): 15% sobre o ganho anual em reais, na declaração de ajuste; perdas compensam anos seguintes.
// - DARF: código 6015 (renda variável) e 4600 (cripto), vence no último dia útil do mês seguinte; abaixo de R$ 10 acumula.

//
// Toda mudança na carteira é uma operação, e operação lançada não se edita nem se apaga: um erro se desfaz com um estorno,
// que aponta para a original (as duas ficam no histórico). O servidor recusa alterar ou remover operações e monta as
// listas da carteira a partir delas (WalletLedger.java, com as mesmas regras de quantidadesDaCarteira, titulosDaCarteira
// e moedasDaCarteira, abaixo).
// - qtd: unidades do ativo (ações, cotas, moedas); na renda fixa, o valor aplicado (principal) que entra ou sai do título.
// - valor: reais que saíram da conta (compra, aplicação, com as taxas) ou entraram (venda, resgate, já sem taxas e IR).
// - valorPresente: valor da posição no dia da operação, logo antes dela (para auditar).
// - registrado: quando o servidor recebeu a operação (ele mesmo preenche). estorna: id da operação estornada.

import type { IndexType, FixedIncomeHolding } from "./motor";

export type AssetClass = "acao" | "fii" | "etf" | "bdr" | "exterior" | "cripto";
export type TradeClass = AssetClass | "rf" | "moeda";
export type TradeType = "compra" | "venda" | "desdobramento" | "grupamento" | "bonificacao" | "aplicacao" | "resgate" | "estorno";
export type BondTerms = {
  nome: string; tipo: string; idx: IndexType; taxa: number; venc?: string | null; isento?: boolean;
  instituicao?: string | null; liquidezDiaria?: boolean;
};
export type Trade = {
  id: string; data: string; tipo: TradeType; classe: TradeClass; ativo: string;
  qtd?: number; preco?: number; taxas?: number; cambio?: number; fator?: number; inicial?: boolean; obs?: string;
  valor?: number; valorPresente?: number; registrado?: string; estorna?: string; titulo?: BondTerms;
};
export type DividendType = "dividendo" | "jcp" | "rendimento" | "outro";
export type Dividend = { id: string; data: string; ativo: string; tipo: DividendType; valor: number; irRetido?: number };

export const CLASS_NAME: Record<AssetClass, string> = { acao: "Ação", fii: "FII", etf: "ETF", bdr: "BDR", exterior: "Exterior", cripto: "Cripto" };
export const TRADE_CLASS_NAME: Record<TradeClass, string> = { ...CLASS_NAME, rf: "Renda fixa", moeda: "Moeda" };
export const TYPE_NAME: Record<TradeType, string> = {
  compra: "Compra", venda: "Venda", desdobramento: "Desdobramento", grupamento: "Grupamento", bonificacao: "Bonificação",
  aplicacao: "Aplicação", resgate: "Resgate", estorno: "Estorno",
};
export const EQUITY_TYPES: TradeType[] = ["compra", "venda", "desdobramento", "grupamento", "bonificacao"];
export type EquityTrade = Trade & { classe: AssetClass };
export const isEquity = (o: Trade): o is EquityTrade => o.classe !== "rf" && o.classe !== "moeda";

// Operações que valem: sem os estornos e sem as operações estornadas
export function effectiveTrades(ops: Trade[]): Trade[] {
  const reversedList = new Set(ops.filter(o => o.tipo === "estorno").map(o => o.estorna));
  return ops.filter(o => o.tipo !== "estorno" && !reversedList.has(o.id));
}
export const reversedList = (ops: Trade[]): Set<string> => new Set(ops.filter(o => o.tipo === "estorno" && o.estorna).map(o => o.estorna!));

// Estorno de uma operação (a original continua no histórico, marcada como estornada)
export function reversal(o: Trade, { id, data, motivo: reason }: { id: string; data: string; motivo?: string }): Trade {
  return { id, data, tipo: "estorno", classe: o.classe, ativo: o.ativo, estorna: o.id, ...(reason?.trim() ? { obs: reason.trim().slice(0, 200) } : {}) };
}
const HAS_DAY_TRADE: AssetClass[] = ["acao", "fii", "etf", "bdr"];

export type Position = { ativo: string; classe: AssetClass; qtd: number; custo: number; pm: number; realizado: number };
export type Realized = {
  data: string; ativo: string; classe: AssetClass; qtd: number;
  venda: number;   // valor bruto da venda (qtd × preço × câmbio): é o que conta para os limites de isenção
  liquido: number; // venda − taxas
  custo: number; lucro: number; dayTrade: boolean;
};

const EPS = 1e-9;
const inBrl = (o: Trade) => (o.preco ?? 0) * (o.cambio ?? 1);

// Percorre as operações em ordem de data e devolve as posições, as vendas realizadas e os avisos (vender mais do que tem).
// ate: considera só as operações até essa data (inclusive), para a posição em 31/12.
// Só ações, FIIs, ETFs, BDRs, exterior e cripto; estornos e operações estornadas ficam de fora.
export function processTrades(allOnes: Trade[], until?: string): { posicoes: Record<string, Position>; realizados: Realized[]; alertas: string[] } {
  const ops = effectiveTrades(allOnes).filter(isEquity) as EquityTrade[];
  const positions: Record<string, Position> = {};
  const realizedItems: Realized[] = [];
  const alerts: string[] = [];
  const byDay = new Map<string, EquityTrade[]>();
  for (const o of ops) {
    if (until && o.data > until) continue;
    const k = o.data + "|" + o.ativo;
    byDay.set(k, [...(byDay.get(k) ?? []), o]);
  }
  for (const k of [...byDay.keys()].sort()) {
    const day = byDay.get(k)!;
    const { data, ativo: asset } = day[0];
    const assetClass = day[day.length - 1].classe;
    const p = positions[asset] ??= { ativo: asset, classe: assetClass, qtd: 0, custo: 0, pm: 0, realizado: 0 };
    p.classe = assetClass;
    // eventos valem antes dos negócios do dia
    for (const o of day) {
      if (o.tipo === "desdobramento" && o.fator) p.qtd *= o.fator;
      if (o.tipo === "grupamento" && o.fator) p.qtd /= o.fator;
      if (o.tipo === "bonificacao") { p.qtd += o.qtd ?? 0; p.custo += (o.qtd ?? 0) * inBrl(o); }
    }
    const purchases = day.filter(o => o.tipo === "compra"), sales = day.filter(o => o.tipo === "venda");
    let bq = total(purchases, o => o.qtd ?? 0), bCost = total(purchases, o => (o.qtd ?? 0) * inBrl(o) + (o.taxas ?? 0));
    let sq = total(sales, o => o.qtd ?? 0), grossBalance = total(sales, o => (o.qtd ?? 0) * inBrl(o)), ratesSlice = total(sales, o => o.taxas ?? 0);
    // day trade: a parte casada no dia
    const dt = HAS_DAY_TRADE.includes(assetClass) ? Math.min(bq, sq) : 0;
    if (dt > EPS) {
      const cost = bCost * dt / bq, sale = grossBalance * dt / sq, netValue = (grossBalance - ratesSlice) * dt / sq;
      realizedItems.push({ data, ativo: asset, classe: assetClass, qtd: dt, venda: sale, liquido: netValue, custo: cost, lucro: netValue - cost, dayTrade: true });
      p.realizado += netValue - cost;
      bCost -= cost; bq -= dt; grossBalance -= sale; ratesSlice -= (ratesSlice * dt / sq); sq -= dt;
    }
    if (bq > EPS) { p.qtd += bq; p.custo += bCost; }
    if (sq > EPS) {
      let q = sq;
      if (q > p.qtd + EPS) {
        alerts.push(`${asset} em ${data.split("-").reverse().join("/")}: venda de ${formatQty(q)} com só ${formatQty(p.qtd)} em carteira`);
        const factor = p.qtd / q; grossBalance *= factor; ratesSlice *= factor; q = p.qtd;
      }
      if (q > EPS) {
        const pm = p.qtd ? p.custo / p.qtd : 0, cost = pm * q, netValue = grossBalance - ratesSlice;
        realizedItems.push({ data, ativo: asset, classe: assetClass, qtd: q, venda: grossBalance, liquido: netValue, custo: cost, lucro: netValue - cost, dayTrade: false });
        p.realizado += netValue - cost;
        p.qtd -= q; p.custo -= cost;
      }
    }
    if (p.qtd < EPS) { p.qtd = 0; p.custo = 0; }
    p.pm = p.qtd ? p.custo / p.qtd : 0;
  }
  return { posicoes: positions, realizados: realizedItems, alertas: alerts };
}

const total = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((a, x) => a + f(x), 0);
const formatQty = (q: number) => (+q.toFixed(8)).toLocaleString("pt-BR", { maximumFractionDigits: 8 });

export type TaxMonth = {
  mes: string; // AAAA-MM
  vendasAcoes: number; lucroAcoes: number; acoesIsentas: boolean;
  lucroEtfBdr: number; lucroDayTrade: number; lucroFii: number;
  vendasCripto: number; lucroCripto: number; criptoIsenta: boolean;
  baseComum: number; baseDayTrade: number; baseFii: number; baseCripto: number;
  impostoRV: number; irrf: number; darfRV: number; acumuladoRV: number; // darfRV: a pagar neste mês (≥ R$ 10)
  impostoCripto: number; darfCripto: number; acumuladoCripto: number;
  prejuizoComum: number; prejuizoDayTrade: number; prejuizoFii: number; // saldo a compensar depois do mês
  vencimento: string;
};
export const STOCKS_LIMIT = 20_000, CRYPTO_LIMIT = 35_000, MIN_DARF = 10;

export function computeIncomeTax(realizedItems: Realized[]): TaxMonth[] {
  const months = [...new Set(realizedItems.filter(r => r.classe !== "exterior").map(r => r.data.slice(0, 7)))].sort();
  let pCommon = 0, pDT = 0, pFii = 0, irrfCredit = 0, equityAccum = 0, cryptoAccum = 0;
  const out: TaxMonth[] = [];
  for (const month of months) {
    const rs = realizedItems.filter(r => r.classe !== "exterior" && r.data.startsWith(month));
    const commons = rs.filter(r => !r.dayTrade);
    const stocks = commons.filter(r => r.classe === "acao"), etfBdr = commons.filter(r => r.classe === "etf" || r.classe === "bdr");
    const stockSales = total(stocks, r => r.venda), stockProfit = total(stocks, r => r.lucro);
    const exemptStocks = stockSales <= STOCKS_LIMIT;
    const etfBdrProfit = total(etfBdr, r => r.lucro);
    const dayTradeProfit = total(rs.filter(r => r.dayTrade && r.classe !== "fii"), r => r.lucro);
    const fiiProfit = total(rs.filter(r => r.classe === "fii"), r => r.lucro);
    const crypto = rs.filter(r => r.classe === "cripto");
    const cryptoSales = total(crypto, r => r.venda), cryptoProfit = total(crypto, r => r.lucro);
    const exemptCrypto = cryptoSales <= CRYPTO_LIMIT;

    // operações comuns: lucro isento de ações fica fora; prejuízo de ações entra mesmo em mês isento
    const common = (exemptStocks ? Math.min(0, stockProfit) : stockProfit) + etfBdrProfit;
    const worthIt = (r: number, p: number): [number, number] => r > 0 ? [r - Math.min(r, p), p - Math.min(r, p)] : [0, p - r];
    let commonBase, dayTradeBase, fiiBase;
    [commonBase, pCommon] = worthIt(common, pCommon);
    [dayTradeBase, pDT] = worthIt(dayTradeProfit, pDT);
    [fiiBase, pFii] = worthIt(fiiProfit, pFii);
    const equityTax = commonBase * 0.15 + dayTradeBase * 0.20 + fiiBase * 0.20;
    // IRRF retido pela corretora: 0,005% das vendas comuns e 1% do lucro de day trade; abate o imposto (o que sobra fica de crédito)
    const totalDayTradeProfit = total(rs.filter(r => r.dayTrade), r => r.lucro);
    const withholdingTax = 0.00005 * total(commons.filter(r => r.classe !== "cripto"), r => r.venda) + 0.01 * Math.max(0, totalDayTradeProfit);
    irrfCredit += withholdingTax;
    const offset = Math.min(irrfCredit, equityTax);
    irrfCredit -= offset;
    const equityDue = equityTax - offset + equityAccum;
    const equityDarf = equityDue >= MIN_DARF ? equityDue : 0;
    equityAccum = equityDue >= MIN_DARF ? 0 : equityDue;

    const cryptoBase = exemptCrypto ? 0 : Math.max(0, cryptoProfit);
    const cryptoTax = cryptoBase * 0.15;
    const cryptoDue = cryptoTax + cryptoAccum;
    const cryptoDarf = cryptoDue >= MIN_DARF ? cryptoDue : 0;
    cryptoAccum = cryptoDue >= MIN_DARF ? 0 : cryptoDue;

    out.push({
      mes: month, vendasAcoes: stockSales, lucroAcoes: stockProfit, acoesIsentas: exemptStocks, lucroEtfBdr: etfBdrProfit, lucroDayTrade: dayTradeProfit, lucroFii: fiiProfit, vendasCripto: cryptoSales, lucroCripto: cryptoProfit, criptoIsenta: exemptCrypto,
      baseComum: commonBase, baseDayTrade: dayTradeBase, baseFii: fiiBase, baseCripto: cryptoBase, impostoRV: equityTax, irrf: withholdingTax, darfRV: equityDarf, acumuladoRV: equityAccum,
      impostoCripto: cryptoTax, darfCripto: cryptoDarf, acumuladoCripto: cryptoAccum,
      prejuizoComum: pCommon, prejuizoDayTrade: pDT, prejuizoFii: pFii, vencimento: lastBusinessDay(nextMonth(month)),
    });
  }
  return out;
}

// Exterior: ganho do ano em reais, compensando perdas de anos anteriores
export type ForeignYear = { ano: number; lucro: number; base: number; imposto: number; prejuizo: number };
export function computeForeignTax(realizedItems: Realized[]): ForeignYear[] {
  const years = [...new Set(realizedItems.filter(r => r.classe === "exterior").map(r => +r.data.slice(0, 4)))].sort();
  let loss = 0;
  return years.map(year => {
    const profit = total(realizedItems.filter(r => r.classe === "exterior" && r.data.startsWith(String(year))), r => r.lucro);
    const base = profit > 0 ? profit - Math.min(profit, loss) : 0;
    loss = profit > 0 ? loss - Math.min(profit, loss) : loss - profit;
    return { ano: year, lucro: profit, base, imposto: base * 0.15, prejuizo: loss };
  });
}

export type TaxAsset = { ativo: string; classe: AssetClass; grupo: string; codigo: string; qtdAntes: number; custoAntes: number; qtd: number; custo: number; discriminacao: string };
const STABLES = ["USDT", "USDC"];
export function assetCode(assetClass: AssetClass, asset: string): { grupo: string; codigo: string } {
  switch (assetClass) {
    case "acao": case "exterior": return { grupo: "03 – Participações societárias", codigo: "01 – Ações" };
    case "fii": return { grupo: "07 – Fundos", codigo: "03 – Fundos de investimento imobiliário (FII)" };
    case "etf": return { grupo: "07 – Fundos", codigo: "confira no programa (fundo de índice/ETF)" };
    case "bdr": return { grupo: "04 – Aplicações e investimentos", codigo: "04 – Ativos negociados em bolsa no Brasil (BDR)" };
    case "cripto": return asset === "BTC" ? { grupo: "08 – Criptoativos", codigo: "01 – Bitcoin" }
      : STABLES.includes(asset) ? { grupo: "08 – Criptoativos", codigo: "03 – Stablecoins" } : { grupo: "08 – Criptoativos", codigo: "02 – Outras criptomoedas (altcoins)" };
  }
}

// Bens e direitos: situação em 31/12 do ano anterior e do ano, pelo custo de aquisição
export function taxAssets(ops: Trade[], year: number): TaxAsset[] {
  const before = processTrades(ops, `${year - 1}-12-31`).posicoes, now = processTrades(ops, `${year}-12-31`).posicoes;
  const assets = [...new Set([...Object.keys(before), ...Object.keys(now)])].sort();
  return assets.map(asset => {
    const a = before[asset], z = now[asset];
    const assetClass = (z ?? a).classe;
    const { grupo: group, codigo: code } = assetCode(assetClass, asset);
    const qty = z?.qtd ?? 0, cost = z?.custo ?? 0;
    const unit = assetClass === "fii" ? "cotas" : assetClass === "cripto" ? "unidades" : "ações";
    const taxDescription = qty
      ? `${formatQty(qty)} ${unit} de ${asset}${assetClass === "exterior" ? " (exterior)" : ""}, custo médio de R$ ${(cost / qty).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}. Corretora/CNPJ: ____`
      : `${asset}: vendido durante o ano`;
    return { ativo: asset, classe: assetClass, grupo: group, codigo: code, qtdAntes: a?.qtd ?? 0, custoAntes: a?.custo ?? 0, qtd: qty, custo: cost, discriminacao: taxDescription };
  }).filter(b => b.qtd || b.qtdAntes);
}

// Rendimentos do ano para a declaração: isentos e de tributação exclusiva
export type YearIncome = {
  dividendos: { ativo: string; valor: number }[];
  rendimentosFii: { ativo: string; valor: number }[];
  jcp: { ativo: string; valor: number; irRetido: number }[];
  outros: { ativo: string; valor: number }[];
  lucroIsentoAcoes: number;  // vendas de ações até R$ 20 mil no mês
  lucroIsentoCripto: number; // vendas de cripto até R$ 35 mil no mês
};
export function yearIncomeOf(dividends: Dividend[], realizedItems: Realized[], year: number): YearIncome {
  const ofYear = dividends.filter(p => p.data.startsWith(String(year)));
  const byAsset = (kind: DividendType) => {
    const m = new Map<string, { valor: number; irRetido: number }>();
    for (const p of ofYear.filter(x => x.tipo === kind)) {
      const v = m.get(p.ativo) ?? { valor: 0, irRetido: 0 };
      m.set(p.ativo, { valor: v.valor + p.valor, irRetido: v.irRetido + (p.irRetido ?? 0) });
    }
    return [...m.entries()].sort((a, b) => b[1].valor - a[1].valor).map(([asset, v]) => ({ ativo: asset, ...v }));
  };
  const months = computeIncomeTax(realizedItems).filter(m => m.mes.startsWith(String(year)));
  return {
    dividendos: byAsset("dividendo").map(({ ativo: asset, valor: amount }) => ({ ativo: asset, valor: amount })),
    rendimentosFii: byAsset("rendimento").map(({ ativo: asset, valor: amount }) => ({ ativo: asset, valor: amount })),
    jcp: byAsset("jcp"),
    outros: byAsset("outro").map(({ ativo: asset, valor: amount }) => ({ ativo: asset, valor: amount })),
    lucroIsentoAcoes: total(months.filter(m => m.acoesIsentas && m.lucroAcoes > 0), m => m.lucroAcoes),
    lucroIsentoCripto: total(months.filter(m => m.criptoIsenta && m.lucroCripto > 0), m => m.lucroCripto),
  };
}

// Proventos sugeridos
// Cada pagamento do histórico (data-ex e valor por ação) × a quantidade que você tinha no dia anterior à data-ex.
// FII vira "rendimento"; o resto, "dividendo" (o Yahoo não separa JCP: ajuste o tipo se for o caso).
export function suggestDividends(ops: Trade[], history: Record<string, { date: string; amount: number }[]>, ja: Dividend[]): Dividend[] {
  const out: Dividend[] = [];
  for (const [asset, payments] of Object.entries(history)) {
    for (const pg of payments) {
      const eve = addDaysTo(pg.date, -1);
      const p = processTrades(ops.filter(o => o.ativo === asset), eve).posicoes[asset];
      if (!p?.qtd) continue;
      if (ja.some(x => x.ativo === asset && Math.abs(daysBetweenDates(x.data, pg.date)) <= 40 && Math.abs(x.valor - p.qtd * pg.amount) < 0.02 * p.qtd * pg.amount + 0.01)) continue;
      out.push({ id: `sug-${asset}-${pg.date}`, data: pg.date, ativo: asset, tipo: p.classe === "fii" ? "rendimento" : "dividendo", valor: +(p.qtd * pg.amount).toFixed(2) });
    }
  }
  return out.sort((a, b) => b.data.localeCompare(a.data));
}

// Rentabilidade sem aportes (TWR)
// Entre duas fotos, o retorno é (valor de hoje − dinheiro que entrou no período) ÷ valor anterior. Compras e aplicações em
// renda fixa contam como dinheiro entrando; vendas e proventos, como dinheiro saindo (o painel não acompanha o caixa).
// Aplicações em renda fixa contam pela data delas mesmo quando eram saldo inicial (a data é a da aplicação de verdade).
// titulosSemOperacao: títulos antigos que ainda não viraram operação (contam como aplicados na data deles).
export type CashFlow = { data: string; valor: number };
export function cashFlowsFromTrades(allOnes: Trade[], dividends: Dividend[], bondsWithoutTrade: { data: string; aplicado: number }[] = []): CashFlow[] {
  const ops = effectiveTrades(allOnes);
  return [
    ...ops.filter(o => (o.tipo === "compra" && !o.inicial) || o.tipo === "venda" || o.tipo === "resgate" || o.tipo === "aplicacao").map(o => ({
      data: o.data, valor: (o.tipo === "compra" || o.tipo === "aplicacao" ? 1 : -1) * tradeAmount(o),
    })),
    ...dividends.map(p => ({ data: p.data, valor: -p.valor })),
    ...bondsWithoutTrade.map(a => ({ data: a.data, valor: a.aplicado })),
  ];
}

// Reais que saíram (compra, aplicação) ou entraram (venda, resgate) da conta. Operações antigas, sem valor guardado, usam
// quantidade × preço × câmbio, com as taxas.
export function tradeAmount(o: Trade): number {
  if (o.valor != null) return o.valor;
  if (o.classe === "rf") return o.qtd ?? 0;
  const gross = (o.qtd ?? 0) * inBrl(o);
  return o.tipo === "compra" ? gross + (o.taxas ?? 0) : o.tipo === "venda" ? gross - (o.taxas ?? 0) : gross;
}
export function profitability(points: { data: string; valor: number }[], cashFlows: CashFlow[]): { serie: { data: string; acumulado: number }[]; total: number | null } {
  const ps = [...points].sort((a, b) => a.data.localeCompare(b.data));
  if (ps.length < 2) return { serie: [], total: null };
  let f = 1;
  const series = [{ data: ps[0].data, acumulado: 0 }];
  for (let i = 1; i < ps.length; i++) {
    const prev = ps[i - 1], at = ps[i];
    const cameIn = total(cashFlows.filter(x => x.data > prev.data && x.data <= at.data), x => x.valor);
    if (prev.valor > 0) f *= (at.valor - cameIn) / prev.valor;
    series.push({ data: at.data, acumulado: (f - 1) * 100 });
  }
  return { serie: series, total: (f - 1) * 100 };
}

const nextMonth = (month: string) => { const [y, m] = month.split("-").map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`; };
const addDaysTo = (iso: string, n: number) => { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + n); return d.toLocaleDateString("sv-SE"); };
const daysBetweenDates = (a: string, b: string) => Math.round((new Date(b + "T12:00:00").getTime() - new Date(a + "T12:00:00").getTime()) / 864e5);

// Feriados da B3 (os mesmos do backend, util/B3Calendar): fixos, 24/12, 31/12 e os que dependem da Páscoa
function easter(year: number): Date {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = (h + l - 7 * m + 114) % 31 + 1;
  return new Date(year, month - 1, day, 12);
}
export function isTradingDay(iso: string): boolean {
  const d = new Date(iso + "T12:00:00"), dow = d.getDay();
  if (dow === 0 || dow === 6) return false;
  const md = iso.slice(5);
  if (["01-01", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "12-24", "12-25", "12-31"].includes(md)) return false;
  if (md === "11-20" && d.getFullYear() >= 2024) return false;
  const p = easter(d.getFullYear()).getTime(), day = 864e5;
  return ![-48, -47, -2, 60].some(n => Math.round((d.getTime() - p) / day) === n);
}
export function lastBusinessDay(month: string): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m, 0, 12); // último dia do mês
  let iso = d.toLocaleDateString("sv-SE");
  while (!isTradingDay(iso)) iso = addDaysTo(iso, -1);
  return iso;
}

// Carteira
// A carteira inteira sai das operações. Para os ativos com pelo menos uma operação (mesmo estornada), a lista da
// carteira é a calculada aqui; ativos sem nenhuma operação (de antes do painel guardar operações) ficam como estão.
export function governed(ops: Trade[]): { rv: Set<string>; rf: Set<string>; moedas: Set<string> } {
  const g = { rv: new Set<string>(), rf: new Set<string>(), moedas: new Set<string>() };
  for (const o of ops) (o.classe === "rf" ? g.rf : o.classe === "moeda" ? g.moedas : g.rv).add(o.ativo);
  return g;
}

const byDate = (ops: Trade[], assetClass: TradeClass) => effectiveTrades(ops).filter(o => o.classe === assetClass)
  .map((o, i) => ({ o, i })).sort((a, b) => a.o.data.localeCompare(b.o.data) || a.i - b.i).map(x => x.o);
const round = (v: number, decimals: number) => Math.round(v * 10 ** decimals) / 10 ** decimals;

// Títulos de renda fixa: a aplicação abre o título com o principal (qtd) e os termos; o resgate tira principal (o
// resgate total tira tudo e o título sai da carteira). ate: só as operações até essa data (inclusive).
export function portfolioBonds(ops: Trade[], until?: string): FixedIncomeHolding[] {
  const out = new Map<string, FixedIncomeHolding>();
  for (const o of byDate(ops, "rf")) {
    if (until && o.data > until) continue;
    const t = out.get(o.ativo);
    if (o.tipo === "aplicacao" && o.titulo && !t) {
      out.set(o.ativo, { id: o.ativo, ...o.titulo, venc: o.titulo.venc ?? null, isento: !!o.titulo.isento, instituicao: o.titulo.instituicao ?? null,
        liquidezDiaria: !!o.titulo.liquidezDiaria, aplicado: round(o.qtd ?? 0, 2), data: o.data });
    } else if (o.tipo === "resgate" && t) {
      const remainder = round(t.aplicado - (o.qtd ?? 0), 2);
      if (remainder <= 0.005) out.delete(o.ativo); else out.set(o.ativo, { ...t, aplicado: remainder });
    }
  }
  return [...out.values()];
}

// Moedas estrangeiras: compra soma, venda tira (até zerar)
export function portfolioCurrencies(ops: Trade[], until?: string): Record<string, number> {
  const q: Record<string, number> = {};
  for (const o of byDate(ops, "moeda")) {
    if (until && o.data > until) continue;
    const before = q[o.ativo] ?? 0;
    q[o.ativo] = o.tipo === "compra" ? before + (o.qtd ?? 0) : before - Math.min(o.qtd ?? 0, before);
  }
  return Object.fromEntries(Object.entries(q).filter(([, v]) => v > EPS).map(([c, v]) => [c, round(v, 8)]));
}

// Valor presente de uma compra ou venda (ação, FII, cripto ou moeda): a quantidade que havia logo antes, no mesmo dia,
// pelo preço da própria operação, em reais. Renda fixa usa o valor do título na curva (calculado na página, com as taxas).
export function presentValueBefore(ops: Trade[], o: Trade): number {
  const price = o.classe === "moeda" ? (o.qtd ? tradeAmount(o) / o.qtd : 0) : inBrl(o);
  let qty: number;
  if (o.classe === "moeda") qty = portfolioCurrencies(ops, o.data)[o.ativo] ?? 0;
  else {
    const p = processTrades(ops.filter(x => x.ativo === o.ativo), o.data).posicoes[o.ativo];
    qty = p?.qtd ?? 0;
  }
  return round(qty * price, 2);
}
// Quantidades que a carteira deve ter para os ativos com operações (ações/FIIs/ETFs/BDRs/exterior em acoesFiis; cripto em cripto)
export function portfolioQuantities(ops: Trade[]): { acoesFiis: Record<string, number>; cripto: Record<string, number> } {
  const { posicoes: positions } = processTrades(ops);
  const stocksAndFiis: Record<string, number> = {}, crypto: Record<string, number> = {};
  for (const p of Object.values(positions)) (p.classe === "cripto" ? crypto : stocksAndFiis)[p.ativo] = +p.qtd.toFixed(8);
  return { acoesFiis: stocksAndFiis, cripto: crypto };
}
