// Títulos do Tesouro Direto (/api/tesouro, CSV oficial do Tesouro Transparente): qual título usar como referência de taxa.
export type TreasuryBond = {
  tipo: string; vencimento: string; indexador: "selic" | "ipca" | "pre" | "igpm"; jurosSemestrais: boolean;
  taxaCompra: number | null; taxaVenda: number | null; puCompra: number | null; puVenda: number | null; puBase: number | null;
};
export type TreasuryData = { data: string; titulos: TreasuryBond[]; stale?: string };

const day = (iso: string) => new Date(iso + "T12:00:00").getTime();

// Data AAAA-MM-DD daqui a `anos` anos (fração em meses)
export function yearsFromNow(today: string, years: number): string {
  const d = new Date(today + "T12:00:00");
  d.setMonth(d.getMonth() + Math.round(years * 12));
  return d.toLocaleDateString("sv-SE");
}

// O título do tipo pedido com vencimento mais perto do alvo. Só os que vencem depois da data base e têm a taxa do lado
// pedido: "compra" é a taxa para quem aplica; "venda", a de quem resgata antes do vencimento (é a que vale na marcação).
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
