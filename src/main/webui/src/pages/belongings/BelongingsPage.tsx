// O valor FIPE de cada mês fica guardado no bem (hist), então o gráfico de desvalorização cresce com o tempo.
import { useEffect, useRef, useState } from "react";
import { usePageTitle } from "../../lib/usePageTitle";
import { big, money, pct, signCls } from "../../lib/format";
import { portfolioStore, usePortfolio, type Belonging } from "../../lib/portfolio";
import { belongingName, withPrice, fipeGet, useBelongingPrices, type FipePrice } from "../../lib/belongings";
import { lineChartConfig, css } from "../../lib/charts";
import { ChartCanvas } from "../../components/ChartCanvas";
import { PortfolioError } from "../../components/PortfolioError";
import { Input, Select } from "../../components/Fields";
import { IconButton } from "../../components/ui/IconButton";
import { Tile, Tiles } from "../../components/ui/Tiles";

const FIPE_TYPES: Record<string, string> = { cars: "Carro", motorcycles: "Moto", trucks: "Caminhão" };
const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

type Option = { code: string; name: string };
type Select = { type: string; brand: string; model: string; year: string };

// "outubro de 2026" -> número ordenável; "out/26"
const monthKey = (m: string) => { const [name, , year] = m.split(" "); return Number(year) * 12 + MONTHS.indexOf(name); };
const shortMonth = (m: string) => { const [name, , year] = m.split(" "); return name.slice(0, 3) + "/" + String(year).slice(2); };

// Variação entre o primeiro e o último mês: "+R$ 1.300,00 (+1,77%) desde set/26"
function PriceChange({ history: h }: { history: { month: string; price: number }[] }) {
  if (h.length < 2) return null;
  const a = h[0].price, z = h[h.length - 1].price, d = z - a;
  return <><span className={signCls(d)}>{d > 0 ? "+" : d < 0 ? "−" : ""}{money(Math.abs(d))} ({pct((z / a - 1) * 100)})</span> desde {shortMonth(h[0].month)}</>;
}

export function BelongingsPage() {
  usePageTitle("Bens");
  const portfolio = usePortfolio();
  const belongings = portfolio.doc?.bens ?? [];
  const { valor: amount, erro: belongingsError, guardar: keep } = useBelongingPrices();

  if (portfolio.error) return <PortfolioError message={portfolio.error} />;
  const total = belongings.reduce((a, b) => a + (amount(b) || 0), 0);

  const save = (sel: Select, r: FipePrice, nickname: string) => {
    const b = withPrice({ id: Date.now().toString(36), ...sel, apelido: nickname.trim() || null }, r);
    keep(b.id, r);
    portfolioStore.update(d => ({ ...d, bens: [...(d.bens ?? []), b] }));
  };
  const remove = (b: Belonging) => {
    if (!confirm(`Remover "${belongingName(b)}" dos seus bens?`)) return;
    portfolioStore.update(d => ({ ...d, bens: (d.bens ?? []).filter(x => x.id !== b.id) }));
  };

  return <>
    <FipeLookup belongings={belongings} canSave={!!portfolio.doc} onSave={save} />
    <div className="panel">
      <div className="w-head"><div>
        <h2>Meus bens</h2>
        <div className="hint" style={{ margin: 0 }}>Entram no patrimônio total da Carteira, separados dos investimentos. O painel guarda o valor FIPE de cada mês, então o gráfico de desvalorização cresce com o tempo.</div>
      </div></div>
      {belongingsError && <div className="err" style={{ marginTop: 8 }}>{belongingsError}</div>}
      {belongings.length
        ? <Tiles><Tile label="Total em bens" value={money(total)} detail={<>{belongings.length} {belongings.length === 1 ? "veículo" : "veículos"}</>} /></Tiles>
        : portfolio.doc && <div className="hint" style={{ marginTop: 8 }}>Nenhum bem salvo ainda. Consulte um veículo acima e clique em "Salvar nos meus bens".</div>}
    </div>
    <div className="grid">
      {belongings.map(b => {
        const h = Object.entries(b.hist || {}).map(([month, price]) => ({ month, price })).sort((x, y) => monthKey(x.month) - monthKey(y.month));
        const points = h.map(({ month, price }) => { const k = monthKey(month); return { x: new Date(Math.floor(k / 12), k % 12, 15).getTime(), y: price }; });
        return (
          <div className="card" key={b.id}>
            <div className="card-head">
              <div style={{ minWidth: 0 }}>
                <div className="tk" style={{ fontSize: 16 }}>{belongingName(b)} <span className="badge">{FIPE_TYPES[b.type] || ""}</span></div>
                <div className="name" title={b.info?.model || ""}>{b.info?.brand || ""} · {b.info?.model || ""}</div>
                <div className="name muted">{String(b.info?.modelYear || "")} · {b.info?.fuel || ""} · FIPE {b.info?.codeFipe || ""}</div>
              </div>
              <div style={{ display: "flex", alignItems: "flex-start" }}>
                <div><div className="price">{money(amount(b))}</div><div className="chg muted">{b.last?.month || ""}</div></div>
                <IconButton title="Remover" aria-label={`Remover ${belongingName(b)}`} onClick={() => remove(b)}>×</IconButton>
              </div>
            </div>
            {h.length > 1 && (
              <div className="mini">
                <ChartCanvas deps={[JSON.stringify(points)]} config={canvas => lineChartConfig(canvas, [{ data: points, color: css("--s1") }], { fmtY: v => "R$ " + big(v), fmtTip: v => money(v) })} />
              </div>
            )}
            <div className="status">{h.length > 1 ? <>Variação: <PriceChange history={h} /></> : "Ainda sem histórico suficiente."}</div>
          </div>
        );
      })}
    </div>
  </>;
}

function FipeLookup({ belongings, canSave, onSave }: { belongings: Belonging[]; canSave: boolean; onSave: (s: Select, r: FipePrice, nickname: string) => void }) {
  const [sel, setSel] = useState<Select>({ type: "cars", brand: "", model: "", year: "" });
  const [lists, setLists] = useState<{ brands?: Option[]; models?: Option[]; years?: Option[] }>({});
  const [result, setResult] = useState<FipePrice | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState("");
  const [nickname, setNickname] = useState("");

  // Cada etapa busca a lista da seguinte; a mais recente vence se o usuário trocar rápido
  const requested = useRef(0);
  async function step<T>(fn: () => Promise<T>, apply: (v: T) => void) {
    const n = ++requested.current;
    setError(null); setBusy(true);
    try { const v = await fn(); if (n === requested.current) apply(v); }
    catch (e) { if (n === requested.current) setError((e as Error).message); }
    if (n === requested.current) setBusy(false);
  }
  const loadBrands = (type: string) => step(() => fipeGet<Option[]>("brands", { type }), brands => setLists({ brands }));
  useEffect(() => { void loadBrands("cars"); }, []);

  const onType = (type: string) => { setSel({ type, brand: "", model: "", year: "" }); setResult(null); setLists({}); setFilter(""); void loadBrands(type); };
  const onBrand = (brand: string) => {
    const s = { ...sel, brand, model: "", year: "" };
    setSel(s); setResult(null); setFilter(""); setLists(l => ({ brands: l.brands }));
    if (brand) void step(() => fipeGet<Option[]>("models", { type: s.type, brand }), models => setLists(l => ({ brands: l.brands, models })));
  };
  const onModel = (model: string) => {
    const s = { ...sel, model, year: "" };
    setSel(s); setResult(null); setLists(l => ({ ...l, years: undefined }));
    if (model) void step(() => fipeGet<Option[]>("years", { type: s.type, brand: s.brand, model }), years => setLists(l => ({ ...l, years })));
  };
  const onYear = (year: string) => {
    const s = { ...sel, year };
    setSel(s); setResult(null);
    if (year) void step(() => fipeGet<FipePrice>("price", s), setResult);
  };

  const termList = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const models = (lists.models || []).filter(m => termList.every(t => m.name.toLowerCase().includes(t)));
  const alreadySaved = result && belongings.some(b => b.type === sel.type && b.brand === sel.brand && b.model === sel.model && b.year === sel.year);
  const options = (list: Option[] | undefined, ph: string) => <>
    <option value="">{ph}</option>
    {(list || []).map(o => <option key={o.code} value={o.code}>{o.name}</option>)}
  </>;

  return (
    <div className="panel">
      <h2>Consultar tabela FIPE</h2>
      <div className="hint">Escolha o veículo. O valor é o da tabela FIPE do mês (fonte: parallelum.com.br).</div>
      <div className="w-add rf-form fipe-form">
        <label>Tipo<Select value={sel.type} onChange={e => onType(e.target.value)}>
          {Object.entries(FIPE_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select></label>
        <label>Marca<Select value={sel.brand} disabled={!lists.brands} onChange={e => onBrand(e.target.value)}>{options(lists.brands, "Escolha a marca")}</Select></label>
        <label>Modelo <Input placeholder="filtrar (ex.: onix 1.0)" disabled={!lists.models} value={filter} onChange={e => setFilter(e.target.value)} aria-label="Filtrar modelos" />
          <Select value={sel.model} disabled={!lists.models} onChange={e => onModel(e.target.value)}>
            {options(models, lists.models ? `Escolha o modelo (${models.length})` : "Escolha a marca antes")}
          </Select></label>
        <label>Ano<Select value={sel.year} disabled={!lists.years} onChange={e => onYear(e.target.value)}>{options(lists.years, "Escolha o ano")}</Select></label>
      </div>
      {busy && <div className="status" style={{ marginTop: 8 }}>Consultando…</div>}
      {error && <div className="err" style={{ marginTop: 8 }}>{error}</div>}
      {result && (
        <div className="fipe-result">
          <div>
            <div className="name">{result.brand} · {String(result.modelYear)} · {result.fuel} · FIPE {result.codeFipe}</div>
            <div className="tk" style={{ fontSize: 16 }}>{result.model}</div>
            <div className="price" style={{ textAlign: "left", marginTop: 6 }}>{money(result.price)}</div>
            <div className="status">{result.month} {result.history.length > 1 && <>· <PriceChange history={result.history} /></>}</div>
          </div>
          <div className="fipe-save">
            {alreadySaved ? <span className="status">Já está nos seus bens.</span> : <>
              <Input placeholder="Apelido (opcional, ex.: Meu carro)" maxLength={40} value={nickname} onChange={e => setNickname(e.target.value)} aria-label="Apelido" />
              <button className="primary" disabled={!canSave} onClick={() => { onSave(sel, result, nickname); setNickname(""); }}>Salvar nos meus bens</button>
            </>}
          </div>
        </div>
      )}
    </div>
  );
}
