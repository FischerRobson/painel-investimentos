import { describe, expect, test } from "vitest";
import {
  DEFAULT_FILTER, applyRule, spendingAlerts, committedThisMonth, ruleDate, isRecurring, filterEntries, isFilterActive, generateForMonth, recurringId, shortMonth,
  monthInvestments, projectRecurring, reference, activeRule, ruleFor, addMonthsTo, totalsOf, areaValues, type RecurringDoc, type Month, type RecurringRule,
} from "./budget";
import type { Trade } from "../engine";

const month: Month = {
  incomes: [{ id: "i1", date: "2026-03-05", description: "Salário", amount: 10_000 }],
  expenses: [
    { id: "e1", date: "2026-03-02", description: "Aluguel", amount: 3000, area: "fixedCosts", method: "bill" },
    { id: "e2", date: "2026-03-10", description: "AUTO POSTO MAJOR 123", amount: 250, area: "comfort", method: "creditCard" },
    { id: "e3", date: "2026-03-10", description: "Curso de inglês", amount: 400, area: "education" },
  ],
};
const targets = { targets: { fixedCosts: 50, comfort: 10, pleasures: 10, education: 5, financialFreedom: 25 } };

describe("orçamento", () => {
  test("meses", () => {
    expect(addMonthsTo("2026-01", -1)).toBe("2025-12");
    expect(addMonthsTo("2026-12", 1)).toBe("2027-01");
    expect(shortMonth("2026-03")).toBe("mar/26");
  });

  test("totais e meta × realizado; liberdade financeira = sobra do mês", () => {
    const t = totalsOf(month);
    expect(t).toMatchObject({ income: 10_000, expenses: 3650 });
    const ref = reference(t, targets, [], "2026-03");
    expect(ref).toEqual({ income: 10_000, source: "month" });
    const v = Object.fromEntries(areaValues(t, ref, targets, 1800).map(x => [x.area.id, x]));
    expect(v.fixedCosts).toMatchObject({ goal: 5000, spent: 3000 });
    expect(v.financialFreedom).toMatchObject({ goal: 2500, spent: 1800 });
  });

  test("a renda de referência salva vale mais que as entradas do mês", () => {
    const t = totalsOf(month), ref = reference(t, { ...targets, referenceIncome: 4000 }, [], "2026-03");
    expect(ref).toEqual({ income: 4000, source: "setting" });
    expect(areaValues(t, ref, targets)[0]).toMatchObject({ goal: 2000 });
  });

  test("renda de referência: a salva; senão a do último mês anterior com entradas", () => {
    const empty = totalsOf({ incomes: [], expenses: [] });
    expect(reference(empty, { ...targets, referenceIncome: 8000 }, [], "2026-03")).toEqual({ income: 8000, source: "setting" });
    const summary = [{ month: "2026-01", income: 7000, expenses: 1 }, { month: "2026-02", income: 0, expenses: 1 }, { month: "2026-04", income: 9000, expenses: 1 }];
    expect(reference(empty, targets, summary, "2026-03")).toEqual({ income: 7000, source: "history", month: "2026-01" });
    expect(reference(empty, targets, [], "2026-03").source).toBeNull();
  });

  test("filtros: área esconde entradas; busca sem acento; ordem por valor", () => {
    expect(filterEntries(month, DEFAULT_FILTER).map(x => x.id)).toEqual(["e2", "e3", "i1", "e1"]); // date desc, ties by description
    expect(filterEntries(month, { ...DEFAULT_FILTER, area: "education" }).map(x => x.id)).toEqual(["e3"]);
    expect(filterEntries(month, { ...DEFAULT_FILTER, q: "INGLES" }).map(x => x.id)).toEqual(["e3"]);
    expect(filterEntries(month, { ...DEFAULT_FILTER, sort: "amount-asc", kind: "expense" }).map(x => x.id)).toEqual(["e2", "e3", "e1"]);
    expect(isFilterActive(DEFAULT_FILTER)).toBe(false);
    expect(isFilterActive({ ...DEFAULT_FILTER, sort: "amount-asc" })).toBe(false);
    expect(isFilterActive({ ...DEFAULT_FILTER, method: "pix" })).toBe(true);
  });

  test("regras: a mais específica vence; aplicar renomeia e troca a área", () => {
    const rules = [{ id: "a", match: "posto", description: "Posto" }, { id: "b", match: "Auto Posto Major", description: "Combustível", area: "fixedCosts" as const }];
    expect(ruleFor("auto posto major 123", rules)?.id).toBe("b");
    expect(ruleFor("mercado", rules)).toBeNull();
    const { month: updated, changed } = applyRule(month, rules[1]);
    expect(changed).toBe(1);
    expect(updated.expenses[1]).toMatchObject({ description: "Combustível", area: "fixedCosts" });
    expect(applyRule(updated, rules[1]).changed).toBe(0);
  });
});

const rent: RecurringRule = { id: "alug", kind: "expense", description: "Aluguel", amount: 2400, area: "fixedCosts", method: "bill", day: 5, start: "2026-09" };
const salary: RecurringRule = { id: "sal", kind: "income", description: "Salário", amount: 9800, day: 31, start: "2026-01", end: "2026-12" };
const doc = (rules: RecurringRule[], generated: Record<string, string[]> = {}): RecurringDoc => ({ rules, generated });
const empty: Month = { incomes: [], expenses: [] };

describe("lançamentos recorrentes", () => {
  test("datas e vigência: mês curto usa o último dia; só vale entre início e fim", () => {
    expect(ruleDate(salary, "2026-02")).toBe("2026-02-28");
    expect(ruleDate(salary, "2026-04")).toBe("2026-04-30");
    expect(ruleDate(rent, "2026-11")).toBe("2026-11-05");
    expect(activeRule(rent, "2026-08")).toBe(false);
    expect(activeRule(salary, "2026-12")).toBe(true);
    expect(activeRule(salary, "2027-01")).toBe(false);
    expect(isRecurring(recurringId("alug", "2026-11"))).toBe(true);
    expect(isRecurring("abc123")).toBe(false);
  });

  test("abrir o mês cria os lançamentos que faltam, uma vez só", () => {
    const d = doc([rent, salary]);
    const r = generateForMonth("2026-11", empty, d, "2026-11-23");
    expect(r.created).toBe(2);
    expect(r.month.expenses).toEqual([{ id: "rec-alug-2026-11", date: "2026-11-05", description: "Aluguel", amount: 2400, method: "bill", area: "fixedCosts" }]);
    expect(r.month.incomes[0]).toMatchObject({ id: "rec-sal-2026-11", date: "2026-11-30", amount: 9800 });
    expect(r.rules.sort()).toEqual(["alug", "sal"]);
    // again, with what was already generated: nothing changes
    const again = generateForMonth("2026-11", r.month, doc([rent, salary], { "2026-11": r.rules }), "2026-11-23");
    expect(again.created).toBe(0);
    expect(again.month).toBe(r.month);
  });

  test("lançamento apagado não volta; marcação perdida só registra se o lançamento já existe", () => {
    const deleted = generateForMonth("2026-11", empty, doc([rent], { "2026-11": ["alug"] }), "2026-11-23");
    expect(deleted.created).toBe(0);
    expect(deleted.month.expenses).toEqual([]);
    const alreadyExists: Month = { incomes: [], expenses: [{ id: "rec-alug-2026-11", date: "2026-11-05", description: "Aluguel", amount: 2500, area: "fixedCosts" }] };
    const r = generateForMonth("2026-11", alreadyExists, doc([rent]), "2026-11-23");
    expect(r.created).toBe(0);
    expect(r.rules).toEqual(["alug"]);
    expect(r.month.expenses[0].amount).toBe(2500); // does not overwrite the amount the user adjusted
  });

  test("mês futuro não é criado (é só previsto); meses antes do começo da regra também não", () => {
    expect(generateForMonth("2026-12", empty, doc([rent]), "2026-11-23").created).toBe(0);
    expect(generateForMonth("2026-08", empty, doc([rent]), "2026-11-23").created).toBe(0);
    expect(generateForMonth("2026-10", empty, doc([rent]), "2026-11-23").created).toBe(1); // last month, not opened yet
  });

  test("previsão dos próximos meses: parcelas, recorrentes lançados e previstos, sem contar duas vezes", () => {
    const d = doc([rent, salary]);
    const month: Month = {
      incomes: [],
      expenses: [
        { id: "p1", date: "2026-12-12", description: "Notebook", amount: 389.9, area: "comfort", installment: "4/12" },
        { id: "p2", date: "2026-12-18", description: "Geladeira", amount: 219, area: "fixedCosts", installment: "6/10" },
        { id: "x1", date: "2026-12-20", description: "Presente", amount: 100, area: "pleasures" },
      ],
    };
    expect(projectRecurring(d, "2026-12", month)).toEqual({ inflows: 9800, outflows: 2400 });
    expect(committedThisMonth("2026-12", month, d)).toMatchObject({ installments: 608.9, installmentCount: 2, recurring: 2400, others: 100, total: 3108.9, inflows: 9800 });
    // the rent already entered this month does not come back as projected
    const withRent: Month = { ...month, expenses: [...month.expenses, { id: "rec-alug-2026-12", date: "2026-12-05", description: "Aluguel", amount: 2400, area: "fixedCosts" }] };
    expect(committedThisMonth("2026-12", withRent, d)).toMatchObject({ recurring: 2400, total: 3108.9 });
  });
});

describe("avisos de gasto", () => {
  const targets = { targets: { fixedCosts: 50, comfort: 10, pleasures: 10, education: 5, financialFreedom: 25 } };
  const areasWith = (spending: Partial<Record<string, number>>) => {
    const expensesList = Object.entries(spending).map(([area, amount], i) => ({ id: "e" + i, date: "2026-11-02", description: area, amount: amount!, area: area as never }));
    const month: Month = { incomes: [{ id: "i", date: "2026-11-01", description: "Salário", amount: 10_000 }], expenses: expensesList };
    const t = totalsOf(month), ref = reference(t, targets, [], "2026-11");
    return { areas: areaValues(t, ref, targets), ref };
  };

  test("passou da meta, já usou 80% e ritmo acima da meta, do mais grave para o menos", () => {
    const { areas, ref } = areasWith({ comfort: 1200, pleasures: 850, education: 390 }); // targets: 1000, 1000 and 500
    const warnings = spendingAlerts(areas, ref, "2026-11-23", "2026-11");
    expect(warnings.map(a => [a.area, a.level])).toEqual([["comfort", "estourou"], ["pleasures", "quase"], ["education", "ritmo"]]);
    expect(warnings[0].text).toContain("R$ 200,00 acima");
    expect(warnings[0].text).toContain("faltam 7 dias");
    expect(warnings[1].text).toContain("85% da meta");
    expect(warnings[2].text).toContain("projeção de R$ 508,70");
  });

  test("custos fixos não geram aviso de ritmo, mas estourar vale; só no mês atual e com renda", () => {
    const { areas, ref } = areasWith({ fixedCosts: 2500 }); // half the target on day 10: the pace would be high, but it is a fixed cost
    expect(spendingAlerts(areas, ref, "2026-11-10", "2026-11")).toEqual([]);
    const blewBudget = areasWith({ fixedCosts: 5200 });
    expect(spendingAlerts(blewBudget.areas, blewBudget.ref, "2026-11-10", "2026-11")[0]).toMatchObject({ area: "fixedCosts", level: "estourou" });
    expect(spendingAlerts(blewBudget.areas, blewBudget.ref, "2026-12-01", "2026-11")).toEqual([]); // a past month
    const noIncome = areasWith({});
    expect(spendingAlerts(noIncome.areas, { income: 0, source: null }, "2026-11-10", "2026-11")).toEqual([]);
  });

  test("ritmo só depois do quinto dia e com gasto", () => {
    const { areas, ref } = areasWith({ pleasures: 400 });
    expect(spendingAlerts(areas, ref, "2026-11-04", "2026-11")).toEqual([]);
    expect(spendingAlerts(areas, ref, "2026-11-10", "2026-11")[0]).toMatchObject({ area: "pleasures", level: "ritmo" }); // 400 in 10 days = 1,200 in the month
  });
});

describe("investimentos do mês", () => {
  const op = (o: Partial<Trade> & Pick<Trade, "id" | "data" | "tipo">): Trade => ({ classe: "acao", ativo: "PETR4", valor: 100, ...o } as Trade);
  const ops: Trade[] = [
    op({ id: "c1", data: "2026-03-04", tipo: "compra", valor: 1000 }),
    op({ id: "a1", data: "2026-03-20", tipo: "aplicacao", classe: "rf", ativo: "tesouro", valor: 500 }),
    op({ id: "v1", data: "2026-03-25", tipo: "venda", valor: 300 }),
    op({ id: "r1", data: "2026-03-28", tipo: "resgate", classe: "rf", ativo: "tesouro", valor: 200 }),
    op({ id: "x1", data: "2026-03-10", tipo: "compra", valor: 999 }), // reversed below
    op({ id: "est", data: "2026-03-11", tipo: "estorno", estorna: "x1", valor: 0 }),
    op({ id: "ini", data: "2026-03-01", tipo: "compra", inicial: true, valor: 5000 }), // opening balance: not part of the month
    op({ id: "abr", data: "2026-04-02", tipo: "compra", valor: 700 }), // another month
    op({ id: "dv", data: "2026-03-15", tipo: "desdobramento", fator: 2, valor: 0 }), // evento: não é aporte
  ];

  test("lista só as movimentações do mês, sem estornos nem saldo inicial, da mais recente", () => {
    const r = monthInvestments(ops, "2026-03");
    expect(r.items.map(o => o.id)).toEqual(["r1", "v1", "a1", "c1"]);
  });

  test("aportes, resgates e líquido", () => {
    const r = monthInvestments(ops, "2026-03");
    expect(r).toMatchObject({ contributions: 1500, redemptions: 500, net: 1000 });
  });

  test("mês sem operações", () => {
    expect(monthInvestments(ops, "2025-01")).toEqual({ items: [], contributions: 0, redemptions: 0, net: 0 });
  });
});
