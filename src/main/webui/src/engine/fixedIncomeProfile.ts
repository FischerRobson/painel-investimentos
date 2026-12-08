// Liquidity and credit risk of a fixed income product, to sort the comparator beyond return. Lower is better. Simple rules
// (AUVP): Tesouro is sovereign risk; CDB, LCI and LCA have the FGC up to R$ 250k per institution; "outro" (debentures, CRI,
// CRA, LC...) is private credit without FGC.

export type LiquidityLevel = 0 | 1 | 2;
export type RiskLevel = 0 | 1 | 2;

export const TREASURY = (kind: string) => kind.startsWith("Tesouro");
export const FGC = (kind: string) => ["CDB", "LCI", "LCA"].includes(kind);
export const FGC_LIMIT = 250000;

/** 0 = any day without loss; 1 = any day, at the market price; 2 = only at maturity. */
export function fixedIncomeLiquidity(p: { tipo: string; liquidezDiaria?: boolean }): LiquidityLevel {
  if (p.tipo === "Tesouro Selic") return 0;
  if (TREASURY(p.tipo)) return 1; // Tesouro buys back every business day, marked to market
  if (FGC(p.tipo) && p.liquidezDiaria) return 0;
  return 2;
}

/** 0 = sovereign (Tesouro); 1 = covered by the FGC; 2 = no guarantee (private credit, or FGC above the limit). */
export function fixedIncomeRisk(p: { tipo: string }, amount: number): RiskLevel {
  if (TREASURY(p.tipo)) return 0;
  if (FGC(p.tipo)) return amount <= FGC_LIMIT ? 1 : 2;
  return 2;
}

export const LIQUIDITY_TEXT: Record<LiquidityLevel, string> = { 0: "diária", 1: "diária, a preço de mercado", 2: "no vencimento" };
export const RISK_TEXT: Record<RiskLevel, string> = { 0: "Tesouro (soberano)", 1: "banco, com FGC", 2: "sem FGC" };

export type FixedIncomeOrder = "liquido" | "real" | "liquidez" | "risco";

/** Sorts by the chosen criterion, ties broken by the highest net value. */
export function sortFixedIncome<R extends { tipo: string; liquidezDiaria?: boolean; net: number | null; real: number | null }>(
  rs: R[], order: FixedIncomeOrder, amount: number): R[] {
  const net = (r: R) => r.net ?? -Infinity;
  const key = (r: R) => order === "liquidez" ? fixedIncomeLiquidity(r) : order === "risco" ? fixedIncomeRisk(r, amount) : 0;
  return [...rs].sort((a, b) => order === "real" ? (b.real ?? -Infinity) - (a.real ?? -Infinity)
    : key(a) - key(b) || net(b) - net(a));
}
