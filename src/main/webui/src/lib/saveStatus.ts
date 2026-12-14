import { useSyncExternalStore } from "react";

export type SaveState = { status: "" | "pending" | "ok" | "error"; msg?: string };

let current: SaveState = { status: "" };
let okTimer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

export const saveStore = {
  get: (): SaveState => current,
  subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
  set(s: SaveState): void {
    clearTimeout(okTimer);
    current = s;
    listeners.forEach(fn => fn());
    if (s.status === "ok") okTimer = setTimeout(() => { if (current === s) saveStore.set({ status: "" }); }, 2500);
  },
};

const pendingWrites = new Set<() => void>();
export function registerFlush(flush: () => void): void { pendingWrites.add(flush); }
export function flushPendingWrites(): void { pendingWrites.forEach(flush => flush()); }

// Closing or hiding the tab must not lose what is still waiting to be saved. The browser does not guarantee a request made
// while closing, so with a pending save it also asks before leaving.
if (typeof window !== "undefined") {
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushPendingWrites(); });
  window.addEventListener("beforeunload", e => {
    flushPendingWrites();
    if (current.status === "pending") e.preventDefault();
  });
}

export const useSaveStatus = (): SaveState => useSyncExternalStore(saveStore.subscribe, saveStore.get);

export const saveText = (s: SaveState): string =>
  ({ pending: "Salvando…", ok: "Salvo ✓", error: "Erro ao salvar: " + (s.msg ?? ""), "": "" })[s.status];
