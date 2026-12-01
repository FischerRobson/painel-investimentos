// Persistência da carteira: ETag, PUT agrupado, conflito 412 e preservação dos campos que a página não conhece.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { portfolioStore, sideEffects, saveText } from "./portfolio";

type Put = { headers: Headers; body: unknown };

let puts: Put[];
let getResp: () => Response;
let putResp: () => Response;

beforeEach(() => {
  vi.useFakeTimers();
  portfolioStore._reset();
  puts = [];
  getResp = () => Response.json({ acoesFiis: [{ t: "ITSA4", q: 10 }], moedas: [], preferencias: { x: 1 }, campoNovo: "manter" }, { headers: { ETag: '"v1"' } });
  putResp = () => new Response(null, { status: 200, headers: { ETag: `"v${puts.length + 1}"` } });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    if (url === "/api/auth/config") return Response.json({ enabled: false });
    if (init.method === "PUT") { puts.push({ headers: new Headers(init.headers), body: JSON.parse(String(init.body)) }); return putResp(); }
    return getResp();
  }));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

// Espera o debounce de 400 ms e a gravação
async function persist() {
  await vi.advanceTimersByTimeAsync(450);
}

describe("carteiraStore", () => {
  test("carrega uma vez só, mesmo com várias páginas pedindo", async () => {
    await Promise.all([portfolioStore.load(), portfolioStore.load()]);
    expect(vi.mocked(fetch).mock.calls.filter(c => c[0] === "/api/carteira")).toHaveLength(1);
    expect(portfolioStore.get().doc?.campoNovo).toBe("manter");
  });

  test("alterações seguidas viram um PUT só, com If-Match da versão lida e o documento inteiro", async () => {
    await portfolioStore.load();
    portfolioStore.update(d => ({ ...d, moedas: [{ c: "USD", q: 100 }] }));
    expect(saveText(portfolioStore.get().saveState)).toBe("Salvando…");
    await vi.advanceTimersByTimeAsync(200);
    portfolioStore.update(d => ({ ...d, moedas: [...(d.moedas ?? []), { c: "EUR", q: 50 }] }));
    await persist();
    expect(puts).toHaveLength(1);
    expect(puts[0].headers.get("If-Match")).toBe('"v1"');
    expect(puts[0].body).toEqual({
      acoesFiis: [{ t: "ITSA4", q: 10 }], preferencias: { x: 1 }, campoNovo: "manter",
      moedas: [{ c: "USD", q: 100 }, { c: "EUR", q: 50 }],
    });
    expect(saveText(portfolioStore.get().saveState)).toBe("Salvo ✓");
    await vi.advanceTimersByTimeAsync(2600);
    expect(saveText(portfolioStore.get().saveState)).toBe("");
  });

  test("o próximo PUT usa o ETag devolvido pelo anterior", async () => {
    await portfolioStore.load();
    portfolioStore.update(d => ({ ...d, moedas: [{ c: "USD", q: 1 }] }));
    await persist();
    portfolioStore.update(d => ({ ...d, moedas: [{ c: "USD", q: 2 }] }));
    await persist();
    expect(puts.map(p => p.headers.get("If-Match"))).toEqual(['"v1"', '"v2"']);
  });

  test("carteira que ainda não existe (404) começa vazia e o primeiro PUT manda If-None-Match: *", async () => {
    getResp = () => new Response(null, { status: 404 });
    await portfolioStore.load();
    expect(portfolioStore.get().doc).toEqual({});
    portfolioStore.update(d => ({ ...d, bens: [] }));
    await persist();
    expect(puts[0].headers.get("If-None-Match")).toBe("*");
    expect(puts[0].headers.has("If-Match")).toBe(false);
  });

  test("412: outro dispositivo salvou antes, avisa e recarrega", async () => {
    const conflict = vi.spyOn(sideEffects, "onConflict").mockImplementation(() => {});
    putResp = () => new Response(null, { status: 412 });
    await portfolioStore.load();
    portfolioStore.update(d => ({ ...d, moedas: [] }));
    await persist();
    expect(conflict).toHaveBeenCalledOnce();
    expect(saveText(portfolioStore.get().saveState)).toBe("Erro ao salvar: conflito");
  });

  test("erro do servidor aparece no estado de salvamento", async () => {
    putResp = () => Response.json({ error: "documento grande demais" }, { status: 400 });
    await portfolioStore.load();
    portfolioStore.update(d => ({ ...d, moedas: [] }));
    await persist();
    expect(saveText(portfolioStore.get().saveState)).toBe("Erro ao salvar: documento grande demais");
  });

  test("falha ao carregar guarda o erro e deixa tentar de novo", async () => {
    getResp = () => Response.json({ error: "fora do ar" }, { status: 503 });
    await portfolioStore.load();
    expect(portfolioStore.get().error).toBe("fora do ar");
    getResp = () => Response.json({ moedas: [] }, { headers: { ETag: '"v9"' } });
    await portfolioStore.load();
    expect(portfolioStore.get().doc).toEqual({ moedas: [] });
  });

  test("não deixa alterar antes de carregar", () => {
    expect(() => portfolioStore.update(d => d)).toThrow("carteira ainda não carregada");
  });
});

describe("dados da versão antiga (localStorage)", () => {
  afterEach(() => localStorage.clear());

  test("sem carteira no servidor, oferece enviar e envia como backup uma vez só", async () => {
    localStorage.setItem("carteira", JSON.stringify([{ t: "ITSA4", q: 10 }]));
    localStorage.setItem("tickers", "ITSA4");
    let exists = false;
    const posts: unknown[] = [];
    getResp = () => exists ? Response.json({ acoesFiis: [{ t: "ITSA4", q: 10 }] }, { headers: { ETag: '"v1"' } }) : new Response(null, { status: 404 });
    vi.mocked(fetch).mockImplementation(async (url, init = {}) => {
      if (url === "/api/backup/import") { posts.push(JSON.parse(String(init.body))); exists = true; return new Response(null, { status: 204 }); }
      return getResp();
    });
    const questions: string[] = [];
    sideEffects.confirm = m => { questions.push(m); return true; };
    await portfolioStore.load();
    expect(questions).toHaveLength(1);
    expect(posts[0]).toMatchObject({ app: "painel-acoes", acoesFiis: [{ t: "ITSA4", q: 10 }], listaPainel: "ITSA4" });
    expect(portfolioStore.get().doc?.acoesFiis).toEqual([{ t: "ITSA4", q: 10 }]);
    expect(localStorage.getItem("migrado")).toBe("1");

    exists = false;
    await portfolioStore.reload();
    expect(questions).toHaveLength(1); // não pergunta de novo
    expect(portfolioStore.get().doc).toEqual({});
  });

  test("sem dados antigos, não pergunta nada", async () => {
    getResp = () => new Response(null, { status: 404 });
    sideEffects.confirm = () => { throw new Error("não deveria perguntar"); };
    await portfolioStore.load();
    expect(portfolioStore.get().doc).toEqual({});
  });
});
