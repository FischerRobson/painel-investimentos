// Glossário: o conteúdo vem de /glossario.json (arquivo estático); aqui só buscamos, filtramos e mostramos.
// /glossario#selic (e os links "Veja também") rolam até o termo e o destacam; "/" leva para a busca.
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { usePageTitle } from "../../lib/usePageTitle";
import { useStoredState } from "../../lib/useStoredState";
import { Input } from "../../components/Fields";
import { ErrorPanel } from "../../components/ui/ErrorPanel";
import { Segmented } from "../../components/ui/Segmented";

type Term = {
  id: string; nome: string; sigla?: string; outrosNomes?: string[]; categoria: string;
  resumo: string; exemplo?: string; importa?: string; relacionados?: string[];
};
type Glossary = { aviso?: string; categorias: { id: string; nome: string }[]; termos: Term[] };
type IndexedTerm = Term & { chave: string; texto: string };

const noAccent = (s: unknown) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const byName = (a: Term, b: Term) => a.nome.localeCompare(b.nome, "pt-BR");

async function loadGlossary(): Promise<{ g: Glossary; termos: IndexedTerm[] }> {
  const r = await fetch("/glossario.json");
  if (!r.ok) throw new Error("HTTP " + r.status);
  const g: Glossary = await r.json();
  const termList = g.termos.map(t => {
    const key = noAccent([t.nome, t.sigla, ...(t.outrosNomes || [])].join(" "));
    return { ...t, chave: key, texto: key + " " + noAccent([t.resumo, t.exemplo, t.importa].join(" ")) };
  });
  return { g, termos: termList };
}

export function GlossaryPage() {
  usePageTitle("Glossário");
  const { data, isError } = useQuery({ queryKey: ["glossario"], queryFn: loadGlossary, staleTime: Infinity });
  if (isError) return <ErrorPanel>Não consegui carregar o glossário. Confira a conexão e recarregue a página.</ErrorPanel>;
  if (!data) return null;
  return <GlossaryContent glossary={data.g} terms={data.termos} />;
}

function GlossaryContent({ glossary: g, terms: termList }: { glossary: Glossary; terms: IndexedTerm[] }) {
  const [storedCat, setCat] = useStoredState("gCat", "");
  const cat = g.categorias.some(x => x.id === storedCat) ? storedCat : "";
  const [search, setSearch] = useState("");
  const [target, setTarget] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const { hash } = useLocation();
  const navigate = useNavigate();

  const categoryName = useMemo(() => Object.fromEntries(g.categorias.map(c => [c.id, c.nome])), [g]);
  const byId = useMemo(() => Object.fromEntries(termList.map(t => [t.id, t])), [termList]);
  const words = noAccent(search).split(/\s+/).filter(Boolean);
  const matches = termList.filter(t => (!cat || t.categoria === cat) && words.every(p => t.texto.includes(p)));

  // Rola até o termo do #hash; se o filtro o esconde, limpa o filtro antes
  useEffect(() => {
    const id = decodeURIComponent(hash.slice(1));
    if (!id || !byId[id]) return;
    if (!document.getElementById("g-" + id)) { setCat(""); setSearch(""); }
    setTarget(id);
    const t = setTimeout(() => setTarget(null), 2500);
    return () => clearTimeout(t);
  }, [hash, byId]);
  useEffect(() => {
    if (!target) return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById("g-" + target)?.scrollIntoView?.({ behavior: reduced ? "auto" : "smooth", block: "start" });
  }, [target, cat, search]);

  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? "")) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    addEventListener("keydown", fn);
    return () => removeEventListener("keydown", fn);
  }, []);

  const withCategory = words.length > 0 && !cat; // agrupado por categoria, a etiqueta seria repetida
  const card = (t: IndexedTerm) => {
    const rel = (t.relacionados || []).map(id => byId[id]).filter(Boolean);
    return (
      <article key={t.id} className={"g-termo" + (target === t.id ? " g-alvo" : "")} id={"g-" + t.id}>
        <div className="g-head"><h3>{t.nome}</h3>{withCategory && <span className="badge">{categoryName[t.categoria]}</span>}</div>
        {t.sigla && <div className="g-sigla">{t.sigla}</div>}
        <p>{t.resumo}</p>
        {t.exemplo && <div className="g-bloco"><b>Exemplo</b>{t.exemplo}</div>}
        {t.importa && <div className="g-bloco"><b>Por que importa</b>{t.importa}</div>}
        {rel.length > 0 && (
          <div className="g-rel">Veja também {rel.map(r => (
            // navega sem recarregar e guarda no histórico (o voltar funciona)
            <a key={r.id} href={"#" + r.id} onClick={e => { e.preventDefault(); navigate({ hash: r.id }); }}>{r.nome}</a>
          ))}</div>
        )}
      </article>
    );
  };

  let list;
  if (!matches.length) {
    list = (
      <div className="panel muted">
        Nenhum termo encontrado{search.trim() ? ` para “${search.trim()}”` : ""}.{cat ? " Experimente buscar em todas as categorias." : ""}
      </div>
    );
  } else if (words.length) {
    // na busca, quem bate no nome (ou sigla) vem antes de quem só cita a palavra no texto
    const inName = (t: IndexedTerm) => words.every(p => t.chave.includes(p)) ? 0 : 1;
    const sortedItems = [...matches].sort((a, b) => inName(a) - inName(b) || byName(a, b));
    list = <>
      <div className="status g-conta">{sortedItems.length} {sortedItems.length === 1 ? "termo encontrado" : "termos encontrados"}</div>
      <div className="g-grid">{sortedItems.map(card)}</div>
    </>;
  } else {
    list = g.categorias.filter(c => !cat || c.id === cat).map(c => {
      const ts = matches.filter(t => t.categoria === c.id).sort(byName);
      return ts.length ? <Fragment key={c.id}><h2 className="g-grupo">{c.nome}</h2><div className="g-grid">{ts.map(card)}</div></Fragment> : null;
    });
  }

  return <>
    <div className="panel">
      <h2>Glossário</h2>
      <div className="hint">{termList.length} termos para consultar quando bater a dúvida. {g.aviso || ""}</div>
      <Input ref={searchRef} type="search" className="g-busca" placeholder="Buscar: CDI, DY, come-cotas…" autoComplete="off" spellCheck={false}
        aria-label="Buscar termo" value={search} onChange={e => setSearch(e.target.value)} />
      <Segmented label="Categorias" className="g-cats" value={cat} onChange={setCat}
        options={[["", "Todas"], ...g.categorias.map(c => [c.id, c.nome] as const)]} />
    </div>
    <div aria-live="polite">{list}</div>
  </>;
}
