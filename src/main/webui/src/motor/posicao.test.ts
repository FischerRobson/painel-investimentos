import { describe, expect, it } from "vitest";
import { serieDaPosicao, ativosComOperacao } from "./posicao";
import type { Operacao, Provento } from "./operacoes";

const compra = (id: string, data: string, qtd: number, preco: number, extra: Partial<Operacao> = {}): Operacao =>
  ({ id, data, tipo: "compra", classe: "acao", ativo: "PETR4", qtd, preco, ...extra });
const venda = (id: string, data: string, qtd: number, preco: number): Operacao =>
  ({ id, data, tipo: "venda", classe: "acao", ativo: "PETR4", qtd, preco });

describe("serieDaPosicao", () => {
  it("acompanha quantidade, valor aplicado, saldo e proventos dia a dia", () => {
    const ops = [compra("1", "2026-01-05", 10, 10), venda("2", "2026-01-08", 4, 12)];
    const proventos: Provento[] = [{ id: "p", data: "2026-01-06", ativo: "PETR4", tipo: "dividendo", valor: 5 }];
    const fech = [
      { data: "2026-01-02", fechamento: 9 },   // antes da primeira compra: fica fora
      { data: "2026-01-05", fechamento: 11 },
      { data: "2026-01-06", fechamento: 12 },
      { data: "2026-01-08", fechamento: 13 },
    ];
    const s = serieDaPosicao(ops, proventos, fech, "PETR4");
    expect(s.map(p => p.data)).toEqual(["2026-01-05", "2026-01-06", "2026-01-08"]);
    expect(s[0]).toMatchObject({ qtd: 10, custo: 100, pm: 10, saldo: 110, proventos: 0 });
    expect(s[1]).toMatchObject({ qtd: 10, custo: 100, proventos: 5, descontado: 95, pmComProventos: 9.5, saldo: 120 });
    // venda de 4 com custo médio de 10: sobram 6 ações a 10 (custo 60)
    expect(s[2]).toMatchObject({ qtd: 6, custo: 60, pm: 10, saldo: 78, proventos: 5, pmComProventos: 9.166666666666666 });
  });

  it("sem operações do ativo, não há série", () => {
    expect(serieDaPosicao([compra("1", "2026-01-05", 10, 10)], [], [{ data: "2026-01-05", fechamento: 11 }], "VALE3")).toEqual([]);
  });
});

describe("ativosComOperacao", () => {
  it("lista quem ainda está na carteira antes dos que já saíram", () => {
    const ops = [compra("1", "2026-01-05", 10, 10), compra("2", "2026-01-06", 3, 5, { ativo: "VALE3" }),
      venda("3", "2026-02-01", 3, 6, ), { ...venda("4", "2026-02-02", 3, 6), ativo: "VALE3" }];
    const lista = ativosComOperacao(ops);
    expect(lista.map(a => a.ativo)).toEqual(["PETR4", "VALE3"]);
    expect(lista[0].qtd).toBe(10 - 3);
    expect(lista[1].qtd).toBe(0);
  });
});
