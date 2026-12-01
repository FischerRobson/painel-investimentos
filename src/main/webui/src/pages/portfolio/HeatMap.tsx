// O número com sinal acompanha a cor, para a leitura não depender dela. Bens ficam de fora.
import { useEffect, useRef, useState } from "react";
import { brl, money, pct, signCls } from "../../lib/formato";
import { treemap } from "../../lib/treemap";
import type { Comparison, AssetSeries } from "../../lib/comparativo";
import { SERIES_NAME } from "./Performance";
import { ChartSkeleton } from "../../components/Skeletons";

// A cor chega no máximo em ±10% no período: variações maiores ficam na mesma intensidade
const SOLID_COLOR = 10;
const fundItem = (ret: number) => {
  if (Math.abs(ret) < 0.05) return "var(--grid)";
  const force = 14 + Math.min(1, Math.abs(ret) / SOLID_COLOR) * 41;
  return `color-mix(in srgb, var(${ret > 0 ? "--good" : "--bad"}) ${force.toFixed(0)}%, var(--surface))`;
};

export function HeatMap({ d, error }: { d: Comparison | null; error: string | null }) {
  return (
    <div className="panel">
      <h2>Mapa da carteira</h2>
      <div className="hint">Cada retângulo é um ativo: o tamanho é quanto ele vale hoje, e a cor é a variação nos últimos 30 dias. Toque num retângulo para ver os detalhes.</div>
      {error ? <div className="err">{error}</div> : !d ? <ChartSkeleton height={380} text="Buscando os históricos…" />
        : !d.assets.length ? <div className="hint">Sem ativos com histórico para desenhar.</div> : <HeatMapTiles d={d} />}
    </div>
  );
}

function HeatMapTiles({ d }: { d: Comparison }) {
  const cash = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 1000, h: 380 });
  const [chosenItem, setChosenItem] = useState<string | null>(null);
  useEffect(() => {
    const el = cash.current;
    if (!el || typeof ResizeObserver !== "function") return;
    const obs = new ResizeObserver(([e]) => { if (e.contentRect.width) setSize({ w: e.contentRect.width, h: e.contentRect.height }); });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  const total = d.assets.reduce((s, a) => s + a.value, 0);
  const part = (a: AssetSeries) => brl(a.value / total * 100, 1) + "% da carteira";
  const sel = d.assets.find(a => a.id === chosenItem);
  return <>
    <div className="mapa" ref={cash}>
      {treemap(d.assets, a => a.value, size.w, size.h).map(r => (
        <button key={r.item.id} type="button" className={"mapa-item" + (chosenItem === r.item.id ? " on" : "")}
          style={{ left: `${r.x / size.w * 100}%`, top: `${r.y / size.h * 100}%`, width: `${r.w / size.w * 100}%`, height: `${r.h / size.h * 100}%`, background: fundItem(r.item.ret) }}
          aria-label={`${r.item.name}: ${money(r.item.value)}, ${part(r.item)}, ${pct(r.item.ret, 1)} em 30 dias`}
          title={`${r.item.name} · ${SERIES_NAME[r.item.assetClass]}\n${money(r.item.value)} · ${part(r.item)}\n${pct(r.item.ret, 1)} em 30 dias`}
          onClick={() => setChosenItem(e => e === r.item.id ? null : r.item.id)}>
          <span className="mapa-texto"><b>{r.item.name}</b><span>{pct(r.item.ret, 1)}</span><small>{money(r.item.value)}</small></span>
        </button>
      ))}
    </div>
    <div className="status" role="status">{sel
      ? <><b>{sel.name}</b> ({SERIES_NAME[sel.assetClass]}): {money(sel.value)}, {part(sel)}, <span className={signCls(sel.ret)}>{pct(sel.ret, 1)}</span> em 30 dias.</>
      : `A cor fica no máximo a partir de ${SOLID_COLOR}% para cima ou para baixo; cinza é sem variação. É variação de preço, sem proventos; renda fixa na curva.`}
      {d.excluded.length ? ` Sem histórico (fora do mapa): ${d.excluded.join(", ")}.` : ""}</div>
  </>;
}
