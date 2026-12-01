import { useSyncExternalStore } from "react";

export type SaveState = { estado: "" | "pendente" | "ok" | "erro"; msg?: string };

let current: SaveState = { estado: "" };
let okTimer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

export const saveStore = {
  get: (): SaveState => current,
  subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
  definir(s: SaveState): void {
    clearTimeout(okTimer);
    current = s;
    listeners.forEach(fn => fn());
    if (s.estado === "ok") okTimer = setTimeout(() => { if (current === s) saveStore.definir({ estado: "" }); }, 2500);
  },
};

const pendingWrites = new Set<() => void>();
export function registerFlush(flush: () => void): void { pendingWrites.add(flush); }
export function flushPendingWrites(): void { pendingWrites.forEach(flush => flush()); }

// Fechar ou esconder a aba não pode perder o que ainda está esperando para ser gravado. O navegador não garante um pedido
// feito durante o fechamento, então, com gravação pendente, ele também pergunta antes de sair.
if (typeof window !== "undefined") {
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushPendingWrites(); });
  window.addEventListener("beforeunload", e => {
    flushPendingWrites();
    if (current.estado === "pendente") e.preventDefault();
  });
}

export const useSaveStatus = (): SaveState => useSyncExternalStore(saveStore.subscribe, saveStore.get);

export const saveText = (s: SaveState): string =>
  ({ pendente: "Salvando…", ok: "Salvo ✓", erro: "Erro ao salvar: " + (s.msg ?? ""), "": "" })[s.estado];
