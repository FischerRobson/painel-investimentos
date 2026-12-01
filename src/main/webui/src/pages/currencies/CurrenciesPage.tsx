// A quantidade de moeda só muda por operação (compra ou venda), que aparece em Operações.
import { useState } from "react";
import { usePageTitle } from "../../lib/usePageTitle";
import { arrow, brl, money, pct, signCls } from "../../lib/formato";
import { FX_CODES, fxWarning, fxError, fxDec, moneyC, useExchangeRates, type ExchangeRates } from "../../lib/cambio";
import { usePortfolio } from "../../lib/carteira";
import { tradesStore } from "../../lib/operacoes";
import { governed } from "../../motor";
import { lineChartConfig, color } from "../../lib/graficos";
import { ChartCanvas } from "../../components/ChartCanvas";
import { PortfolioError } from "../../components/PortfolioError";
import { CardsSkeleton, PanelSkeleton } from "../../components/Skeletons";
import { Input, Select } from "../../components/Fields";
import { ErrorPanel } from "../../components/ui/ErrorPanel";
import { Tile, Tiles } from "../../components/ui/Tiles";
import { Segmented } from "../../components/ui/Segmented";
import { newId } from "../../lib/newId";
import { useStoredState } from "../../lib/useStoredState";
import { todayIso } from "../../lib/todayIso";

const PERIODS: [number, string][] = [[30, "30 dias"], [180, "6 meses"], [360, "1 ano"]];

export function CurrenciesPage() {
  usePageTitle("Moedas");
  const [storedDays, setStoredDays] = useStoredState("fxDays", "30");
  const days = Number(storedDays) || 30;
  const setDays = (d: number) => setStoredDays(String(d));
  const exchange = useExchangeRates(days);
  const portfolio = usePortfolio();

  if (portfolio.erro) return <PortfolioError msg={portfolio.erro} />;
  const fx = exchange.data;
  if (!fx && exchange.isError) return <ErrorPanel>{fxError(exchange.error)}</ErrorPanel>;
  if (!fx || !portfolio.doc) return <><PanelSkeleton tiles={1} texto="Carregando as cotações…" /><CardsSkeleton n={4} /></>;

  const currencies = portfolio.doc.moedas ?? [];
  const owned = (c: string) => currencies.find(m => m.c === c)?.q || 0;
  const total = FX_CODES.reduce((a, c) => a + owned(c) * (fx.quotes[c]?.bid || 0), 0);
  const withOps = governed(portfolio.doc.operacoes ?? []).moedas;

  return <>
    <div className="panel">
      <div className="w-head">
        <div>
          <h2>Moedas</h2>
          <div className="hint" style={{ margin: 0 }}>Cotação de compra em reais (AwesomeAPI). Lance as compras e vendas de cada moeda e o valor entra no patrimônio da Carteira.</div>
          {fxWarning(fx) && <div className="status" style={{ marginTop: 6 }}>{fxWarning(fx)}</div>}
        </div>
        <Segmented label="Período" options={PERIODS} value={days} onChange={setDays} />
      </div>
      <Tiles>
        <Tile label="Você tem em moedas estrangeiras" value={money(total)} detail={currencies.filter(m => m.q).map(m => moneyC(m.q, m.c)).join(" · ") || "nenhum valor informado ainda"} />
      </Tiles>
    </div>
    <div className="grid">
      {FX_CODES.map((c, i) => <CurrencyCard key={c} c={c} i={i} fx={fx} tenho={owned(c)} semHistorico={owned(c) > 0 && !withOps.has(c)} />)}
    </div>
  </>;
}

function CurrencyCard({ c, i, fx, tenho: owned, semHistorico: noHistory }: { c: string; i: number; fx: ExchangeRates; tenho: number; semHistorico: boolean }) {
  const q = fx.quotes[c];
  if (!q) return null;
  const h = fx.history[c] || [], first = h[0]?.[1], per = first ? (q.bid / first - 1) * 100 : null;
  const dec = fxDec(fx, c);
  const points = h.map(([x, y]) => ({ x, y }));
  return (
    <div className="card">
      <div className="card-head">
        <div>
          <div className="tk" style={{ fontSize: 17 }}><span className="dot" style={{ background: `var(--s${(i % 8) + 1})` }} />{c}</div>
          <div className="name">{q.name}</div>
        </div>
        <div>
          <div className="price">R$ {brl(q.bid, dec)}</div>
          <div className={"chg " + signCls(q.pct)}>{arrow(q.pct)} {pct(q.pct)} hoje</div>
        </div>
      </div>
      <div className="mini">
        <ChartCanvas deps={[JSON.stringify(points), dec]} config={canvas => lineChartConfig(canvas, [{ data: points, color: color(i) }],
          { fmtY: v => brl(v, q.bid < 0.1 ? dec : 2), fmtTip: v => "R$ " + brl(v, dec) })} />
      </div>
      <div className="stats">
        <div className="stat"><div className="k">Máx. do dia</div><div className="v">R$ {brl(q.high, dec)}</div></div>
        <div className="stat"><div className="k">Mín. do dia</div><div className="v">R$ {brl(q.low, dec)}</div></div>
        <div className="stat"><div className="k">No período</div><div className={"v " + (per == null ? "muted" : signCls(per))}>{pct(per)}</div></div>
      </div>
      <div className="fx-have">
        <div>Você tem <b>{owned ? moneyC(owned, c) : "—"}</b></div>
        <div>{owned ? <>vale <b>{money(owned * q.bid)}</b></> : <span className="muted">R$ 100 = {moneyC(100 / q.bid, c)}</span>}</div>
      </div>
      <CurrencyTradeForm key={c + owned} c={c} bid={q.bid} tenho={owned} semHistorico={noHistory} />
    </div>
  );
}

// Compra ou venda da moeda; o valor em reais vem sugerido pela cotação de hoje (troque pelo que você pagou ou recebeu).
// Moeda que já estava na carteira sem histórico pede antes o saldo inicial (quanto custou o que você tem).
function CurrencyTradeForm({ c, bid, tenho: owned, semHistorico: noHistory }: { c: string; bid: number; tenho: number; semHistorico: boolean }) {
  const [kind, setKind] = useState<"compra" | "venda">("compra");
  const [qty, setQty] = useState(""), [amount, setAmount] = useState(""), [data, setDate] = useState(todayIso());
  const n = noHistory ? owned : Number(qty);
  const suggested = n > 0 ? +(n * bid).toFixed(2) : null;
  const reals = amount !== "" ? Number(amount) : suggested ?? 0;
  const post = (e: React.FormEvent) => {
    e.preventDefault();
    if (!(n > 0) || !(reals > 0)) return;
    if (!noHistory && kind === "venda" && n > owned + 1e-9) return;
    tradesStore.lancar({
      id: newId(), data, tipo: noHistory ? "compra" : kind, classe: "moeda", ativo: c, qtd: n, valor: reals, cambio: +(reals / n).toFixed(6),
      ...(noHistory ? { inicial: true, valorPresente: 0, obs: "saldo que já estava na carteira" } : {}),
    });
    setQty(""); setAmount("");
  };
  return (
    <form className="fx-op" onSubmit={post} aria-label={`Operação em ${c}`}>
      {noHistory
        ? <span className="status" style={{ width: "100%" }}>Saldo sem histórico. Informe quando e por quanto você comprou estes {moneyC(owned, c)}.</span>
        : <label>Operação<Select value={kind} onChange={e => setKind(e.target.value as "compra" | "venda")} aria-label={`Comprar ou vender ${c}`}>
            <option value="compra">Comprar</option><option value="venda" disabled={!owned}>Vender</option></Select></label>}
      {!noHistory && <label>Quantidade ({c})<Input type="number" min="0" step="any" required max={kind === "venda" ? owned : undefined}
        value={qty} onChange={e => setQty(e.target.value)} aria-label={`Quantidade de ${c}`} /></label>}
      <label>{kind === "venda" && !noHistory ? "Recebi (R$)" : "Paguei (R$)"}<Input type="number" min="0.01" step="0.01" placeholder={suggested != null ? String(suggested) : ""}
        required={noHistory} value={amount} onChange={e => setAmount(e.target.value)} aria-label={`Valor em reais de ${c}`} /></label>
      <label>Data<Input type="date" max={todayIso()} required value={data} onChange={e => setDate(e.target.value)} aria-label={`Data da operação em ${c}`} /></label>
      <button className="primary" type="submit">{noHistory ? "Salvar saldo" : "Lançar"}</button>
    </form>
  );
}
