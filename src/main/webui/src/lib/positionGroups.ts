// A day's positions split by type. The snapshot only says "stock" for stocks, FIIs and foreign assets: the split comes from the
// trades' class, then today's quote type, and finally the asset's currency.
import type { AssetClass } from "../engine";
import type { PositionRow } from "./marketData";

export type Group = { id: string; name: string; rows: PositionRow[]; pv: number; ppv: number; pnl: number | null };
const GROUPS: [string, string][] = [["rf", "Renda fixa"], ["acao", "Ações"], ["fii", "FIIs"], ["etf", "ETFs e BDRs"], ["exterior", "Exterior"], ["cripto", "Cripto"], ["moeda", "Moedas"]];

export function groupOfItem(l: PositionRow, classes: Record<string, AssetClass | undefined>, kinds: Record<string, string | undefined>): string {
  if (l.kind === "fixedIncome") return "rf";
  if (l.kind === "crypto") return "cripto";
  if (l.kind === "fx") return "moeda";
  const assetClass = classes[l.asset];
  if (assetClass && assetClass !== "cripto") return assetClass === "bdr" ? "etf" : assetClass;
  if (kinds[l.asset] === "FII") return "fii";
  return l.currency || kinds[l.asset] === "Exterior" ? "exterior" : "acao";
}

export function groupPositions(rows: PositionRow[], classes: Record<string, AssetClass | undefined>, kinds: Record<string, string | undefined>): Group[] {
  return GROUPS.flatMap(([id, name]) => {
    const g = rows.filter(l => groupOfItem(l, classes, kinds) === id).sort((a, b) => b.pv - a.pv);
    if (!g.length) return [];
    const withPnl = g.filter(l => l.pnl != null);
    return [{ id, name, rows: g, pv: g.reduce((s, l) => s + l.pv, 0), ppv: g.reduce((s, l) => s + l.ppv, 0),
      pnl: withPnl.length ? withPnl.reduce((s, l) => s + l.pnl!, 0) : null }];
  });
}
