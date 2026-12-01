// Liquidez e risco de crédito de um produto de renda fixa, para ordenar o comparador além do retorno.
// Notas menores são melhores. Classificação simples (regras do AUVP): o Tesouro é risco soberano; CDB, LCI e LCA têm o FGC
// até R$ 250 mil por instituição; o "outro" (debênture, CRI, CRA, LC...) é crédito privado sem FGC.

export type LiquidityLevel = 0 | 1 | 2;
export type RiskLevel = 0 | 1 | 2;

export const TREASURY = (kind: string) => kind.startsWith("Tesouro");
export const FGC = (kind: string) => ["CDB", "LCI", "LCA"].includes(kind);
export const FGC_LIMIT = 250000;

/** 0 = resgate a qualquer dia sem perda; 1 = resgate a qualquer dia, mas pelo preço de mercado; 2 = só no vencimento. */
export function fixedIncomeLiquidity(p: { tipo: string; liquidezDiaria?: boolean }): LiquidityLevel {
  if (p.tipo === "Tesouro Selic") return 0;
  if (TREASURY(p.tipo)) return 1; // o Tesouro recompra todo dia útil, pela marcação a mercado
  if (FGC(p.tipo) && p.liquidezDiaria) return 0;
  return 2;
}

/** 0 = soberano (Tesouro); 1 = coberto pelo FGC; 2 = sem garantia (crédito privado, ou FGC acima do limite). */
export function fixedIncomeRisk(p: { tipo: string }, amount: number): RiskLevel {
  if (TREASURY(p.tipo)) return 0;
  if (FGC(p.tipo)) return amount <= FGC_LIMIT ? 1 : 2;
  return 2;
}

export const LIQUIDITY_TEXT: Record<LiquidityLevel, string> = { 0: "diária", 1: "diária, a preço de mercado", 2: "no vencimento" };
export const RISK_TEXT: Record<RiskLevel, string> = { 0: "Tesouro (soberano)", 1: "banco, com FGC", 2: "sem FGC" };

export type FixedIncomeOrder = "liquido" | "real" | "liquidez" | "risco";

/** Ordena os resultados: pelo critério escolhido e, no empate, pelo maior líquido. */
export function sortFixedIncome<R extends { tipo: string; liquidezDiaria?: boolean; liquido: number | null; real: number | null }>(
  rs: R[], order: FixedIncomeOrder, amount: number): R[] {
  const net = (r: R) => r.liquido ?? -Infinity;
  const key = (r: R) => order === "liquidez" ? fixedIncomeLiquidity(r) : order === "risco" ? fixedIncomeRisk(r, amount) : 0;
  return [...rs].sort((a, b) => order === "real" ? (b.real ?? -Infinity) - (a.real ?? -Infinity)
    : key(a) - key(b) || net(b) - net(a));
}
