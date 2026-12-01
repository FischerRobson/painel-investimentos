// Posição: cada ativo da carteira com a linha do tempo desde o primeiro aporte (quantidade, valor aplicado, saldo bruto pelo
// fechamento de cada pregão, proventos e preço médio), e a evolução do patrimônio no fim da página. Contas em motor/posicao.ts;
// as cotações vêm de /api/precos (Yahoo, dois anos).
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ChartConfiguration } from "chart.js";
import { usePageTitle } from "../../lib/usePageTitle";
import { getJson } from "../../lib/api";
import { usePortfolio } from "../../lib/carteira";
import { hojeISO, isoBR, useHistory } from "../../lib/dados";
import { big, money } from "../../lib/formato";
import { css, gridOpts, tickOpts, tooltipOpts } from "../../lib/graficos";
import { somaMeses } from "../../lib/orcamento";
import { ChartCanvas } from "../../components/ChartCanvas";
import { ChartSkeleton, PanelSkeleton } from "../../components/Skeletons";
import { PortfolioError } from "../../components/PortfolioError";
import { ativosComOperacao, NOME_CLASSE, serieDaPosicao, type Fechamento, type PontoPosicao, type Provento, type Operacao } from "../../motor";
import { PortfolioHistory } from "../portfolio/PortfolioHistory";

const PERIODOS: { id: string; nome: string; meses: number | null }[] = [
  { id: "3", nome: "3 meses", meses: 3 }, { id: "6", nome: "6 meses", meses: 6 },
  { id: "12", nome: "12 meses", meses: 12 }, { id: "tudo", nome: "Desde o início", meses: null },
];

export function AssetPositionPage() {
  usePageTitle("Posição");
  const carteira = usePortfolio();
  const hist = useHistory();
  const [escolhido, setEscolhido] = useState<string | null>(null);
  const [periodo, setPeriodo] = useState("12");

  if (carteira.erro) return <PortfolioError msg={carteira.erro} />;
  if (!carteira.doc) return <PanelSkeleton tiles={0} linhas={4} />;
  const ops = carteira.doc.operacoes ?? [], proventos = carteira.doc.proventos ?? [];
  const ativos = ativosComOperacao(ops);
  const ativo = escolhido && ativos.some(a => a.ativo === escolhido) ? escolhido : ativos.find(a => a.qtd > 0)?.ativo ?? ativos[0]?.ativo ?? null;
  const tipos = Object.fromEntries(ativos.map(a => [a.ativo, NOME_CLASSE[a.classe as keyof typeof NOME_CLASSE] ?? a.classe]));

  return <>
    <div className="panel">
      <h2>Posição por ativo</h2>
      <div className="hint">Cada ativo desde o primeiro aporte: quantidade, quanto foi pago, quanto vale no fechamento de cada pregão e
        quanto já voltou em proventos. Ativos com quantidade zero já foram vendidos por completo. Exterior e cripto ficam de fora.</div>
      {!ativos.length ? <div className="status">Nenhuma operação de ação, FII, ETF ou BDR da B3 lançada ainda.</div>
        : <div className="legend leg-ativos" role="group" aria-label="Ativos">
          {ativos.map(a => (
            <button key={a.ativo} type="button" className={a.ativo === ativo ? undefined : "off"} aria-pressed={a.ativo === ativo}
              onClick={() => setEscolhido(a.ativo)}>
              <b>{a.ativo}</b> <span className="muted">{a.qtd > 0 ? `${a.qtd.toLocaleString("pt-BR", { maximumFractionDigits: 8 })} un.` : "zerado"}</span>
            </button>
          ))}
        </div>}
    </div>

    {ativo && <div className="panel">
      <h2>{ativo}</h2>
      <div className="seg" role="group" aria-label="Período">
        {PERIODOS.map(p => <button key={p.id} type="button" className={p.id === periodo ? "on" : undefined} aria-pressed={p.id === periodo} onClick={() => setPeriodo(p.id)}>{p.nome}</button>)}
      </div>
      <AssetTimeline key={ativo} ativo={ativo} ops={ops} proventos={proventos} periodo={periodo} />
    </div>}

    <PortfolioHistory hist={hist.data ?? {}} tipos={tipos} />
  </>;
}

function AssetTimeline({ ativo, ops, proventos, periodo }: { ativo: string; ops: Operacao[]; proventos: Provento[]; periodo: string }) {
  const q = useQuery({
    queryKey: ["precos", ativo], retry: false, staleTime: 30 * 60_000,
    queryFn: () => getJson<Fechamento[]>(`/api/precos/${encodeURIComponent(ativo)}`),
  });
  if (q.isPending) return <ChartSkeleton altura={300} texto={`Buscando as cotações de ${ativo}…`} />;
  if (q.isError) return <div className="status down">Não consegui as cotações de {ativo} agora.</div>;

  const hoje = hojeISO();
  const periodoEscolhido = PERIODOS.find(p => p.id === periodo);
  const corte = periodoEscolhido?.meses ? somaMeses(hoje.slice(0, 7), -periodoEscolhido.meses) + "-01" : "0000-00-00";
  const pontos = serieDaPosicao(ops, proventos, q.data, ativo).filter(p => p.data >= corte);
  if (!pontos.length) return <div className="status">Sem posição neste período.</div>;
  const ultimo = pontos[pontos.length - 1];

  return <>
    <div className="tiles">
      <div className="tile"><div className="k">Quantidade</div><div className="v">{ultimo.qtd.toLocaleString("pt-BR", { maximumFractionDigits: 8 })}</div><div className="s">em {isoBR(ultimo.data)}</div></div>
      <div className="tile"><div className="k">Preço médio</div><div className="v">{money(ultimo.pm)}</div><div className="s">com proventos: {money(ultimo.pmComProventos)}</div></div>
      <div className="tile"><div className="k">Valor aplicado</div><div className="v">{money(ultimo.custo)}</div><div className="s">com proventos descontados: {money(ultimo.descontado)}</div></div>
      <div className="tile"><div className="k">Saldo bruto</div><div className="v">{money(ultimo.saldo)}</div><div className="s">recebido em proventos: {money(ultimo.proventos)}</div></div>
    </div>
    <div className="legend">
      <span><i style={{ background: "var(--s1)" }} />Saldo bruto</span>
      <span><i style={{ background: "var(--s2)" }} />Valor aplicado</span>
      <span><i style={{ background: "var(--s3)" }} />Valor aplicado com desconto de proventos</span>
      <span><i style={{ background: "var(--s4)" }} />Proventos da posição</span>
    </div>
    <div className="proj-box" style={{ height: 320 }}>
      <ChartCanvas rotulo={`Posição de ${ativo} ao longo do tempo`} deps={[ativo, periodo, pontos.length, ultimo.data]}
        config={() => configPosicao(pontos)} />
    </div>
    <div className="status">Saldo bruto = quantidade × fechamento do pregão (Yahoo). Valor aplicado = o que foi pago pelo custo médio das vendas.
      Cotações de até 2 anos, então o "desde o início" começa no mais antigo entre o primeiro aporte e esse limite.</div>
  </>;
}

function configPosicao(pontos: PontoPosicao[]): ChartConfiguration<"line"> {
  const linha = (label: string, valores: number[], cor: string, dash?: number[]) => ({
    label, data: valores, borderColor: css(cor), backgroundColor: css(cor), borderWidth: 2, borderDash: dash,
    pointRadius: 0, pointHoverRadius: 4, tension: 0.15,
  });
  return {
    type: "line",
    data: {
      labels: pontos.map(p => isoBR(p.data).slice(0, 5)),
      datasets: [
        linha("Saldo bruto", pontos.map(p => p.saldo), "--s1"),
        linha("Valor aplicado", pontos.map(p => p.custo), "--s2", [6, 4]),
        linha("Valor aplicado com desconto de proventos", pontos.map(p => p.descontado), "--s3"),
        linha("Proventos da posição", pontos.map(p => p.proventos), "--s4"),
      ],
    },
    options: {
      maintainAspectRatio: false, animation: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          ...tooltipOpts(), mode: "index", intersect: false,
          callbacks: {
            label: i => `${i.dataset.label}: ${money(i.parsed.y ?? 0)}`,
            afterBody: items => {
              const p = pontos[items[0]?.dataIndex ?? 0];
              return p ? [`Quantidade: ${p.qtd.toLocaleString("pt-BR", { maximumFractionDigits: 8 })}`, `Preço médio: ${money(p.pm)}`,
                `Preço médio com proventos: ${money(p.pmComProventos)}`] : [];
            },
          },
        },
      },
      scales: {
        x: { grid: { display: false }, border: { color: css("--border") }, ticks: { ...tickOpts(), maxRotation: 0, autoSkip: true, maxTicksLimit: 8 } },
        y: { grid: gridOpts(), border: { display: false }, ticks: { ...tickOpts(), maxTicksLimit: 5, callback: v => big(Number(v)) } },
      },
    },
  };
}
