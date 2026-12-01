// Skeletons de carregamento: blocos cinza no formato do conteúdo, com o brilho passando (classes .sk no global.css).
// Sk é o bloco básico; os outros montam a cara de um painel, de cards com gráfico e de uma tabela.
// Todos ficam escondidos para leitores de tela, com um texto "Carregando…" no lugar (aria-busy no contêiner).
import type { CSSProperties } from "react";

type Shape = "line" | "title" | "big" | "block" | "circle" | "input";

export function Skeleton({ forma: shape = "line", w, h, style }: { forma?: Shape; w?: number | string; h?: number | string; style?: CSSProperties }) {
  return <span className={`sk sk-${shape}`} style={{ width: w, height: h, ...style }} />;
}

// viewBox fixo esticado na largura (preserveAspectRatio none); a espessura da linha não estica (non-scaling-stroke).
const PATH = "M0 78 C40 70 60 52 100 58 S170 30 210 40 S280 62 320 34 S370 14 400 20";
export function GhostChart({ altura: height, compacto: compact }: { altura?: number | string; compacto?: boolean }) {
  return (
    <svg className="skg" viewBox="0 0 400 100" preserveAspectRatio="none" style={{ height: height ?? "100%" }} aria-hidden="true">
      {!compact && [25, 50, 75].map(y => <line key={y} className="skg-grade" x1="0" x2="400" y1={y} y2={y} />)}
      <path className="skg-area" d={PATH + " L400 100 L0 100 Z"} />
      <path className="skg-linha" d={PATH} pathLength={100} />
    </svg>
  );
}

export function GhostDonut({ tamanho: sizeValue = 200 }: { tamanho?: number }) {
  return (
    <svg className="skg-rosca" width={sizeValue} height={sizeValue} viewBox="0 0 100 100" aria-hidden="true">
      <circle className="skg-anel" cx="50" cy="50" r="40" />
      <circle className="skg-arco" cx="50" cy="50" r="40" pathLength={100} />
    </svg>
  );
}

const ScreenReaderText = ({ texto: text }: { texto: string }) => text ? <span className="sr-only">{text}</span> : null;

function SkeletonTiles({ n }: { n: number }) {
  return (
    <div className="tiles">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="tile"><Skeleton w="55%" /><Skeleton forma="big" w="70%" /><Skeleton w="45%" /></div>
      ))}
    </div>
  );
}

function SkeletonRows({ n, colunas: columns = 6 }: { n: number; colunas?: number }) {
  return <>
    {Array.from({ length: n }, (_, i) => (
      <div key={i} className="sk-row" style={{ gridTemplateColumns: `2fr repeat(${columns - 1}, 1fr)` }}>
        {Array.from({ length: columns }, (_, j) => <Skeleton key={j} w={j === 0 ? "70%" : "60%"} />)}
      </div>
    ))}
  </>;
}

export function PanelSkeleton({ tiles = 3, campos: fields = 0, grafico: chartInfo = false, linhas: rows = 0, colunas: columns, texto: text = "Carregando…" }:
  { tiles?: number; campos?: number; grafico?: boolean; linhas?: number; colunas?: number; texto?: string }) {
  return (
    <div className="panel skel" aria-busy="true">
      <ScreenReaderText texto={text} />
      <div aria-hidden="true">
        <Skeleton forma="title" />
        <Skeleton w="min(520px, 90%)" />
        {fields > 0 && (
          <div className="proj-form" style={{ marginTop: 12, display: "grid", gap: 8 }}>
            {Array.from({ length: fields }, (_, i) => <div key={i}><Skeleton w="50%" /><Skeleton forma="input" /></div>)}
          </div>
        )}
        {tiles > 0 && <SkeletonTiles n={tiles} />}
        {chartInfo && <div style={{ height: 220, marginTop: 14 }}><GhostChart /></div>}
        {rows > 0 && <div style={{ marginTop: 14 }}><SkeletonRows n={rows} colunas={columns} /></div>}
      </div>
    </div>
  );
}

export function CardsSkeleton({ n = 4, texto: text = "Carregando…" }: { n?: number; texto?: string }) {
  return (
    <div className="grid skel" aria-busy="true">
      <ScreenReaderText texto={text} />
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="card" aria-hidden="true">
          <div className="card-head"><div style={{ flex: 1 }}><Skeleton forma="title" w={70} /><Skeleton w="50%" /></div><div style={{ width: 120 }}><Skeleton forma="big" w="100%" /><Skeleton w="60%" style={{ marginLeft: "auto" }} /></div></div>
          <div style={{ height: 130, marginTop: 12 }}><GhostChart compacto /></div>
          <div style={{ display: "flex", gap: 16, marginTop: 12 }}>{[0, 1, 2].map(j => <div key={j} style={{ flex: 1 }}><Skeleton w="60%" /><Skeleton w="80%" /></div>)}</div>
        </div>
      ))}
    </div>
  );
}

export function PortfolioSkeleton() {
  return (
    <div className="panel skel" aria-busy="true">
      <ScreenReaderText texto="Carregando sua carteira…" />
      <div aria-hidden="true">
        <div className="w-head"><div style={{ flex: 1 }}><Skeleton forma="title" /><Skeleton w="min(480px, 90%)" /></div>
          <div style={{ display: "flex", gap: 8 }}><Skeleton forma="input" w={120} /><Skeleton forma="input" w={120} /></div></div>
        <SkeletonTiles n={4} />
        <div style={{ display: "flex", gap: 24, alignItems: "center", flexWrap: "wrap", marginTop: 16 }}>
          <GhostDonut />
          <div style={{ flex: "1 1 260px" }}>{[0, 1, 2, 3].map(i => <div key={i} style={{ marginBottom: 12 }}><Skeleton w="40%" /><Skeleton h={8} w={`${90 - i * 18}%`} /></div>)}</div>
        </div>
        <div style={{ marginTop: 18 }}><SkeletonRows n={5} /></div>
      </div>
    </div>
  );
}

export function ChartSkeleton({ altura: height = 220, texto: text = "Carregando o gráfico…" }: { altura?: number; texto?: string }) {
  return <div className="skel" aria-busy="true" style={{ height: height }}><ScreenReaderText texto={text} /><GhostChart /></div>;
}

export function RowsSkeleton({ n = 4, colunas: columns, texto: text = "Carregando…" }: { n?: number; colunas?: number; texto?: string }) {
  return <div className="skel" aria-busy="true" style={{ marginTop: 8 }}><ScreenReaderText texto={text} /><div aria-hidden="true"><SkeletonRows n={n} colunas={columns} /></div></div>;
}

export function HealthSkeleton() {
  return <>
    <PanelSkeleton tiles={4} texto="Calculando a saúde da carteira…" />
    <PanelSkeleton tiles={0} campos={1} linhas={4} colunas={5} texto="" />
    <PanelSkeleton tiles={0} linhas={6} texto="" />
  </>;
}
