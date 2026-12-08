// VR (/api/budget/vr): um documento com as contas e os lançamentos, versionado por ETag. Alterações seguidas (400 ms)
// viram um PUT só; se outro dispositivo salvou antes (412), a página recarrega. Mesmo protocolo da carteira.
import { useEffect, useSyncExternalStore } from "react";
import { apiFetch, errorText } from "./api";
import { registerFlush, saveStore } from "./saveStatus";
import type { VoucherAccountData, VoucherMovement } from "../engine";

export type VoucherDoc = { contas: VoucherAccountData[]; movimentos: VoucherMovement[] };
type State = { doc: VoucherDoc | null; error: string | null };

let state: State = { doc: null, error: null };
let etag: string | null = null;
let loading: Promise<void> | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let queue: Promise<void> = Promise.resolve();
const listeners = new Set<() => void>();

export const voucherSideEffects = {
  onConflict: () => {
    alert("O VR foi alterado em outro dispositivo. A página vai recarregar com a versão mais recente.");
    location.reload();
  },
};

const change = (p: Partial<State>) => { state = { ...state, ...p }; listeners.forEach(fn => fn()); };
const etagOf = (r: Response) => (r.headers.get("ETag") || "").replace(/"/g, "") || null;

export const voucherStore = {
  get: () => state,
  subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
  load(): Promise<void> {
    loading ??= (async () => {
      try {
        const r = await apiFetch("/api/budget/vr");
        if (!r.ok) throw new Error(await errorText(r));
        etag = etagOf(r);
        const j = await r.json() as Partial<VoucherDoc>;
        change({ doc: { contas: j.contas ?? [], movimentos: j.movimentos ?? [] }, error: null });
      } catch (e) {
        loading = null;
        change({ error: e instanceof Error ? e.message : String(e) });
      }
    })();
    return loading;
  },
  update(fn: (d: VoucherDoc) => VoucherDoc): void {
    if (!state.doc) return;
    change({ doc: fn(state.doc) });
    clearTimeout(timer); timer = undefined;
    saveStore.set({ status: "pending" });
    timer = setTimeout(enqueue, 400);
  },
  _reset(): void { clearTimeout(timer); timer = undefined; state = { doc: null, error: null }; etag = null; loading = null; queue = Promise.resolve(); },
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
    if (r.status === 412) { saveStore.set({ status: "error", msg: "conflito" }); voucherSideEffects.onConflict(); return; }
    if (!r.ok) throw new Error(await errorText(r));
    etag = etagOf(r);
    saveStore.set({ status: "ok" });
  } catch (e) {
    saveStore.set({ status: "error", msg: e instanceof Error ? e.message : String(e) });
  }
}

export function useMealVoucher(): State {
  useEffect(() => { void voucherStore.load(); }, []);
  return useSyncExternalStore(voucherStore.subscribe, voucherStore.get);
}

