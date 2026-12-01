// Operação lançada não se edita nem se apaga: estornar deixa as duas no histórico. Ativos que já estavam na carteira
// antes das operações pedem um saldo inicial (data e preço médio).
import { useState } from "react";
import { useSearchParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { CRYPTO_ERROR, useCryptoPrices } from "../../lib/useCryptoPrices";
import { usePageTitle } from "../../lib/usePageTitle";
import { getJson } from "../../lib/api";
import { useExchangeRates } from "../../lib/cambio";
import { isoBR, useFixedIncome } from "../../lib/dados";
import { brl, money, pct, signCls } from "../../lib/formato";
import { tradesStore, useTrades } from "../../lib/operacoes";
import { CLASS_NAME, TRADE_CLASS_NAME, TYPE_NAME, isEquity, reversedList, handle, tradeAmount, type AssetClass, type Trade, type FixedIncomeHolding } from "../../motor";
import type { AssetItem } from "../../lib/composicao";
import { PortfolioError } from "../../components/PortfolioError";
import { TradeForm, initialOf, type Group, type Initial, type Movement } from "./TradeForm";
import { Taxes } from "./Taxes";
import { Dividends } from "./Dividends";
import { TaxReturn } from "./TaxReturn";
import { PanelSkeleton } from "../../components/Skeletons";
import { Input, Select } from "../../components/Fields";
import { IconButton } from "../../components/ui/IconButton";
import { Table } from "../../components/ui/Table";
import { Tile, Tiles } from "../../components/ui/Tiles";
import { YearSelect } from "../../components/ui/YearSelect";
import { todayIso } from "../../lib/todayIso";

type Pos = { t: string; q: number };
type ItemWithDividends = AssetItem & { dividends?: { date: number; amount: number }[] };

export function TradesPage() {
  usePageTitle("Operações");
  const { doc, erro: error, operacoes: trades, proventos: dividends } = useTrades();
  // Vindo da Carteira (?classe=rf&mov=saida&ativo=...) o formulário já abre no caso certo
  const [params, setParams] = useSearchParams();
  const fromLink = (): Initial | null => {
    const g = params.get("classe") as Group | null, m = params.get("mov") as Movement | null;
    return g && m && ["rv", "cripto", "rf"].includes(g) && ["entrada", "saida", "evento"].includes(m)
      ? { grupo: g, mov: m, campos: params.get("ativo") ? { ativo: params.get("ativo")! } : undefined } : null;
  };
  const [redo, setRedo] = useState<Initial | null>(fromLink); // operação estornada (para lançar corrigida) ou link
  const [reversed, setReversed] = useState(false);
  const rf = useFixedIncome();
  const [listYear, setListYear] = useState<number | "todos">("todos");

  const stocks = (doc?.acoesFiis ?? []) as Pos[], crypto = (doc?.cripto ?? []) as Pos[];
  const tickers = [...new Set([...stocks.map(p => p.t), ...trades.filter(o => o.classe !== "cripto").map(o => o.ativo)])];
  const coins = [...new Set([...crypto.map(p => p.t), ...trades.filter(o => o.classe === "cripto").map(o => o.ativo)])];
  const shares = useQuery({
    queryKey: ["data", "1mo", tickers.join(",")], enabled: tickers.length > 0,
    queryFn: () => getJson<{ items: ItemWithDividends[] }>(`/api/data?range=1mo&symbols=${encodeURIComponent(tickers.join(","))}`),
    placeholderData: prev => prev,
  });
  const cryptoPriceOf = useCryptoPrices(coins);
  const exchange = useExchangeRates(30);

  if (error) return <PortfolioError msg={error} />;
  if (!doc) return <PanelSkeleton tiles={3} campos={4} linhas={6} texto="Carregando as operações…" />;

  const items = Object.fromEntries((shares.data?.items ?? []).map(i => [i.ticker, i]));
  const fx = (cur?: string) => !cur || cur === "BRL" ? 1 : exchange.data?.quotes[cur]?.bid;
  const currentPrice = (assetClass: AssetClass, asset: string): number | null => {
    if (assetClass === "cripto") return cryptoPriceOf.prices?.[asset]?.price ?? null;
    const it = items[asset], r = fx(it?.currency);
    return it?.price != null && r != null ? it.price * r : null;
  };
  const { posicoes: positions, realizados: realizedItems, alertas: alerts } = handle(trades);
  const withOps = new Set(trades.map(o => o.ativo));
  const pendingItems = [...stocks.map(p => ({ ...p, cripto: false })), ...crypto.map(p => ({ ...p, cripto: true }))].filter(p => p.q > 0 && !withOps.has(p.t));
  const classOf = (asset: string): AssetClass | undefined => {
    const ult = [...trades].reverse().find(o => o.ativo === asset && isEquity(o));
    if (ult) return ult.classe as AssetClass;
    const t = items[asset]?.type;
    return t === "FII" ? "fii" : t === "Exterior" ? "exterior" : undefined;
  };
  const history = Object.fromEntries(Object.values(items).map(i => [i.ticker, (i.dividends ?? []).map(d => ({ date: new Date(d.date).toLocaleDateString("sv-SE"), amount: d.amount }))]));

  const clearAll = () => { setRedo(null); setReversed(false); if ([...params.keys()].length) setParams({}, { replace: true }); };
  const save = (o: Trade) => {
    tradesStore.lancar(o);
    clearAll();
  };
  // Estornar: pede o motivo (opcional); cancelar a pergunta desiste. A operação volta preenchida no formulário
  // (menos moedas, que se lançam na página Moedas).
  const reverse = (o: Trade) => {
    const reason = prompt(`Estornar ${TYPE_NAME[o.tipo].toLowerCase()} de ${assetName(o)} de ${isoBR(o.data)}?\n\nA operação continua no histórico, marcada como estornada. Motivo (opcional):`, "");
    if (reason === null) return;
    tradesStore.estornar(o, reason);
    const ini = initialOf(o);
    setRedo(ini); setReversed(!!ini);
  };

  const rows = Object.values(positions).filter(p => p.qtd > 0 || p.realizado);
  const received = (asset: string) => dividends.filter(p => p.ativo === asset).reduce((s, p) => s + p.valor, 0);
  const reversedIds = reversedList(trades);
  const reversalOf = new Map(trades.filter(o => o.tipo === "estorno").map(o => [o.estorna!, o]));
  const byId = new Map(trades.map(o => [o.id, o]));
  const bonds = new Map<string, string>(trades.filter(o => o.titulo).map(o => [o.ativo, o.titulo!.nome]));
  const assetName = (o: Trade) => o.classe === "rf" ? bonds.get(o.ativo) ?? "título" : o.ativo;
  const list = [...trades].filter(o => listYear === "todos" || o.data.startsWith(String(listYear)))
    .sort((a, b) => b.data.localeCompare(a.data) || (b.registrado ?? "").localeCompare(a.registrado ?? "") || a.ativo.localeCompare(b.ativo));
  const years = [...new Set(trades.map(o => +o.data.slice(0, 4)))].sort((a, b) => b - a);
  const totalsOf = rows.reduce((t, p) => {
    const current = currentPrice(p.classe, p.ativo);
    return { custo: t.custo + p.custo, valor: t.valor + (current != null ? current * p.qtd : p.custo), realizado: t.realizado + p.realizado };
  }, { custo: 0, valor: 0, realizado: 0 });

  return <>
    <div className="panel">
      <div className="w-head">
        <div><h2>Operações</h2><div className="hint" style={{ margin: 0 }}>A carteira só muda por aqui: compras, vendas e eventos de ações, FIIs e cripto, aplicações e resgates de renda fixa (moedas, na página Moedas).</div></div>
      </div>
      {alerts.map(a => <div key={a} className="err" style={{ marginTop: 8 }}>{a}</div>)}
      {cryptoPriceOf.failed && <div className="status down" role="status">{CRYPTO_ERROR}</div>}
      {trades.length > 0 && <Tiles>
        <Tile label="Custo das posições" value={money(totalsOf.custo)} detail="pelo preço médio" />
        <Tile label="Resultado em aberto" value={money(totalsOf.valor - totalsOf.custo)} tone={signCls(totalsOf.valor - totalsOf.custo)} detail={<>{totalsOf.custo ? pct((totalsOf.valor / totalsOf.custo - 1) * 100) : "—"} sobre o custo</>} />
        <Tile label="Lucro realizado" value={money(totalsOf.realizado)} tone={signCls(totalsOf.realizado)} detail="vendas, líquido de taxas" />
      </Tiles>}
      {pendingItems.length > 0 && <OpeningBalances pendentes={pendingItems} classeDe={classOf} />}
      <h3>{reversed ? "Lançar de novo, corrigida" : "Lançar operação"}</h3>
      {reversed && <div className="hint">Operação estornada. Corrija o que estava errado e lance de novo (ou cancele).</div>}
      <TradeForm key={redo ? JSON.stringify(redo) : "nova"} inicial={redo} operacoes={trades}
        titulos={(doc.rendaFixa ?? []) as FixedIncomeHolding[]} rates={rf.rates} pendentes={pendingItems.map(p => ({ t: p.t, cripto: p.cripto }))}
        classeDe={classOf} cambioDe={a => fx(items[a]?.currency ?? "USD") ?? undefined} precoDe={currentPrice}
        onSalvar={save} onCancelar={clearAll} />
    </div>

    {rows.length > 0 && <div className="panel">
      <h2>Posições e preço médio</h2>
      <Table>
        <thead><tr><th>Ativo</th><th>Quantidade</th><th>Preço médio</th><th>Custo</th><th>Preço atual</th><th>Valor</th><th>Resultado</th><th>Lucro realizado</th><th>Proventos</th></tr></thead>
        <tbody>{rows.sort((a, b) => b.custo - a.custo).map(p => {
          const current = currentPrice(p.classe, p.ativo), amount = current != null ? current * p.qtd : null, res = amount != null ? amount - p.custo : null;
          return (
            <tr key={p.ativo}>
              <td><span className="tk">{p.ativo}</span> <span className="muted">{CLASS_NAME[p.classe]}</span></td>
              <td>{qty(p.qtd)}</td><td>{p.qtd ? money(p.pm) : "—"}</td><td>{money(p.custo)}</td>
              <td>{current != null && p.qtd ? money(current) : <span className="muted">—</span>}</td><td>{p.qtd ? money(amount) : "—"}</td>
              <td className={signCls(res ?? 0)}>{res != null && p.qtd ? <>{money(res)} <span className="muted">{pct(res / p.custo * 100)}</span></> : "—"}</td>
              <td className={signCls(p.realizado)}>{p.realizado ? money(p.realizado) : "—"}</td>
              <td>{received(p.ativo) ? money(received(p.ativo)) : "—"}</td>
            </tr>
          );
        })}</tbody>
      </Table>
      <div className="status">Preço atual e valor em reais (exterior convertido pelo câmbio de hoje). Resultado = valor − custo, sem os proventos.</div>
    </div>}

    {trades.length > 0 && <div className="panel">
      <div className="w-head">
        <h2>Histórico de operações</h2>
        <YearSelect label="Ano das operações" years={years} value={listYear} onChange={v => setListYear(v === "todos" ? "todos" : +v)}>
          <option value="todos">todos</option>
        </YearSelect>
      </div>
      <div className="hint">Tudo o que mudou a carteira: ações, FIIs, cripto, renda fixa e moedas. Operação não se edita nem se apaga; o estorno desfaz e as duas ficam aqui.</div>
      <Table>
        <thead><tr><th>Data</th><th>Tipo</th><th>Ativo</th><th>Quantidade</th><th>Preço</th><th>Taxas</th><th>Valor (R$)</th><th>Valor presente</th><th>Lançada em</th><th></th></tr></thead>
        <tbody>{list.map(o => {
          if (o.tipo === "estorno") {
            const target = o.estorna ? byId.get(o.estorna) : undefined;
            return (
              <tr key={o.id} className="estorno">
                <td>{isoBR(o.data)}</td><td>Estorno</td>
                <td><span className="tk">{assetName(o)}</span> <span className="muted">{TRADE_CLASS_NAME[o.classe]}</span></td>
                <td colSpan={5} className="muted">{target ? `desfaz ${TYPE_NAME[target.tipo].toLowerCase()} de ${isoBR(target.data)}` : "desfaz uma operação"}{o.obs ? ` · ${o.obs}` : ""}</td>
                <td className="muted">{registeredBR(o.registrado)}</td><td></td>
              </tr>
            );
          }
          const eventItem = o.tipo === "desdobramento" || o.tipo === "grupamento";
          const reversed = reversedIds.has(o.id), est = reversalOf.get(o.id);
          const label = o.inicial ? "Saldo inicial" : TYPE_NAME[o.tipo];
          return (
            <tr key={o.id} className={reversed ? "estornada" : undefined}>
              <td>{isoBR(o.data)}</td>
              <td>{label}{reversed && <> <span className="muted">(estornada{est ? ` em ${isoBR(est.data)}` : ""})</span></>}</td>
              <td><span className="tk">{assetName(o)}</span> <span className="muted">{TRADE_CLASS_NAME[o.classe]}</span></td>
              <td>{eventItem ? `fator ${brl(o.fator ?? 0, (o.fator ?? 0) % 1 ? 2 : 0)}` : o.classe === "rf" ? <span className="muted">principal {money(o.qtd)}</span> : qty(o.qtd ?? 0)}</td>
              <td>{eventItem || o.classe === "rf" ? "—" : o.classe === "moeda" ? (o.qtd ? "R$ " + brl(tradeAmount(o) / o.qtd, 4) : "—") : o.cambio ? `${brl(o.preco ?? 0)} × ${brl(o.cambio, 4)}` : money(o.preco)}</td>
              <td>{o.taxas ? money(o.taxas) : "—"}</td>
              <td>{eventItem ? "—" : money(tradeAmount(o))}</td>
              <td>{o.valorPresente != null ? money(o.valorPresente) : <span className="muted">—</span>}</td>
              <td className="muted">{registeredBR(o.registrado)}</td>
              <td>{!reversed && <IconButton title="Estornar" aria-label={`Estornar operação de ${assetName(o)} de ${isoBR(o.data)}`} onClick={() => reverse(o)}>↺</IconButton>}</td>
            </tr>
          );
        })}</tbody>
      </Table>
    </div>}

    {trades.length > 0 && <Taxes realizados={realizedItems} />}
    <Dividends operacoes={trades} proventos={dividends} historico={history} />
    {trades.length > 0 && <TaxReturn operacoes={trades} proventos={dividends} realizados={realizedItems} />}
  </>;
}

// Quando o servidor recebeu a operação (dd/mm/aaaa hh:mm); operações antigas não têm
const registeredBR = (iso?: string) => iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—";

const qty = (q: number) => brl(q, q % 1 ? Math.min(8, String(q).split(".")[1]?.length ?? 2) : 0);

// Ativos que já estavam na carteira: um "saldo inicial" com a data e o preço médio de hoje em diante
function OpeningBalances({ pendentes: pendingItems, classeDe: classOf }: { pendentes: (Pos & { cripto: boolean })[]; classeDe: (a: string) => AssetClass | undefined }) {
  const [fields, setFields] = useState<Record<string, { data: string; pm: string; classe: AssetClass }>>({});
  const de = (p: Pos & { cripto: boolean }) => fields[p.t] ?? { data: todayIso(), pm: "", classe: p.cripto ? "cripto" : classOf(p.t) ?? "acao" };
  const changes = (t: string, v: Partial<{ data: string; pm: string; classe: AssetClass }>, p: Pos & { cripto: boolean }) => setFields(c => ({ ...c, [t]: { ...de(p), ...v } }));
  const save = (p: Pos & { cripto: boolean }) => {
    const c = de(p), pm = Number(c.pm);
    if (!(pm > 0)) return;
    tradesStore.lancar({ id: Date.now().toString(36) + p.t, data: c.data, tipo: "compra", classe: c.classe, ativo: p.t, qtd: p.q, preco: pm, inicial: true });
  };
  return <>
    <h3>Saldo inicial</h3>
    <div className="hint">Estes ativos estão na carteira sem histórico. Informe a data e o preço médio (o da nota de corretagem ou do informe da corretora) para o painel calcular o lucro e o imposto.</div>
    <Table>
      <thead><tr><th>Ativo</th><th>Quantidade</th><th>Classe</th><th>Data</th><th>Preço médio (R$)</th><th></th></tr></thead>
      <tbody>{pendingItems.map(p => {
        const c = de(p);
        return (
          <tr key={p.t}>
            <td><span className="tk">{p.t}</span></td><td>{qty(p.q)}</td>
            <td>{p.cripto ? "Cripto" : <Select aria-label={`Classe de ${p.t}`} value={c.classe} onChange={e => changes(p.t, { classe: e.target.value as AssetClass }, p)}>
              {(["acao", "fii", "etf", "bdr", "exterior"] as AssetClass[]).map(k => <option key={k} value={k}>{CLASS_NAME[k]}</option>)}</Select>}</td>
            <td><Input type="date" aria-label={`Data do saldo inicial de ${p.t}`} max={todayIso()} value={c.data} onChange={e => changes(p.t, { data: e.target.value }, p)} /></td>
            <td><Input type="number" step="any" min="0" aria-label={`Preço médio de ${p.t}`} value={c.pm} onChange={e => changes(p.t, { pm: e.target.value }, p)} /></td>
            <td><button type="button" className="primary" disabled={!(Number(c.pm) > 0)} onClick={() => save(p)}>Salvar</button></td>
          </tr>
        );
      })}</tbody>
    </Table>
  </>;
}
