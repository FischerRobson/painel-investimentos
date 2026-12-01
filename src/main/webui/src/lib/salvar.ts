import { useSyncExternalStore } from "react";

export type EstadoSalvar = { estado: "" | "pendente" | "ok" | "erro"; msg?: string };

let atual: EstadoSalvar = { estado: "" };
let okTimer: ReturnType<typeof setTimeout> | undefined;
const ouvintes = new Set<() => void>();

export const salvarStore = {
  get: (): EstadoSalvar => atual,
  subscribe(fn: () => void) { ouvintes.add(fn); return () => { ouvintes.delete(fn); }; },
  definir(s: EstadoSalvar): void {
    clearTimeout(okTimer);
    atual = s;
    ouvintes.forEach(fn => fn());
    if (s.estado === "ok") okTimer = setTimeout(() => { if (atual === s) salvarStore.definir({ estado: "" }); }, 2500);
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
    if (atual.estado === "pendente") e.preventDefault();
  });
}

export const useSaveStatus = (): EstadoSalvar => useSyncExternalStore(salvarStore.subscribe, salvarStore.get);

export const textoSalvar = (s: EstadoSalvar): string =>
  ({ pendente: "Salvando…", ok: "Salvo ✓", erro: "Erro ao salvar: " + (s.msg ?? ""), "": "" })[s.estado];
