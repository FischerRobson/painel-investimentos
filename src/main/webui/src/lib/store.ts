// localStorage with the same keys as version 1 (demo, auth_refresh, auth_email, range, comparador...), so existing preferences
// and logins keep working. Reads and writes never throw (private tab, blocked storage).
export const store = {
  get(k: string, fallback: string): string {
    try { return localStorage.getItem(k) ?? fallback; } catch { return fallback; }
  },
  set(k: string, v: string): void {
    try { localStorage.setItem(k, v); } catch { /* no storage: carry on without saving */ }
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
