// localStorage com as mesmas chaves da versão 1 (demo, auth_refresh, auth_email, range, comparador...), para que as
// preferências e o login de quem já usava o painel continuem valendo. Leitura e escrita nunca lançam erro
// (aba anônima, armazenamento bloqueado).
export const store = {
  get(k: string, fallback: string): string {
    try { return localStorage.getItem(k) ?? fallback; } catch { return fallback; }
  },
  set(k: string, v: string): void {
    try { localStorage.setItem(k, v); } catch { /* sem armazenamento: segue sem guardar */ }
  },
  json<T>(k: string, fallback: T): T {
    try { return JSON.parse(store.get(k, "")) ?? fallback; } catch { return fallback; }
  },
};

export const DEMO = store.get("demo", "0") === "1";

export function toggleDemo(): void {
  store.set("demo", DEMO ? "0" : "1");
  location.reload();
}
