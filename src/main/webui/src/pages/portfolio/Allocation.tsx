import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Chart } from "chart.js";
import { brl, money } from "../../lib/formato";
import { donutChartConfig, css } from "../../lib/graficos";
import { ChartCanvas } from "../../components/ChartCanvas";

export type Category = { name: string; color: string; value: number; note: string; items: { name: string; sub: string; value: number }[] };
type Slice = { i: number; x: number; y: number };

export function Allocation({ categories: cats, total, belongingsValue: vBelongings, share }: { categories: Category[]; total: number; belongingsValue: number; share: (v: number) => number }) {
  const [slice, setSlice] = useState<Slice | null>(null);
  const chartInfo = useRef<Chart | null>(null);
  const highlight = (i: number | null) => {
    const ch = chartInfo.current;
    if (!ch) return;
    ch.setActiveElements(i == null ? [] : [{ datasetIndex: 0, index: i }]);
    ch.update("none");
  };
  const inRow = (i: number, el: HTMLElement) => {
    highlight(i);
    const b = el.getBoundingClientRect();
    setSlice({ i, x: b.right - 40, y: b.top });
  };
  const signOut = () => { highlight(null); setSlice(null); };

  return (
    <div className="dist">
      <div className="pie-box">
        <ChartCanvas label="Divisão da carteira" deps={[JSON.stringify(cats.map(c => [c.name, c.value, c.color]))]}
          onCreate={ch => { chartInfo.current = ch; }} onMouseLeave={() => setSlice(null)}
          config={() => donutChartConfig(cats.map(c => c.name), cats.map(c => c.value), cats.map(c => css(c.color)), setSlice)} />
        <div className="pie-center"><div className="k">Total</div><div className="v">{money(total)}</div></div>
      </div>
      <div className="pie-legend">
        <div className="hint" style={{ margin: "0 0 4px" }}>Passe o mouse em uma fatia ou categoria para ver os ativos.{vBelongings ? ` Bens (${money(vBelongings)}) não entram no gráfico.` : ""}</div>
        {cats.map((c, i) => (
          <div key={c.name} className="pl-row" tabIndex={0}
            onMouseEnter={e => inRow(i, e.currentTarget)} onFocus={e => inRow(i, e.currentTarget)} onMouseLeave={signOut} onBlur={signOut}>
            <i style={{ background: `var(${c.color})` }} /><span className="pl-name">{c.name}</span>
            <span className="pl-val">{money(c.value)}</span><span className="pl-pct">{brl(share(c.value), 1)}%</span>
          </div>
        ))}
      </div>
      {slice && cats[slice.i] && createPortal(<AllocationDetail category={cats[slice.i]} total={total} x={slice.x} y={slice.y} />, document.body)}
    </div>
  );
}

function AllocationDetail({ category: c, total, x, y }: { category: Category; total: number; x: number; y: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPos] = useState({ left: x + 16, top: y + 12 });
  useLayoutEffect(() => {
    const t = ref.current;
    if (!t) return;
    const w = t.offsetWidth, h = t.offsetHeight;
    let left = x + 16, top = y + 12;
    if (left + w > innerWidth - 8) left = Math.max(8, x - w - 16);
    if (top + h > innerHeight - 8) top = Math.max(8, innerHeight - h - 8);
    setPos({ left, top });
  }, [x, y, c]);
  const items = [...c.items].sort((a, b) => b.value - a.value);
  return (
    <div id="bk-tip" role="tooltip" ref={ref} style={{ display: "block", ...position }}>
      <div className="bk-h"><i style={{ background: `var(${c.color})` }} />{c.name}<span>{money(c.value)} · {brl(c.value / total * 100, 1)}%</span></div>
      {c.note && <div className="bk-n">{c.note}</div>}
      {items.map(it => (
        <div key={it.name} className="bk-r">
          <span className="bk-name">{it.name} <span className="muted">{it.sub || ""}</span></span>
          <span className="bk-v">{money(it.value)}</span><span className="bk-p">{brl(it.value / c.value * 100, 1)}%</span>
          <span className="bk-bar"><span style={{ width: `${it.value / c.value * 100}%`, background: `var(${c.color})` }} /></span>
        </div>
      ))}
    </div>
  );
}
