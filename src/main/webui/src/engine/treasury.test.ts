import { describe, expect, it } from "vitest";
import { yearsFromNow, closestTreasury, type TreasuryData, type TreasuryBond } from "./treasury";

const heading = (kind: string, maturityItem: string, buyRate: number | null, sellRate: number | null = buyRate): TreasuryBond => ({
  tipo: kind, vencimento: maturityItem, indexador: kind.includes("IPCA") ? "ipca" : "pre", jurosSemestrais: kind.includes("Juros"),
  taxaCompra: buyRate, taxaVenda: sellRate, puCompra: 1000, puVenda: 999, puBase: 999,
});
const td: TreasuryData = { data: "2026-11-19", titulos: [
  heading("Tesouro Prefixado", "2026-12-01", 13), // matures right after the base date
  heading("Tesouro Prefixado", "2026-11-01", 99), // already matured on the base date
  heading("Tesouro Prefixado", "2029-01-01", 15.04, 15.16),
  heading("Tesouro Prefixado", "2032-01-01", 15.43, 15.55),
  heading("Tesouro IPCA+", "2035-05-15", 7.86),
  heading("Tesouro IPCA+ com Juros Semestrais", "2032-08-15", 7.77),
  heading("Tesouro IPCA+", "2032-08-15", null, 7.94), // sem taxa de compra (fora da venda)
] };

describe("tesouroMaisProximo", () => {
  it("escolhe o vencimento mais próximo do mesmo tipo", () => {
    expect(closestTreasury(td, "Tesouro Prefixado", "2031-06-01")?.vencimento).toBe("2032-01-01");
    expect(closestTreasury(td, "Tesouro Prefixado", "2029-03-01")?.taxaCompra).toBe(15.04);
  });
  it("ignora os já vencidos, os de outro tipo e os sem taxa do lado pedido", () => {
    expect(closestTreasury(td, "Tesouro Prefixado", "2026-01-01")?.vencimento).toBe("2026-12-01");
    expect(closestTreasury(td, "Tesouro IPCA+", "2032-08-15")?.vencimento).toBe("2035-05-15");
    expect(closestTreasury(td, "Tesouro IPCA+", "2032-08-15", "venda")?.vencimento).toBe("2032-08-15");
  });
  it("sem dados ou sem o tipo, não há título", () => {
    expect(closestTreasury(null, "Tesouro Prefixado", "2030-01-01")).toBeNull();
    expect(closestTreasury(td, "Tesouro Educa+", "2030-01-01")).toBeNull();
  });
});

describe("daquiAnos", () => {
  it("soma anos e frações em meses", () => {
    expect(yearsFromNow("2026-11-26", 5)).toBe("2031-11-26");
    expect(yearsFromNow("2026-11-26", 2.5)).toBe("2029-05-26");
  });
});
