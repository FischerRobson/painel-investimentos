import { useQuery } from "@tanstack/react-query";
import { usePageTitle } from "../../lib/usePageTitle";
import { brl, money } from "../../lib/format";
import { ApiError, getJson } from "../../lib/api";
import { useExchangeRates } from "../../lib/exchangeRates";
import { barsConfig } from "../../lib/charts";
import { PanelSkeleton } from "../../components/Skeletons";
import { ChartBox } from "../../components/ui/ChartBox";
import { ErrorPanel } from "../../components/ui/ErrorPanel";
import { Table } from "../../components/ui/Table";
import { Tile, Tiles } from "../../components/ui/Tiles";

type Costs = {
  aviso?: string; fetchedAt: number; previsaoMes: number | null;
  meses: { mes: string; total: number; servicos?: { nome: string; valor: number }[] }[];
  diario?: { dia: string; valor: number }[];
};
type BrapiUsageData = { enabled: false } | {
  enabled: true; plano?: string; limite: number; usado: number; restante: number;
  janela: "billing-cycle" | "rolling-30d" | string; inicio?: string; fim?: string; fetchedAt: number;
};

const usd = (v: number | null | undefined) => v == null ? "—" : "US$ " + brl(v, v > 0 && v < 0.01 ? 4 : 2);
const usdAxis = (v: number) => "US$ " + brl(v, v < 1 ? 2 : 0);
const time = (ms: number) => new Date(ms).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const isoBR = (d?: string | null) => d ? d.split("-").reverse().join("/") : "—";
const monthName = (m: string) => new Date(m + "-15T12:00:00").toLocaleDateString("pt-BR", { month: "short", year: "2-digit" });
const msg = (e: unknown, fallback: string) => e instanceof ApiError ? e.message : fallback;

export function CostsPage() {
  usePageTitle("Custos");
  const costs = useQuery({ queryKey: ["custos"], queryFn: () => getJson<Costs>("/api/custos") });
  const dollar = useExchangeRates(2).data?.quotes.USD?.bid;
  const reals = (v: number | null | undefined) => dollar && v != null ? `≈ ${money(v * dollar)}` : "";

  let body;
  if (costs.isError) body = <ErrorPanel>{msg(costs.error, "Não consegui carregar os custos agora.")}</ErrorPanel>;
  else if (!costs.data) body = <PanelSkeleton tiles={3} chart text="Carregando os custos…" />;
  else {
    const c = costs.data, months = c.meses || [], current = months[months.length - 1], previous = months[months.length - 2];
    body = <>
      <div className="panel">
        <h2>Custos da AWS</h2>
        <div className="hint">Total da conta AWS (que só tem este app), em dólar, antes de créditos. Atualiza a cada 12 h, porque cada consulta à API de custos da AWS custa US$ 0,01.</div>
        {c.aviso && <div className="offline" style={{ marginTop: 8 }}>{c.aviso}</div>}
        {current && (
          <Tiles>
            <Tile label="Este mês (até agora)" value={usd(current.total)} detail={reals(current.total)} />
            <Tile label="Previsão para o mês" value={usd(c.previsaoMes)} detail={c.previsaoMes != null ? reals(c.previsaoMes) : "a AWS ainda não tem dados suficientes"} />
            <Tile label="Mês passado" value={previous ? usd(previous.total) : "—"} detail={previous ? reals(previous.total) : ""} />
          </Tiles>
        )}
      </div>
      {months.length > 0 && (
        <div className="panel"><h2>Últimos meses</h2><ChartBox deps={[c.fetchedAt]} config={() => barsConfig(months.map(m => monthName(m.mes)), months.map(m => m.total), usd, usdAxis)} /></div>
      )}
      {current?.servicos?.length
        ? <div className="panel"><h2>Por serviço neste mês</h2>
            <Table>
              <thead><tr><th>Serviço</th><th>Custo</th><th>Em reais</th><th>% do mês</th></tr></thead>
              <tbody>{current.servicos.map(s => (
                <tr key={s.nome}><td>{s.nome}</td><td>{usd(s.valor)}</td><td>{reals(s.valor)}</td><td>{current.total ? brl(s.valor / current.total * 100, 1) + "%" : "—"}</td></tr>
              ))}</tbody>
            </Table></div>
        : current && <div className="panel hint">Nenhum custo registrado neste mês até agora (tudo dentro do nível gratuito).</div>}
      {c.diario?.length ? (
        <div className="panel"><h2>Dia a dia neste mês</h2><ChartBox deps={[c.fetchedAt]} config={() => barsConfig(c.diario!.map(d => d.dia.slice(8, 10)), c.diario!.map(d => d.valor), usd, usdAxis)} /></div>
      ) : null}
      <div className="status" style={{ margin: "4px 2px 16px" }}>Dados de {time(c.fetchedAt)}.</div>
    </>;
  }
  return <>{body}<BrapiUsagePanel /></>;
}

function BrapiUsagePanel() {
  const usage = useQuery({ queryKey: ["brapi-uso"], queryFn: () => getJson<BrapiUsageData>("/api/brapi/uso") });
  if (usage.isError) return <ErrorPanel>{msg(usage.error, "Não consegui carregar o consumo da brapi agora.")}</ErrorPanel>;
  const u = usage.data;
  if (!u) return null;
  if (!u.enabled) return <div className="panel"><h2>Consultas da brapi.dev</h2><div className="hint">Sem token da brapi configurado: as cotações vêm só do Yahoo Finance.</div></div>;
  const n = (v: number) => v.toLocaleString("pt-BR"), p = u.limite ? Math.min(100, u.usado / u.limite * 100) : 0;
  const plan = ({ free: "gratuito", startup: "Startup", pro: "Pro" } as Record<string, string>)[u.plano ?? ""] || u.plano || "atual";
  const day = (iso?: string) => iso ? isoBR(iso.slice(0, 10)) : "—";
  const timeWindow = u.janela === "billing-cycle"
    ? { k: "Renova em", v: day(u.fim), s: `ciclo de cobrança desde ${day(u.inicio)}` }
    : { k: "Janela", v: "30 dias", s: `contagem corrida, desde ${day(u.inicio)}` };
  return (
    <div className="panel">
      <h2>Consultas da brapi.dev</h2>
      <div className="hint">Cotações da B3. O plano {plan} permite {n(u.limite)} consultas; acima disso, as cotações passam a vir do Yahoo Finance.</div>
      <Tiles>
        <Tile label="Usadas" value={n(u.usado)} detail={<>{brl(p, 1)}% do limite</>} />
        <Tile label="Restantes" value={n(u.restante)} detail={<>de {n(u.limite)}</>} />
        <Tile label={timeWindow.k} value={timeWindow.v} detail={timeWindow.s} />
      </Tiles>
      <div className="uso-bar" role="meter" aria-label="Consultas usadas" aria-valuemin={0} aria-valuemax={u.limite} aria-valuenow={u.usado}>
        <span className={p >= 80 ? "alto" : undefined} style={{ width: p + "%" }} />
      </div>
      <div className="status" style={{ marginTop: 8 }}>Dados de {time(u.fetchedAt)}.</div>
    </div>
  );
}
