// Evolução do patrimônio: os investimentos na foto das 18h dos dias de pregão da B3 (/api/historico; bens ficam de fora).
// Clicar num ponto do gráfico (ou escolher o dia na lista) mostra as posições daquele dia (/api/positions/AAAA-MM-DD).
// Dias em que uma cotação falhou usam o último valor conhecido e ficam marcados no gráfico.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { addDays, cdiFactor, cashFlowsFromTrades, governed, handle, profitability, type FixedIncomeHolding } from "../../motor";
import { groupPositions } from "../../lib/gruposPosicoes";
import { getJson } from "../../lib/api";
import { usePortfolio } from "../../lib/carteira";
import { isoBR, usePositionDates, usePositions, type DayPositionsData, type PositionRow } from "../../lib/dados";
import { big, brl, money, pct, signCls } from "../../lib/formato";
import { FX_SYM } from "../../lib/cambio";
import { lineChartConfig, css } from "../../lib/graficos";
import { Legend, Select, Field } from "../../components/Fields";
import { RowsSkeleton } from "../../components/Skeletons";
import { ChartBox } from "../../components/ui/ChartBox";
import { Table } from "../../components/ui/Table";
import { Tile, Tiles } from "../../components/ui/Tiles";
import { SignedMoney } from "../../components/ui/SignedMoney";
import { todayIso } from "../../lib/todayIso";

type Snapshot = { t: number; i: number; stale?: { asset: string; since?: string }[]; missing?: string[] };

// "valor anterior para PETR4 (de 20/11/2026); sem valor para BTC"
export function snapshotScore(f: Snapshot): string {
  const since = (d?: string) => /^\d{4}-\d{2}-\d{2}$/.test(d || "") ? isoBR(d) : d;
  const stale = (f.stale || []).map(s => s.asset + (s.since ? ` (de ${since(s.since)})` : ""));
  const missing = f.missing || [];
  return [stale.length ? "valor anterior para " + stale.join(", ") : "", missing.length ? "sem valor para " + missing.join(", ") : ""]
    .filter(Boolean).join("; ");
}

function Delta({ a, b }: { a: number; b: number }) {
  const d = b - a;
  return <><SignedMoney value={d} /> <span className="muted">{a ? pct((b / a - 1) * 100) : ""}</span></>;
}

// tipos: o tipo de hoje de cada ticker (FII, Exterior...), para separar as posições
export function PortfolioHistory({ hist: gross, tipos: kinds }: { hist: Record<string, unknown>; tipos: Record<string, string> }) {
  const hist = gross as Record<string, Snapshot>;
  const days = Object.keys(hist).sort();
  const [day, setDay] = useState<string | null>(null);
  const { doc } = usePortfolio();
  const hasTrades = !!doc?.operacoes?.length;
  const cdi = useQuery({
    queryKey: ["cdi-periodo", days[0], days.at(-1)], enabled: hasTrades && days.length > 1, retry: false, staleTime: Infinity,
    queryFn: async () => {
      const { cdi: series } = await getJson<{ cdi: [string, number][] }>(`/api/rates?from=${days[0]}`);
      return (cdiFactor(series, days[0], days.at(-1)!) - 1) * 100;
    },
  });
  const dates = usePositionDates();
  const intro = "O painel tira uma foto dos seus investimentos às 18h (horário de Brasília) nos dias de pregão da B3, mesmo sem você abrir a página.";
  if (days.length < 2) return (
    <div className="panel"><h2>Evolução do patrimônio</h2>
      <div className="hint" style={{ marginTop: 6 }}>{intro} {days.length ? `A primeira foi em ${isoBR(days[0])}; o gráfico aparece a partir do segundo dia.` : "A primeira sai no próximo dia de pregão, às 18h."}</div>
      {days.length === 1 && <DayPositions dia={days[0]} tipos={kinds} primeiraComPosicoes={dates.data?.[0]} />}
    </div>
  );
  const first = hist[days[0]], last = hist[days[days.length - 1]];
  const d30 = days.filter(d => d <= addDays(todayIso(), -30)).pop();
  const flagged = days.filter(d => snapshotScore(hist[d])).slice(-5).reverse();
  const x = (d: string) => new Date(d + "T12:00:00").getTime();
  const marked = new Set(days.flatMap((d, i) => snapshotScore(hist[d]) ? [i] : []));
  const withPositions = [...(dates.data ?? [])].reverse();
  const twr = returnWithoutContributions(days.map(d => ({ data: d, valor: hist[d].i })), doc);

  return (
    <div className="panel"><h2>Evolução do patrimônio</h2>
      <div className="hint">{intro} Inclui aportes e retiradas, então não é só rentabilidade.</div>
      <Tiles>
        <Tile label={<>Desde {isoBR(days[0])}</>} value={<><Delta a={first.i} b={last.i} /></>} valueStyle={{ fontSize: 16 }} detail="investimentos" />
        {d30 && <Tile label="Últimos 30 dias" value={<><Delta a={hist[d30].i} b={last.i} /></>} valueStyle={{ fontSize: 16 }} detail="investimentos" />}
        {twr.total != null && <Tile label="Rentabilidade sem aportes" value={pct(twr.total)} tone={signCls(twr.total)} valueStyle={{ fontSize: 16 }} detail={<>desde {isoBR(days[0])}{cdi.data != null ? ` · CDI ${pct(cdi.data)}${cdi.data > 0 ? ` (${brl(twr.total / cdi.data * 100, 0)}% do CDI)` : ""}` : ""}</>} />}
        <Tile label="Última foto" value={isoBR(days[days.length - 1])} valueStyle={{ fontSize: 16 }} detail={<>{days.length} dias salvos</>} />
      </Tiles>
      <Legend itens={[["Investimentos", "var(--s1)"], ...(flagged.length ? [["Usou valor anterior", "var(--s4)"] as [string, string]] : [])]} />
      <ChartBox rotulo="Evolução dos investimentos; clique num dia para ver as posições" deps={[JSON.stringify(hist)]}
          config={canvas => lineChartConfig(canvas, [
            { label: "Investimentos", color: css("--s1"), data: days.map(d => ({ x: x(d), y: hist[d].i })), marked, markColor: css("--s4") },
          ], {
            fmtY: v => "R$ " + big(v), fmtTip: v => money(v), height: 230,
            tipFooter: i => { const n = snapshotScore(hist[days[i]]); return n ? "⚠ " + n : "Clique para ver as posições"; },
            aoClicar: i => setDay(days[i]),
          })} />
      {flagged.length > 0 && <>
        <div className="hint" style={{ marginTop: 8 }}>Quando uma cotação falha na hora da foto, o painel usa o último valor conhecido e marca o dia:</div>
        <ul className="hint" style={{ margin: "4px 0 0 18px" }}>{flagged.map(d => <li key={d}>{isoBR(d)}: {snapshotScore(hist[d])}</li>)}</ul>
      </>}
      <div className="w-add" style={{ marginTop: 12 }}>
        <Field inline rotulo="Posições do dia"><Select value={day ?? ""} onChange={e => setDay(e.target.value || null)} aria-label="Posições do dia">
            <option value="">{withPositions.length ? "escolha um dia" : "nenhum dia salvo ainda"}</option>
            {withPositions.map(d => <option key={d} value={d}>{isoBR(d)}</option>)}
          </Select></Field>
        {!day && <span className="status">ou clique num ponto do gráfico.</span>}
      </div>
      {day && <DayPositions dia={day} tipos={kinds} primeiraComPosicoes={dates.data?.[0]} onFechar={() => setDay(null)} />}
    </div>
  );
}

// Retorno da carteira sem contar o dinheiro que entrou ou saiu (compras, vendas, proventos, aplicações e resgates).
// Só faz sentido com as operações lançadas: sem elas, cada compra pareceria rendimento.
function returnWithoutContributions(points: { data: string; valor: number }[], doc: ReturnType<typeof usePortfolio>["doc"]) {
  if (!doc?.operacoes?.length) return { total: null };
  const withOps = governed(doc.operacoes).rf;
  const rf = ((doc.rendaFixa ?? []) as FixedIncomeHolding[]).filter(t => !withOps.has(t.id)).map(t => ({ data: t.data, aplicado: t.aplicado }));
  return profitability(points, cashFlowsFromTrades(doc.operacoes, doc.proventos ?? [], rf));
}

function DayPositions({ dia: day, tipos: kinds, primeiraComPosicoes: firstWithPositions, onFechar: onClose }: { dia: string; tipos: Record<string, string>; primeiraComPosicoes?: string; onFechar?: () => void }) {
  const q = usePositions(day);
  const previous = usePositions(q.data?.previousDate); // para marcar a troca de faixa do IR na renda fixa
  const header = (
    <div className="w-head" style={{ marginTop: 14 }}>
      <h3 style={{ margin: 0 }}>Posições em {isoBR(day)}{q.data?.previousDate && <span className="muted" style={{ fontWeight: 400 }}> · comparadas com {isoBR(q.data.previousDate)}</span>}</h3>
      {onClose && <button type="button" className="link" onClick={onClose}>Fechar</button>}
    </div>
  );
  if (q.isPending) return <>{header}<RowsSkeleton n={5} texto="Carregando as posições…" /></>;
  if (q.isError) return <>{header}<div className="hint">Sem posições salvas neste dia{firstWithPositions && firstWithPositions > day ? ` (o painel guarda as posições desde ${isoBR(firstWithPositions)})` : ""}.</div></>;
  return <>{header}<PositionsTable d={q.data} anterior={previous.data} tipos={kinds} /></>;
}

// Renda fixa: "valor bruto (valor líquido)"
const grossNet = (gross: number | undefined, netValue: number) => gross != null ? `${money(gross)} (${money(netValue)})` : money(netValue);

function PositionsTable({ d, anterior: previous, tipos: kinds }: { d: DayPositionsData; anterior?: DayPositionsData; tipos: Record<string, string> }) {
  const { doc } = usePortfolio();
  const classes = Object.fromEntries(Object.values(handle(doc?.operacoes ?? []).posicoes).map(p => [p.ativo, p.classe]));
  const groups = groupPositions(d.positions, classes, kinds);
  const before = new Map((previous?.positions ?? []).map(l => [l.key, l]));
  // o bruto do dia anterior vem do arquivo daquele dia (0 se o título ainda não existia)
  const grossBefore = (l: PositionRow) => l.ppv === 0 ? 0 : before.get(l.key)?.gross;
  const bandBefore = new Map((previous?.positions ?? []).map(l => [l.key, l.taxRate]));
  return <>
    <Table>
      <thead><tr><th>Ativo</th><th>Quantidade</th><th>Preço</th><th>PV</th><th>PPV</th><th>PnL do dia</th></tr></thead>
      {groups.map(g => {
        const rf = g.id === "rf";
        const total = (f: (l: PositionRow) => number | undefined) => g.linhas.every(l => f(l) != null) ? g.linhas.reduce((t, l) => t + f(l)!, 0) : undefined;
        return (
          <tbody key={g.id} aria-label={g.nome}>
            <tr className="grupo">
              <th scope="rowgroup" colSpan={3}>{g.nome}</th>
              <th>{rf ? grossNet(total(l => l.gross), g.pv) : money(g.pv)}</th>
              <th>{rf ? grossNet(total(grossBefore), g.ppv) : money(g.ppv)}</th>
              <th><SignedMoney value={g.pnl} /></th>
            </tr>
            {g.linhas.map(l => {
              const taxChanged = rf && l.taxRate != null && bandBefore.get(l.key) != null && bandBefore.get(l.key) !== l.taxRate;
              return (
                <tr key={l.key}>
                  <td><span className="tk">{l.asset}</span></td>
                  <td>{quantity(l)}</td>
                  <td>{price(l)}{l.missing ? <> <span className="muted">sem preço</span></> : l.staleSince != null && <> <span className="muted" title="A cotação falhou na hora da foto: valor anterior">(de {l.staleSince ? isoBR(l.staleSince) : "antes"})</span></>}</td>
                  <td>{rf ? grossNet(l.gross, l.pv) : money(l.pv)}</td>
                  <td>{rf ? grossNet(grossBefore(l), l.ppv) : money(l.ppv)}</td>
                  <td><SignedMoney value={l.pnl} />{taxChanged && <> <span className="muted" title={`IR passou de ${brl(bandBefore.get(l.key)! * 100, 1)}% para ${brl(l.taxRate! * 100, 1)}%`}>mudou a faixa de IR</span></>}</td>
                </tr>
              );
            })}
          </tbody>
        );
      })}
      <tfoot><tr><th>Total</th><th></th><th></th><th>{money(d.totals.pv)}</th><th>{money(d.totals.ppv)}</th><th><SignedMoney value={d.totals.pnl} /></th></tr></tfoot>
    </Table>
    <div className="status">PV = preço × quantidade · PPV = PV do dia anterior · PnL = quantidade do dia anterior × variação do preço (compras e vendas não contam como lucro).
      Renda fixa: PV e PPV aparecem como valor bruto (valor líquido), o total geral usa o líquido, quantidade = valor aplicado e preço = valor líquido na curva por real aplicado.</div>
  </>;
}

function quantity(l: PositionRow): string {
  if (l.kind === "fixedIncome") return money(l.notional);
  if (l.kind === "fx") return (FX_SYM[l.asset] || l.asset) + " " + brl(l.notional, l.asset === "JPY" || l.asset === "ARS" ? 0 : 2);
  if (l.kind === "crypto") return brl(l.notional, 8).replace(/0+$/, "").replace(/,$/, "");
  return brl(l.notional, l.notional % 1 ? 2 : 0);
}

function price(l: PositionRow): string {
  if (l.kind === "fixedIncome") return brl(l.price, 4);
  if (l.kind === "fx") return "R$ " + brl(l.price, l.price < 0.1 ? 5 : 4);
  return money(l.price);
}
