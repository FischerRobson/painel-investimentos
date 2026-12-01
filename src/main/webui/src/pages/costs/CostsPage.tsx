import { useQuery } from "@tanstack/react-query";
import { usePageTitle } from "../../lib/usePageTitle";
import { brl, money } from "../../lib/formato";
import { ErroApi, getJson } from "../../lib/api";
import { useExchangeRates } from "../../lib/cambio";
import { configBarras } from "../../lib/graficos";
import { PanelSkeleton } from "../../components/Skeletons";
import { ChartBox } from "../../components/ui/ChartBox";
import { ErrorPanel } from "../../components/ui/ErrorPanel";
import { Table } from "../../components/ui/Table";
import { Tile, Tiles } from "../../components/ui/Tiles";

type Custos = {
  aviso?: string; fetchedAt: number; previsaoMes: number | null;
  meses: { mes: string; total: number; servicos?: { nome: string; valor: number }[] }[];
  diario?: { dia: string; valor: number }[];
};
type UsoBrapi = { enabled: false } | {
  enabled: true; plano?: string; limite: number; usado: number; restante: number;
  janela: "billing-cycle" | "rolling-30d" | string; inicio?: string; fim?: string; fetchedAt: number;
};

const usd = (v: number | null | undefined) => v == null ? "—" : "US$ " + brl(v, v > 0 && v < 0.01 ? 4 : 2);
const usdEixo = (v: number) => "US$ " + brl(v, v < 1 ? 2 : 0);
const hora = (ms: number) => new Date(ms).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const isoBR = (d?: string | null) => d ? d.split("-").reverse().join("/") : "—";
const nomeMes = (m: string) => new Date(m + "-15T12:00:00").toLocaleDateString("pt-BR", { month: "short", year: "2-digit" });
const msg = (e: unknown, padrao: string) => e instanceof ErroApi ? e.message : padrao;

export function CostsPage() {
  usePageTitle("Custos");
  const custos = useQuery({ queryKey: ["custos"], queryFn: () => getJson<Custos>("/api/custos") });
  const dolar = useExchangeRates(2).data?.quotes.USD?.bid;
  const reais = (v: number | null | undefined) => dolar && v != null ? `≈ ${money(v * dolar)}` : "";

  let corpo;
  if (custos.isError) corpo = <ErrorPanel>{msg(custos.error, "Não consegui carregar os custos agora.")}</ErrorPanel>;
  else if (!custos.data) corpo = <PanelSkeleton tiles={3} grafico texto="Carregando os custos…" />;
  else {
    const c = custos.data, meses = c.meses || [], atual = meses[meses.length - 1], anterior = meses[meses.length - 2];
    corpo = <>
      <div className="panel">
        <h2>Custos da AWS</h2>
        <div className="hint">Total da conta AWS (que só tem este app), em dólar, antes de créditos. Atualiza a cada 12 h, porque cada consulta à API de custos da AWS custa US$ 0,01.</div>
        {c.aviso && <div className="offline" style={{ marginTop: 8 }}>{c.aviso}</div>}
        {atual && (
          <Tiles>
            <Tile label="Este mês (até agora)" value={usd(atual.total)} detail={reais(atual.total)} />
            <Tile label="Previsão para o mês" value={usd(c.previsaoMes)} detail={c.previsaoMes != null ? reais(c.previsaoMes) : "a AWS ainda não tem dados suficientes"} />
            <Tile label="Mês passado" value={anterior ? usd(anterior.total) : "—"} detail={anterior ? reais(anterior.total) : ""} />
          </Tiles>
        )}
      </div>
      {meses.length > 0 && (
        <div className="panel"><h2>Últimos meses</h2><ChartBox deps={[c.fetchedAt]} config={() => configBarras(meses.map(m => nomeMes(m.mes)), meses.map(m => m.total), usd, usdEixo)} /></div>
      )}
      {atual?.servicos?.length
        ? <div className="panel"><h2>Por serviço neste mês</h2>
            <Table>
              <thead><tr><th>Serviço</th><th>Custo</th><th>Em reais</th><th>% do mês</th></tr></thead>
              <tbody>{atual.servicos.map(s => (
                <tr key={s.nome}><td>{s.nome}</td><td>{usd(s.valor)}</td><td>{reais(s.valor)}</td><td>{atual.total ? brl(s.valor / atual.total * 100, 1) + "%" : "—"}</td></tr>
              ))}</tbody>
            </Table></div>
        : atual && <div className="panel hint">Nenhum custo registrado neste mês até agora (tudo dentro do nível gratuito).</div>}
      {c.diario?.length ? (
        <div className="panel"><h2>Dia a dia neste mês</h2><ChartBox deps={[c.fetchedAt]} config={() => configBarras(c.diario!.map(d => d.dia.slice(8, 10)), c.diario!.map(d => d.valor), usd, usdEixo)} /></div>
      ) : null}
      <div className="status" style={{ margin: "4px 2px 16px" }}>Dados de {hora(c.fetchedAt)}.</div>
    </>;
  }
  return <>{corpo}<BrapiUsagePanel /></>;
}

function BrapiUsagePanel() {
  const uso = useQuery({ queryKey: ["brapi-uso"], queryFn: () => getJson<UsoBrapi>("/api/brapi/uso") });
  if (uso.isError) return <ErrorPanel>{msg(uso.error, "Não consegui carregar o consumo da brapi agora.")}</ErrorPanel>;
  const u = uso.data;
  if (!u) return null;
  if (!u.enabled) return <div className="panel"><h2>Consultas da brapi.dev</h2><div className="hint">Sem token da brapi configurado: as cotações vêm só do Yahoo Finance.</div></div>;
  const n = (v: number) => v.toLocaleString("pt-BR"), p = u.limite ? Math.min(100, u.usado / u.limite * 100) : 0;
  const plano = ({ free: "gratuito", startup: "Startup", pro: "Pro" } as Record<string, string>)[u.plano ?? ""] || u.plano || "atual";
  const dia = (iso?: string) => iso ? isoBR(iso.slice(0, 10)) : "—";
  const janela = u.janela === "billing-cycle"
    ? { k: "Renova em", v: dia(u.fim), s: `ciclo de cobrança desde ${dia(u.inicio)}` }
    : { k: "Janela", v: "30 dias", s: `contagem corrida, desde ${dia(u.inicio)}` };
  return (
    <div className="panel">
      <h2>Consultas da brapi.dev</h2>
      <div className="hint">Cotações da B3. O plano {plano} permite {n(u.limite)} consultas; acima disso, as cotações passam a vir do Yahoo Finance.</div>
      <Tiles>
        <Tile label="Usadas" value={n(u.usado)} detail={<>{brl(p, 1)}% do limite</>} />
        <Tile label="Restantes" value={n(u.restante)} detail={<>de {n(u.limite)}</>} />
        <Tile label={janela.k} value={janela.v} detail={janela.s} />
      </Tiles>
      <div className="uso-bar" role="meter" aria-label="Consultas usadas" aria-valuemin={0} aria-valuemax={u.limite} aria-valuenow={u.usado}>
        <span className={p >= 80 ? "alto" : undefined} style={{ width: p + "%" }} />
      </div>
      <div className="status" style={{ marginTop: 8 }}>Dados de {hora(u.fetchedAt)}.</div>
    </div>
  );
}
