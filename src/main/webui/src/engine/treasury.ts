// Tesouro Direto bonds (/api/tesouro, the official Tesouro Transparente CSV): which bond to use as the rate reference.
export type TreasuryBond = {
  tipo: string; vencimento: string; indexador: "selic" | "ipca" | "pre" | "igpm"; jurosSemestrais: boolean;
  taxaCompra: number | null; taxaVenda: number | null; puCompra: number | null; puVenda: number | null; puBase: number | null;
};
export type TreasuryData = { data: string; titulos: TreasuryBond[]; stale?: string };

const day = (iso: string) => new Date(iso + "T12:00:00").getTime();

// YYYY-MM-DD date `years` from now (the fraction in months)
export function yearsFromNow(today: string, years: number): string {
  const d = new Date(today + "T12:00:00");
  d.setMonth(d.getMonth() + Math.round(years * 12));
  return d.toLocaleDateString("sv-SE");
}

// The bond of the requested type whose maturity is closest to the target, among those maturing after the base date with a rate
// on the requested side: "compra" is the rate for buyers; "venda" the one for early redemption (the one marking to market uses).
export function closestTreasury(t: TreasuryData | null | undefined, kind: string, target: string, side: "compra" | "venda" = "compra"): TreasuryBond | null {
  if (!t) return null;
  const rate = (x: TreasuryBond) => side === "compra" ? x.taxaCompra : x.taxaVenda;
  let best: TreasuryBond | null = null, allocation = Infinity;
  for (const x of t.titulos) {
    const tx = rate(x);
    if (x.tipo !== kind || x.vencimento <= t.data || tx == null || !(tx > 0)) continue;
    const d = Math.abs(day(x.vencimento) - day(target));
    if (d < allocation) { best = x; allocation = d; }
  }
  return best;
}
