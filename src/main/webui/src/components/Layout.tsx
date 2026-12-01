import { useStoredFlag } from "../lib/useStoredFlag";
import { useEffect, useState, useSyncExternalStore } from "react";
import { NavLink, Outlet, useLocation } from "react-router";
import { ErrorBoundary } from "./ErrorBoundary";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { PAGES } from "../rotas";
import { ICONS } from "./icons";
import { DEMO, toggleDemo } from "../lib/store";
import { apiFetch, getJson, logout, offlineStore, type Session } from "../lib/api";
import { portfolioStore } from "../lib/carteira";
import { saveText, useSaveStatus } from "../lib/salvar";
import { Input } from "./Fields";

const SOURCES = "Cotação: brapi.dev · Indicadores: Fundamentus · Histórico e proventos: Yahoo Finance · Cripto: CoinGecko · Taxas: Banco Central";
const FIFTEEN_MIN = 15 * 60 * 1000;

export function Layout({ sessao: session }: { sessao: Session }) {
  const { pathname } = useLocation();
  return (
    <div className="wrap">
      <header>
        <div>
          <h1>Meus Investimentos</h1>
          <div className="sub">{SOURCES}</div>
        </div>
        <div className="head-r">
          <LastUpdated />
          <AssetCachePanel />
          <SaveStatus />
          <AppVersion />
          {session.loginAtivo && !DEMO && ( // ao mostrar para alguém, o e-mail não aparece
            <div className="status">
              <span>{session.email}</span> · <a href="#" onClick={e => { e.preventDefault(); logout(); }}>Sair</a>
            </div>
          )}
          <button type="button" className="demo-btn" title="Mostra o app com dados fictícios, sem expor os seus" onClick={toggleDemo}>
            {DEMO ? "Sair da demonstração" : "Modo demonstração"}
          </button>
          <AutoRefresh />
        </div>
      </header>
      {DEMO && (
        <div className="demo-bar" role="status">
          <span>Modo demonstração: todos os dados são fictícios e nada do que você fizer será salvo.</span>
          <button type="button" onClick={toggleDemo}>Sair da demonstração</button>
        </div>
      )}
      <nav className="nav" aria-label="Páginas">
        {PAGES.map(p => (
          <NavLink key={p.id} to={p.caminho} className={({ isActive }) => isActive ? "on" : undefined}>
            {ICONS[p.id]}{p.titulo}
          </NavLink>
        ))}
      </nav>
      <OfflineNotice />
      <main>
        <ErrorBoundary key={pathname}>
          <Outlet />
        </ErrorBoundary>
      </main>
    </div>
  );
}

function AppVersion() {
  const { data } = useQuery({
    queryKey: ["versao"],
    queryFn: async () => (await (await fetch("/api/version")).json()) as { version?: string },
    staleTime: Infinity,
  });
  return data?.version ? <div className="status" title="Versão da API">v{data.version}</div> : null;
}

function AutoRefresh() {
  const [enabled, setEnabled] = useStoredFlag("auto", "0");
  const qc = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    const t = setInterval(() => qc.invalidateQueries(), FIFTEEN_MIN);
    return () => clearInterval(t);
  }, [enabled, qc]);
  return (
    <label className="status">
      <Input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} /> atualizar a cada 15 min
    </label>
  );
}

type StatusCache = { itens: number; maisAntiga: number | null; maisRecente: number | null };

function age(ms: number): string {
  const min = Math.max(0, Math.round((Date.now() - ms) / 60_000));
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `há ${h} h`;
  return `há ${Math.round(h / 24)} dias`;
}

function AssetCachePanel() {
  const qc = useQueryClient();
  const [clearing, setClearing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const { data, error } = useQuery({
    queryKey: ["cache-ativos"],
    queryFn: () => getJson<StatusCache>("/api/cache/ativos"),
    refetchInterval: 60_000,
  });
  if (DEMO) return null;

  async function clearAll() {
    setClearing(true);
    setActionError(null);
    try {
      const r = await apiFetch("/api/cache/ativos", { method: "DELETE" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.error) throw new Error(j.error ?? "HTTP " + r.status);
      await qc.invalidateQueries();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setClearing(false);
    }
  }

  let text: string;
  if (error) text = "Cache indisponível";
  else if (!data) text = "";
  else if (data.itens === 0) text = "Cache vazio";
  else text = `Cache: ${data.itens} ${data.itens === 1 ? "ativo" : "ativos"}, de ${age(data.maisRecente!)} a ${age(data.maisAntiga!)}`;

  return (
    <div className="status" title="Cotações guardadas no S3; a cópia some em 7 dias">
      {text && <span>{text} </span>}
      <button type="button" className="demo-btn" onClick={clearAll} disabled={clearing}>
        {clearing ? "Limpando…" : "Limpar cache"}
      </button>
      {actionError && <span role="alert"> {actionError}</span>}
    </div>
  );
}

function OfflineNotice() {
  const offline = useSyncExternalStore(offlineStore.subscribe, offlineStore.get);
  if (!offline) return null;
  const d = offline.salvoEm;
  const when = d ? ` em ${d.toLocaleDateString("pt-BR")} às ${d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}` : "";
  return <div className="offline" role="status">Sem internet: mostrando os dados salvos{when}. Alterações não serão salvas.</div>;
}

function SaveStatus() {
  const s = useSaveStatus();
  return <div className={"status " + s.estado} aria-live="polite">{saveText(s)}</div>;
}

function LastUpdated() {
  const qc = useQueryClient();
  const [time, setTime] = useState<string | null>(null);
  useEffect(() => {
    const now = () => setTime(new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }));
    let portfolioLoaded = !!portfolioStore.get().doc;
    if (portfolioLoaded) now();
    const dropQuery = qc.getQueryCache().subscribe(ev => {
      if (ev.type === "updated" && ev.action.type === "success" && !["versao", "glossario", "cache-ativos"].includes(String(ev.query.queryKey[0]))) now(); // só dados do servidor
    });
    const dropPortfolio = portfolioStore.subscribe(() => {
      if (!portfolioLoaded && portfolioStore.get().doc) { portfolioLoaded = true; now(); }
    });
    return () => { dropQuery(); dropPortfolio(); };
  }, [qc]);
  return <div className="status">{time && "Atualizado às " + time}</div>;
}
