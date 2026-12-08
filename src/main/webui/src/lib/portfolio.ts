// Documento da carteira (/api/carteira): um JSON único por usuário, com controle de versão por ETag.
// Cada PUT manda If-Match com a versão lida (If-None-Match: * quando ainda não existe); se outro dispositivo salvou antes,
// o servidor responde 412 e a página recarrega com a versão mais recente. Alterações seguidas (400 ms) viram um PUT só,
// e os PUTs saem um de cada vez. O documento é guardado inteiro, e cada página troca só o campo dela.
//
// Sem carteira no servidor (404), os dados da versão antiga do painel, que guardava tudo no localStorage, são oferecidos
// para envio (uma vez só por navegador: chave "migrado").
import { useEffect, useSyncExternalStore } from "react";
import { apiFetch, errorText } from "./api";
import { registerFlush, saveStore, saveText, type SaveState } from "./saveStatus";
import { store } from "./store";
import type { Trade, Dividend } from "../engine";

export { saveText, type SaveState };

export type CurrencyHolding = { c: string; q: number };
export type Belonging = {
  id: string; type: string; brand: string; model: string; year: string; apelido: string | null;
  info?: { brand: string; model: string; modelYear: number | string; fuel: string; codeFipe: string };
  last?: { month: string; price: number };
  hist?: Record<string, number>;
};
export type PortfolioDoc = {
  acoesFiis?: unknown[]; cripto?: unknown[]; rendaFixa?: unknown[];
  moedas?: CurrencyHolding[]; bens?: Belonging[];
  preferencias?: Record<string, unknown>;
  operacoes?: Trade[]; proventos?: Dividend[];
  [other: string]: unknown;
};

type State = { doc: PortfolioDoc | null; error: string | null; saveState: SaveState };

const DEBOUNCE_MS = 400;
let state: State = { doc: null, error: null, saveState: { status: "" } };
let etag: string | null = null; // null = ainda não existe no servidor
let loading: Promise<void> | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let queue: Promise<void> = Promise.resolve();
let okTimer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

// Pontos de troca para os testes (o jsdom não deixa trocar location.reload nem confirma alertas)
export const sideEffects = {
  confirm: (msg: string) => confirm(msg),
  onConflict: () => {
    alert("Seus dados foram alterados em outro dispositivo. A página vai recarregar com a versão mais recente.");
    location.reload();
  },
};

function change(partial: Partial<State>): void {
  state = { ...state, ...partial };
  if (partial.saveState) saveStore.set(partial.saveState);
  listeners.forEach(fn => fn());
}
const etagOf = (r: Response) => (r.headers.get("ETag") || "").replace(/"/g, "") || null;

export const portfolioStore = {
  get: (): State => state,
  subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },

  // Carrega uma vez por página aberta. 404 = carteira ainda não criada (documento vazio).
  load(): Promise<void> {
    loading ??= (async () => {
      try {
        let r = await apiFetch("/api/carteira");
        if (r.status === 404 && await uploadLegacyData()) r = await apiFetch("/api/carteira");
        if (r.status === 404) { etag = null; change({ doc: {}, error: null }); return; }
        if (!r.ok) throw new Error(await errorText(r));
        etag = etagOf(r);
        change({ doc: await r.json(), error: null });
      } catch (e) {
        loading = null;
        change({ error: e instanceof Error ? e.message : String(e) });
      }
    })();
    return loading;
  },

  update(fn: (doc: PortfolioDoc) => PortfolioDoc): void {
    if (!state.doc) throw new Error("carteira ainda não carregada");
    change({ doc: fn(state.doc) });
    clearTimeout(timer); timer = undefined;
    clearTimeout(okTimer);
    change({ saveState: { status: "pending" } });
    timer = setTimeout(enqueue, DEBOUNCE_MS);
  },

  // Lê de novo do servidor (depois de importar um backup, que substitui o documento inteiro)
  reload(): Promise<void> {
    clearTimeout(timer); timer = undefined;
    loading = null;
    return portfolioStore.load();
  },

  _reset(): void {
    clearTimeout(timer); timer = undefined; clearTimeout(okTimer);
    state = { doc: null, error: null, saveState: { status: "" } };
    etag = null; loading = null; queue = Promise.resolve();
  },
};

export function browserBackup(): Record<string, unknown> | null {
  const arr = (k: string) => { const v = store.json<unknown>(k, []); return Array.isArray(v) ? v : []; };
  const obj = (k: string) => { const v = store.json<unknown>(k, {}); return v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {}; };
  const b = {
    app: "painel-acoes", versao: 1, acoesFiis: arr("carteira"), cripto: arr("carteira_cripto"), rendaFixa: arr("carteira_rf"),
    moedas: arr("carteira_moedas"), bens: arr("carteira_bens"), historico: obj("historico_patrimonio"),
    listaPainel: store.get("tickers", ""), preferencias: { projecao: obj("projecao"), simulador: obj("simulador") },
  };
  const has = b.acoesFiis.length || b.cripto.length || b.rendaFixa.length || b.moedas.length || b.bens.length || Object.keys(b.historico).length;
  return has ? b : null;
}

// true quando enviou os dados antigos para o servidor
async function uploadLegacyData(): Promise<boolean> {
  if (store.get("migrado", "0") === "1") return false;
  const legacy = browserBackup();
  if (!legacy) return false;
  store.set("migrado", "1");
  if (!sideEffects.confirm("Encontrei uma carteira salva neste navegador (versão antiga).\n\nQuer enviá-la para o servidor? Assim ela fica disponível em qualquer dispositivo.")) return false;
  const r = await apiFetch("/api/backup/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(legacy) });
  if (!r.ok) throw new Error(await errorText(r));
  return true;
}

function enqueue(): void {
  timer = undefined;
  queue = queue.then(persist);
}

registerFlush(() => {
  if (timer === undefined) return;
  clearTimeout(timer);
  enqueue();
});

async function persist(): Promise<void> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (etag) headers["If-Match"] = `"${etag}"`; else headers["If-None-Match"] = "*";
  try {
    const r = await apiFetch("/api/carteira", { method: "PUT", headers, body: JSON.stringify(state.doc) });
    if (r.status === 412) {
      change({ saveState: { status: "error", msg: "conflito" } });
      sideEffects.onConflict();
      return;
    }
    if (!r.ok) throw new Error(await errorText(r));
    etag = etagOf(r);
    change({ saveState: { status: "ok" } });
    okTimer = setTimeout(() => { if (state.saveState.status === "ok") change({ saveState: { status: "" } }); }, 2500);
  } catch (e) {
    change({ saveState: { status: "error", msg: e instanceof Error ? e.message : String(e) } });
  }
}

export function usePortfolio(): State {
  useEffect(() => { void portfolioStore.load(); }, []);
  return useSyncExternalStore(portfolioStore.subscribe, portfolioStore.get);
}
