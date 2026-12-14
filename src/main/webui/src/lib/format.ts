export const brl = (v: number | null | undefined, d = 2): string =>
  v == null ? "—" : v.toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d });

export const money = (v: number | null | undefined): string => v == null ? "—" : "R$ " + brl(v);

export const pct = (v: number | null | undefined, d = 2): string =>
  v == null || !isFinite(v) ? "—" : (v > 0 ? "+" : "") + brl(v, d) + "%";

// Large values abbreviated: 1,23 mi, 4,5 mil
export function big(v: number | null | undefined): string {
  if (v == null) return "—";
  const a = Math.abs(v);
  if (a >= 1e12) return brl(v / 1e12, 2) + " tri";
  if (a >= 1e9) return brl(v / 1e9, 2) + " bi";
  if (a >= 1e6) return brl(v / 1e6, 2) + " mi";
  if (a >= 1e3) return brl(v / 1e3, 1) + " mil";
  return brl(v, 0);
}

export const fmtDate = (ms: number, withYear = true): string =>
  new Date(ms).toLocaleDateString("pt-BR", withYear ? { day: "2-digit", month: "2-digit", year: "2-digit" } : { day: "2-digit", month: "short" });

export const signCls = (v: number): "up" | "down" | "muted" => v > 0 ? "up" : v < 0 ? "down" : "muted";
export const arrow = (v: number): string => v > 0 ? "▲" : v < 0 ? "▼" : "•";

// Fundamentus uses 0 when it has no data
export const nz = (v: number | null | undefined): number | null => v == null || v === 0 ? null : v;

export const parseTickers = (s: string) =>
  [...new Set(s.split(/[,\s;]+/).map(t => t.trim().toUpperCase().replace(/\.SA$/, "")).filter(Boolean))];

export const signSymbol = (v: number): string => v >= 0.005 ? "+" : v <= -0.005 ? "−" : "";
export const signedMoney = (v: number | null | undefined): string => v == null ? "—" : signSymbol(v) + money(Math.abs(v));
// Quantity with as many decimals as it has (up to 8): 10, 0,5, 0,00012345
export const quantity = (q: number): string => brl(q, q % 1 ? Math.min(8, String(q).split(".")[1]?.length ?? 2) : 0);
