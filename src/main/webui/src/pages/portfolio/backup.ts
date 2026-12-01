// Backup do painel: exporta um JSON com tudo (carteira, histórico, posições diárias, orçamento e preferências) e importa
// substituindo os dados salvos no servidor (/api/backup/import). As posições diárias vão em lotes por /api/backup/positions.
// Formato: app "painel-acoes", versao 1; posicoes e preferenciasNavegador não existem em backups antigos.
import { apiFetch, errorText } from "../../lib/api";
import { portfolioStore } from "../../lib/portfolio";
import { DEMO, store } from "../../lib/store";
import { DEFAULT_LIST } from "../assets/AssetsPage";
import { todayIso } from "../../lib/todayIso";

// Preferências das ferramentas que ficam só neste navegador (usePreferencia)
export const BROWSER_PREFS = ["ipcaPre", "comparador", "marcacao", "analisador", "planejador"];
const DAYS_PER_BATCH = 30; // PositionsBatch.MAX_DAYS no servidor

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

async function readPositions(): Promise<unknown[]> {
  const days: unknown[] = [];
  let after: string | null = null;
  do {
    const r: Response = await apiFetch("/api/backup/positions" + (after ? `?after=${after}` : ""));
    if (!r.ok) throw new Error(await errorText(r));
    const batch: { days: unknown[]; next?: string | null } = await r.json();
    days.push(...batch.days);
    after = batch.next ?? null;
  } while (after);
  return days;
}

function browserPreferences(): Record<string, unknown> {
  return Object.fromEntries(BROWSER_PREFS.map(k => [k, store.json<unknown>(k, null)] as const).filter(([, v]) => isObject(v)));
}

async function send(url: string, body: unknown): Promise<void> {
  const r = await apiFetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(await errorText(r));
}

export async function exportBackup(history: Record<string, unknown>): Promise<void> {
  const doc = portfolioStore.get().doc;
  if (!doc) return;
  let budget: unknown;
  let positions: unknown[];
  try {
    const r = await apiFetch("/api/backup");
    if (!r.ok) throw new Error(await errorText(r));
    budget = (await r.json()).budget;
    positions = await readPositions();
  } catch (e) { return alert("Não foi possível gerar o backup completo: " + (e as Error).message); }
  const prefs = doc.preferencias ?? {};
  const watchlist = typeof prefs.listaPainel === "string" && prefs.listaPainel.trim() ? prefs.listaPainel : DEFAULT_LIST;
  const payload = {
    app: "painel-acoes", versao: 1, exportadoEm: new Date().toISOString(),
    acoesFiis: doc.acoesFiis ?? [], cripto: doc.cripto ?? [], rendaFixa: doc.rendaFixa ?? [], moedas: doc.moedas ?? [], bens: doc.bens ?? [],
    historico: history, listaPainel: watchlist, operacoes: doc.operacoes ?? [], proventos: doc.proventos ?? [],
    preferencias: { ...prefs, listaPainel: watchlist }, budget, posicoes: positions, preferenciasNavegador: browserPreferences(),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `carteira-backup-${todayIso()}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

type Backup = { app?: string; historico?: Record<string, unknown>; [list: string]: unknown };

// true quando o servidor aceitou o backup (a página precisa recarregar a carteira)
export async function importBackup(file: File): Promise<boolean> {
  if (DEMO) { alert("Importar backup não está disponível no modo demonstração."); return false; }
  let d: Backup;
  try { d = JSON.parse(await file.text()); } catch { alert("Esse arquivo não é um backup válido (JSON inválido)."); return false; }
  if (!d || d.app !== "painel-acoes") { alert("Esse arquivo não parece ser um backup deste painel."); return false; }
  const n = (k: string) => Array.isArray(d[k]) ? (d[k] as unknown[]).length : 0;
  const summary = `${n("acoesFiis")} ações/FIIs, ${n("cripto")} cripto, ${n("rendaFixa")} títulos de renda fixa, ${n("moedas")} moedas, ${n("bens")} bens, ${n("operacoes")} operações, ${n("proventos")} proventos, ${Object.keys(d.historico || {}).length} dias de histórico e ${n("posicoes")} dias de posições`;
  if (!confirm(`Importar backup com ${summary}?\n\nIsso SUBSTITUI todos os seus dados salvos no servidor.`)) return false;
  const { posicoes: positions, preferenciasNavegador: browserPrefs, ...principal } = d;
  try {
    await send("/api/backup/import", principal);
  } catch (e) { alert("O servidor recusou o backup: " + (e as Error).message); return false; }
  if (isObject(browserPrefs)) {
    for (const k of BROWSER_PREFS) {
      const v = browserPrefs[k];
      if (isObject(v)) store.set(k, JSON.stringify(v));
    }
  }
  const days = Array.isArray(positions) ? positions : [];
  try {
    for (let i = 0; i < days.length; i += DAYS_PER_BATCH) await send("/api/backup/positions", { days: days.slice(i, i + DAYS_PER_BATCH) });
  } catch (e) {
    alert("O backup foi importado, mas as posições diárias falharam: " + (e as Error).message + "\n\nImporte o mesmo arquivo de novo para completar.");
  }
  return true;
}
