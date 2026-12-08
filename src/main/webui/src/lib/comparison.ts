// Portfolio × CDI, Ibovespa and IFIX (/api/benchmarks): how TODAY's composition (each asset weighted by its current value) would
// have done over the period. Belongings are left out; buys, sales and contributions do not count.
import type { Composition, AssetItem } from "./composition";

type Series = [number, number][];
export type Benchmarks = {
  indices?: Record<string, Series | undefined>;
  fx?: Record<string, Series | undefined>;
  crypto?: Record<string, Series | undefined>;
  ipca?: [string, number][];
  warnings?: string[];
};
export type SeriesKey = "carteira" | "CDI" | "IBOV" | "IFIX";
export type SeriesClass = "acao" | "fii" | "exterior" | "cripto" | "rf" | "moeda";
// series: 1 at the start of the period, on the same date grid as the portfolio
export type AssetSeries = { id: string; name: string; assetClass: SeriesClass; value: number; series: Series; ret: number };
export type Comparison = {
  assets: AssetSeries[];
  series: Record<SeriesKey, Series>;
  ret: Record<SeriesKey, number | null>;
  excluded: string[]; warnings: string[]; isEmpty: boolean;
};

// The series value at time t: the last point up to t (or the first, if t is before the series)
export function valueAt(series: Series, t: number): number {
  let lo = 0, hi = series.length - 1, answer = 0;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (series[mid][0] <= t) { answer = mid; lo = mid + 1; } else hi = mid - 1; }
  return series[answer][1];
}
const multiply = (a: Series, b: Series): Series => a.map(([t, v]) => [t, v * valueAt(b, t)]);
// Each source stamps the day at a different hour (Yahoo B3 13h, US 13h30, crypto 0h, CDI 21h UTC):
// every point counts as "end of that day" so days line up.
const endOfDay = (t: number) => Math.floor(t / 864e5) * 864e5 + 864e5 - 1;
const byDay = (s: Series | undefined): Series => (s || []).map(([t, v]) => [endOfDay(t), v]);

export function comparisonRequest(c: Composition) {
  const foreign = c.equities.filter(r => r.value && r.cur && r.cur !== "BRL").map(r => r.cur);
  return {
    fx: [...new Set([...c.currencyRows.filter(m => m.value).map(m => m.c), ...foreign])],
    coins: c.cryptoRows.filter(x => x.value).map(x => x.t),
    tickers: c.equities.filter(r => r.value).map(r => r.t),
  };
}

export function computeComparison(bench: Benchmarks, items: AssetItem[], c: Composition): Comparison {
  const ind = Object.fromEntries(Object.entries(bench.indices || {}).map(([k, s]) => [k, byDay(s)])) as Record<string, Series | undefined>;
  const cdi = ind.CDI || [];
  const dayFx = Object.fromEntries(Object.entries(bench.fx || {}).map(([k, s]) => [k, byDay(s)])) as Record<string, Series | undefined>;
  const gridLines = (cdi.length ? cdi : ind.IBOV || []).map(p => p[0]);
  if (gridLines.length < 2) throw new Error("sem dados");
  // today's CDI is only published tomorrow: the period ends at the latest data of the other series
  const last = Math.max(...[ind.IBOV, ind.IFIX].filter((s): s is Series => !!s?.length).map(s => s[s.length - 1][0]));
  if (last > gridLines[gridLines.length - 1]) gridLines.push(last);
  const assets: { id: string; name: string; assetClass: SeriesClass; weight: number; series: Series }[] = [], outside: string[] = [];

  for (const r of c.equities.filter(r => r.value)) {
    const it = items.find(i => i.ticker === r.t);
    let pts = byDay(it?.points);
    if (pts.length && r.cur && r.cur !== "BRL") pts = dayFx[r.cur] ? multiply(pts, dayFx[r.cur]!) : [];
    const assetClass: SeriesClass = r.type === "FII" ? "fii" : r.type === "Exterior" ? "exterior" : "acao";
    if (pts.length > 1) assets.push({ id: "rv:" + r.t, name: r.t, assetClass, weight: r.value!, series: pts }); else outside.push(r.t);
  }
  for (const x of c.cryptoRows.filter(x => x.value)) {
    const s = byDay(bench.crypto?.[x.t]);
    if (s.length > 1) assets.push({ id: "cr:" + x.t, name: x.t, assetClass: "cripto", weight: x.value!, series: s }); else outside.push(x.t);
  }
  for (const m of c.currencyRows.filter(m => m.value)) {
    const s = dayFx[m.c];
    if (s && s.length > 1) assets.push({ id: "mo:" + m.c, name: m.c, assetClass: "moeda", weight: m.value!, series: s }); else outside.push(m.c);
  }
  const ipcaOfMonth = Object.fromEntries((bench.ipca || []).map(([d, v]) => [d.slice(0, 7), v]));
  for (const r of c.fixedIncomeRows.filter(r => r.calc?.net)) {
    if (cdi.length < 2) { outside.push(r.nome); continue; }
    const series: Series = [[cdi[0][0], 1]];
    let f = 1;
    for (let i = 1; i < cdi.length; i++) {
      const cdiDay = cdi[i][1] / cdi[i - 1][1] - 1;
      if (r.idx === "cdi") f *= 1 + cdiDay * r.taxa / 100;
      else f *= Math.pow(1 + r.taxa / 100, 1 / 252);
      if (r.idx === "ipca") {
        const month = new Date(cdi[i][0]).toISOString().slice(0, 7), prevMonth = new Date(cdi[i - 1][0]).toISOString().slice(0, 7);
        if (month !== prevMonth && ipcaOfMonth[prevMonth] != null) f *= 1 + ipcaOfMonth[prevMonth] / 100; // IPCA of the month that ended
      }
      series.push([cdi[i][0], f]);
    }
    assets.push({ id: "rf:" + r.id, name: r.nome, assetClass: "rf", weight: r.calc!.net, series });
  }

  const totalWeight = assets.reduce((a, x) => a + x.weight, 0);
  const t0 = gridLines[0];
  const portfolio: Series = totalWeight
    ? gridLines.map(t => [t, assets.reduce((a, x) => a + x.weight * valueAt(x.series, t) / valueAt(x.series, t0), 0) / totalWeight])
    : [];
  const norm = (s: Series | undefined): Series => s?.length ? gridLines.map(t => [t, valueAt(s, t) / valueAt(s, t0)]) : [];
  const series: Record<SeriesKey, Series> = { carteira: portfolio, CDI: norm(cdi), IBOV: norm(ind.IBOV), IFIX: norm(ind.IFIX) };
  const ret = Object.fromEntries(Object.entries(series).map(([k, s]) => [k, s.length ? (s[s.length - 1][1] - 1) * 100 : null])) as Record<SeriesKey, number | null>;
  const byAsset: AssetSeries[] = assets.map(a => {
    const series = norm(a.series);
    return { id: a.id, name: a.name, assetClass: a.assetClass, value: a.weight, series, ret: (series[series.length - 1][1] - 1) * 100 };
  }).sort((a, b) => b.value - a.value);
  return { assets: byAsset, series, ret, excluded: outside, warnings: bench.warnings || [], isEmpty: !assets.length };
}
