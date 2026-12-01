// VR como conta: saldo, extrato, resumo mensal, crédito pendente e ritmo do mês
import { describe, expect, test } from "vitest";
import { adjustmentForBalance, pendingCredit, statement, nextCredit, monthlySummary, monthPace, balance, type VoucherAccountData, type VoucherMovement } from "./mealVoucher";

const account: VoucherAccountData = { id: "vr", nome: "VR", creditoMensal: 1000, diaCredito: 1, saldoInicial: 200, dataInicio: "2026-09-30" };
let n = 0;
const mv = (data: string, kind: VoucherMovement["tipo"], amount: number): VoucherMovement => ({ id: String(++n).padStart(3, "0"), conta: "vr", data, tipo: kind, valor: amount });
const ms: VoucherMovement[] = [
  mv("2026-10-01", "credito", 1000), mv("2026-10-05", "gasto", 50), mv("2026-10-20", "gasto", 700), mv("2026-10-21", "estorno", 30),
  mv("2026-11-01", "credito", 1000), mv("2026-11-10", "gasto", 400), mv("2026-11-12", "ajuste", -5.5),
  { id: "x", conta: "outra", data: "2026-11-10", tipo: "gasto", valor: 999 },
];

describe("VR", () => {
  test("saldo = inicial + créditos e estornos − gastos ± ajustes, só da conta", () => {
    expect(balance(account, ms)).toBeCloseTo(200 + 1000 - 50 - 700 + 30 + 1000 - 400 - 5.5);
    expect(balance(account, ms, "2026-10-31")).toBeCloseTo(480);
  });

  test("extrato do mês com o saldo depois de cada lançamento", () => {
    const e = statement(account, ms, "2026-11");
    expect(e.openingBalance).toBeCloseTo(480);
    expect(e.rows.map(l => l.balance)).toEqual([1480, 1080, 1074.5]);
    expect(e.closingBalance).toBeCloseTo(1074.5);
  });

  test("resumo mês a mês, com o saldo acumulado", () => {
    const r = monthlySummary(account, ms, "2026-11");
    expect(r.map(x => x.month)).toEqual(["2026-09", "2026-10", "2026-11"]);
    expect(r[1]).toMatchObject({ credits: 1000, spending: 750, reversals: 30, balance: 480 });
    expect(r[2].balance).toBeCloseTo(1074.5);
  });

  test("crédito pendente: o dia já passou e o crédito do mês não foi lançado", () => {
    expect(pendingCredit(account, ms, "2026-11-23")).toBeNull();
    expect(pendingCredit(account, ms, "2026-12-02")).toBe("2026-12-01");
    expect(pendingCredit({ ...account, diaCredito: 31 }, [], "2027-02-28")).toBe("2027-02-28"); // mês mais curto
    expect(nextCredit(account, "2026-11-23")).toBe("2026-12-01");
  });

  test("ritmo do mês: quanto sobra do crédito e quanto dá por dia até o próximo", () => {
    const r = monthPace(account, ms, "2026-11-23");
    expect(r).toMatchObject({ cameIn: 1000, spent: 400, leftover: 600, nextCredit: "2026-12-01", days: 8 });
    expect(r.perDay).toBeCloseTo(75);
  });

  test("ajuste para bater com o app", () => {
    expect(adjustmentForBalance(1074.5, 1070)).toBe(-4.5);
  });
});
