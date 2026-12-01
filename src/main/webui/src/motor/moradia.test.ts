import { describe, expect, it } from "vitest";
import { cet, simulateHousing, loanTable, type HousingConfig } from "./moradia";

const base: HousingConfig = {
  valor: 500_000, entrada: 100_000, custosCompra: 5, juros: 11, prazo: 360, sistema: "sac", seguros: 100, tarifas: 0,
  manutencao: 1, aluguel: 2500, reajuste: 4.5, valorizacao: 4.5, rendimento: 12, anos: 30,
};
const total = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

describe("tabelaFinanciamento", () => {
  const i = Math.pow(1.12, 1 / 12) - 1;
  it("SAC: amortização constante, prestação que cai e saldo zerado", () => {
    const t = loanTable(120_000, 12, 120, "sac");
    expect(t[0].amortization).toBeCloseTo(1000, 8);
    expect(t[0].interest).toBeCloseTo(120_000 * i, 8);
    expect(t[119].payment).toBeCloseTo(1000 * (1 + i), 8);
    expect(t[119].balance).toBeCloseTo(0, 6);
    // juros do SAC = i × F × (n + 1) / 2
    expect(total(t.map(p => p.interest))).toBeCloseTo(i * 120_000 * 121 / 2, 4);
  });
  it("Price: prestação constante e total de juros maior que no SAC", () => {
    const p = loanTable(120_000, 12, 120, "price"), s = loanTable(120_000, 12, 120, "sac");
    expect(p[0].payment).toBeCloseTo(p[119].payment, 6);
    expect(p[119].balance).toBeCloseTo(0, 4);
    expect(total(p.map(x => x.interest))).toBeGreaterThan(total(s.map(x => x.interest)));
  });
  it("sem juros divide igualmente", () => {
    expect(loanTable(1200, 0, 12, "price")[0].payment).toBeCloseTo(100);
  });
});

describe("cet", () => {
  const pay = loanTable(100_000, 12, 120, "price").map(p => p.payment);
  it("sem tarifas nem seguros é a própria taxa de juros", () => expect(cet(100_000, 0, pay)).toBeCloseTo(12, 4));
  it("tarifa e seguro aumentam o CET", () => {
    expect(cet(100_000, 3000, pay)!).toBeGreaterThan(12.5);
    expect(cet(100_000, 0, pay.map(p => p + 50))!).toBeGreaterThan(12.5);
  });
});

describe("simulaMoradia", () => {
  it("quem aluga começa com a entrada e os custos investidos", () => {
    const s = simulateHousing(base)!;
    expect(s.inicial).toBe(125_000);
    expect(s.pontos[0].rentAndInvest).toBe(125_000);
    expect(s.pontos[0].buy).toBe(100_000);
    expect(s.razaoAluguel).toBeCloseTo(0.005);
    expect(s.pontos).toHaveLength(361);
  });
  it("sem juros, rendimento, valorização, custos nem aluguel, comprar à vista empata com guardar o dinheiro", () => {
    const s = simulateHousing({ ...base, entrada: 500_000, custosCompra: 0, seguros: 0, manutencao: 0, aluguel: 0, valorizacao: 0, rendimento: 0, anos: 5 })!;
    expect(s.fim.buy).toBeCloseTo(500_000);
    expect(s.fim.rentAndInvest).toBeCloseTo(500_000);
    expect(s.vencedor).toBe("empate");
  });
  it("no aluguel de equilíbrio os dois terminam iguais; abaixo dele alugar ganha e acima, comprar", () => {
    const e = simulateHousing(base)!.equilibrio!;
    const at = (rent: number) => simulateHousing({ ...base, aluguel: rent })!;
    expect(Math.abs(at(e).fim.rentAndInvest - at(e).fim.buy)).toBeLessThan(1);
    expect(at(e * 0.8).vencedor).toBe("alugar");
    expect(at(e * 1.2).vencedor).toBe("comprar");
  });
  it("horizonte menor que o prazo desconta o saldo devedor", () => {
    const s = simulateHousing({ ...base, anos: 10 })!;
    expect(s.fim.outstandingBalance).toBeCloseTo(400_000 * 2 / 3, 2);
  });
  it("recusa entrada maior que o valor do imóvel", () => expect(simulateHousing({ ...base, entrada: 600_000 })).toBeNull());
});
