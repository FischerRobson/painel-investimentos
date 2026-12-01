// Moldura de todas as páginas: cabeçalho, aviso do modo demonstração, menu e aviso de offline.
import { useEffect, useState, useSyncExternalStore } from "react";
import { NavLink, Outlet } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { PAGINAS } from "../rotas";
import { ICONES } from "./icons";
import { DEMO, alternarDemo, store } from "../lib/store";
import { apiFetch, getJson, logout, offlineStore, type Sessao } from "../lib/api";
import { carteiraStore } from "../lib/carteira";
import { textoSalvar, useSaveStatus } from "../lib/salvar";
import { Input } from "./Fields";

const FONTES = "Cotação: brapi.dev · Indicadores: Fundamentus · Histórico e proventos: Yahoo Finance · Cripto: CoinGecko · Taxas: Banco Central";
const QUINZE_MIN = 15 * 60 * 1000;

export function Layout({ sessao }: { sessao: Sessao }) {
  return (
    <div className="wrap">
      <header>
        <div>
          <h1>Meus Investimentos</h1>
          <div className="sub">{FONTES}</div>
        </div>
        <div className="head-r">
          <LastUpdated />
          <AssetCachePanel />
          <SaveStatus />
          <AppVersion />
          {sessao.loginAtivo && !DEMO && ( // ao mostrar para alguém, o e-mail não aparece
            <div className="status">
              <span>{sessao.email}</span> · <a href="#" onClick={e => { e.preventDefault(); logout(); }}>Sair</a>
            </div>
          )}
          <button type="button" className="demo-btn" title="Mostra o app com dados fictícios, sem expor os seus" onClick={alternarDemo}>
            {DEMO ? "Sair da demonstração" : "Modo demonstração"}
          </button>
          <AutoRefresh />
        </div>
      </header>
      {DEMO && (
        <div className="demo-bar" role="status">
          <span>Modo demonstração: todos os dados são fictícios e nada do que você fizer será salvo.</span>
          <button type="button" onClick={alternarDemo}>Sair da demonstração</button>
        </div>
      )}
      <nav className="nav" aria-label="Páginas">
        {PAGINAS.map(p => (
          <NavLink key={p.id} to={p.caminho} className={({ isActive }) => isActive ? "on" : undefined}>
            {ICONES[p.id]}{p.titulo}
          </NavLink>
        ))}
      </nav>
      <OfflineNotice />
      <main>
        <Outlet />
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

// "Atualizar a cada 15 min": recarrega todas as consultas abertas (cotações, taxas...) enquanto ligado.
function AutoRefresh() {
  const [ligado, setLigado] = useState(() => store.get("auto", "0") === "1");
  const qc = useQueryClient();
  useEffect(() => {
    store.set("auto", ligado ? "1" : "0");
    if (!ligado) return;
    const t = setInterval(() => qc.invalidateQueries(), QUINZE_MIN);
    return () => clearInterval(t);
  }, [ligado, qc]);
  return (
    <label className="status">
      <Input type="checkbox" checked={ligado} onChange={e => setLigado(e.target.checked)} /> atualizar a cada 15 min
    </label>
  );
}

type StatusCache = { itens: number; maisAntiga: number | null; maisRecente: number | null };

// "há 5 min", "há 3 h", "há 2 dias"
function idade(ms: number): string {
  const min = Math.max(0, Math.round((Date.now() - ms) / 60_000));
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `há ${h} h`;
  return `há ${Math.round(h / 24)} dias`;
}

// Idade do cache dos ativos (cotações guardadas no S3) e botão para apagar e buscar de novo nas fontes
function AssetCachePanel() {
  const qc = useQueryClient();
  const [limpando, setLimpando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const { data, error } = useQuery({
    queryKey: ["cache-ativos"],
    queryFn: () => getJson<StatusCache>("/api/cache/ativos"),
    refetchInterval: 60_000,
  });
  if (DEMO) return null;

  async function limpar() {
    setLimpando(true);
    setErro(null);
    try {
      const r = await apiFetch("/api/cache/ativos", { method: "DELETE" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.error) throw new Error(j.error ?? "HTTP " + r.status);
      await qc.invalidateQueries(); // as telas abertas buscam de novo
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setLimpando(false);
    }
  }

  let texto: string;
  if (error) texto = "Cache indisponível";
  else if (!data) texto = "";
  else if (data.itens === 0) texto = "Cache vazio";
  else texto = `Cache: ${data.itens} ${data.itens === 1 ? "ativo" : "ativos"}, de ${idade(data.maisRecente!)} a ${idade(data.maisAntiga!)}`;

  return (
    <div className="status" title="Cotações guardadas no S3; a cópia some em 7 dias">
      {texto && <span>{texto} </span>}
      <button type="button" className="demo-btn" onClick={limpar} disabled={limpando}>
        {limpando ? "Limpando…" : "Limpar cache"}
      </button>
      {erro && <span role="alert"> {erro}</span>}
    </div>
  );
}

function OfflineNotice() {
  const offline = useSyncExternalStore(offlineStore.subscribe, offlineStore.get);
  if (!offline) return null;
  const d = offline.salvoEm;
  const quando = d ? ` em ${d.toLocaleDateString("pt-BR")} às ${d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}` : "";
  return <div className="offline" role="status">Sem internet: mostrando os dados salvos{quando}. Alterações não serão salvas.</div>;
}

// "Salvando…", "Salvo ✓" ou o erro da última gravação da carteira
function SaveStatus() {
  const s = useSaveStatus();
  return <div className={"status " + s.estado} aria-live="polite">{textoSalvar(s)}</div>;
}

// "Atualizado às 14:32": hora da última consulta que terminou com sucesso 
function LastUpdated() {
  const qc = useQueryClient();
  const [hora, setHora] = useState<string | null>(null);
  useEffect(() => {
    const agora = () => setHora(new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }));
    let carteiraCarregada = !!carteiraStore.get().doc;
    if (carteiraCarregada) agora();
    const tirarQuery = qc.getQueryCache().subscribe(ev => {
      if (ev.type === "updated" && ev.action.type === "success" && !["versao", "glossario", "cache-ativos"].includes(String(ev.query.queryKey[0]))) agora(); // só dados do servidor
    });
    const tirarCarteira = carteiraStore.subscribe(() => {
      if (!carteiraCarregada && carteiraStore.get().doc) { carteiraCarregada = true; agora(); }
    });
    return () => { tirarQuery(); tirarCarteira(); };
  }, [qc]);
  return <div className="status">{hora && "Atualizado às " + hora}</div>;
}
