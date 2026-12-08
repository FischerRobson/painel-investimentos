// Portfolio document (/api/carteira): one JSON per user, versioned by ETag. Each PUT sends If-Match with the version read
// (If-None-Match: * when it does not exist yet); if another device saved first the server answers 412 and the page reloads
// the latest version. Changes within 400 ms become one PUT and PUTs go out one at a time. The document is saved whole and
// each page replaces only its own field.
// Without a portfolio on the server (404), data from the old version of the app (which kept everything in localStorage) is
// offered for upload, once per browser (key "migrado").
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
let etag: string | null = null; // null = does not exist on the server yet
let loading: Promise<void> | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let queue: Promise<void> = Promise.resolve();
let okTimer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

// Hooks for the tests (jsdom cannot replace location.reload or answer confirm dialogs)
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

  // Loads once per page load. 404 = portfolio not created yet (empty document).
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

  // Reads again from the server (after importing a backup, which replaces the whole document)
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

// true when the old data was sent to the server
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
