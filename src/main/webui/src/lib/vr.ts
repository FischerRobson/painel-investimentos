// VR (/api/budget/vr): um documento com as contas e os lançamentos, versionado por ETag. Alterações seguidas (400 ms)
// viram um PUT só; se outro dispositivo salvou antes (412), a página recarrega. Mesmo protocolo da carteira.
import { useEffect, useSyncExternalStore } from "react";
import { apiFetch, errorText } from "./api";
import { registerFlush, saveStore } from "./salvar";
import type { VoucherAccountData, VoucherMovement } from "../motor";

export type VoucherDoc = { contas: VoucherAccountData[]; movimentos: VoucherMovement[] };
type State = { doc: VoucherDoc | null; erro: string | null };

let state: State = { doc: null, erro: null };
let etag: string | null = null;
let loading: Promise<void> | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let queue: Promise<void> = Promise.resolve();
const listeners = new Set<() => void>();

export const voucherSideEffects = {
  conflito: () => {
    alert("O VR foi alterado em outro dispositivo. A página vai recarregar com a versão mais recente.");
    location.reload();
  },
};

const change = (p: Partial<State>) => { state = { ...state, ...p }; listeners.forEach(fn => fn()); };
const etagOf = (r: Response) => (r.headers.get("ETag") || "").replace(/"/g, "") || null;

export const voucherStore = {
  get: () => state,
  subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
  carregar(): Promise<void> {
    loading ??= (async () => {
      try {
        const r = await apiFetch("/api/budget/vr");
        if (!r.ok) throw new Error(await errorText(r));
        etag = etagOf(r);
        const j = await r.json() as Partial<VoucherDoc>;
        change({ doc: { contas: j.contas ?? [], movimentos: j.movimentos ?? [] }, erro: null });
      } catch (e) {
        loading = null;
        change({ erro: e instanceof Error ? e.message : String(e) });
      }
    })();
    return loading;
  },
  atualizar(fn: (d: VoucherDoc) => VoucherDoc): void {
    if (!state.doc) return;
    change({ doc: fn(state.doc) });
    clearTimeout(timer); timer = undefined;
    saveStore.definir({ estado: "pendente" });
    timer = setTimeout(enqueue, 400);
  },
  _reiniciar(): void { clearTimeout(timer); timer = undefined; state = { doc: null, erro: null }; etag = null; loading = null; queue = Promise.resolve(); },
};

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
  const headers: Record<string, string> = { "Content-Type": "application/json", ...(etag ? { "If-Match": `"${etag}"` } : { "If-None-Match": "*" }) };
  try {
    const r = await apiFetch("/api/budget/vr", { method: "PUT", headers, body: JSON.stringify(state.doc) });
    if (r.status === 412) { saveStore.definir({ estado: "erro", msg: "conflito" }); voucherSideEffects.conflito(); return; }
    if (!r.ok) throw new Error(await errorText(r));
    etag = etagOf(r);
    saveStore.definir({ estado: "ok" });
  } catch (e) {
    saveStore.definir({ estado: "erro", msg: e instanceof Error ? e.message : String(e) });
  }
}

export function useMealVoucher(): State {
  useEffect(() => { void voucherStore.carregar(); }, []);
  return useSyncExternalStore(voucherStore.subscribe, voucherStore.get);
}

