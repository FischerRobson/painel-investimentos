// /ferramentas: hub de cards; cada ferramenta abre em /ferramentas#<id> (as contas ficam no motor).
import { useEffect, type ComponentType } from "react";
import { Link, useLocation } from "react-router";
import { usePageTitle } from "../../lib/usePageTitle";
import { useFixedIncome } from "../../lib/dados";
import { TOOL_ART } from "./art";
import { FixedIncomeProjection } from "./FixedIncomeProjection";
import { CompoundSimulator } from "./CompoundSimulator";
import { IpcaVsFixedRate } from "./IpcaVsFixedRate";
import { MarketThermometer } from "./MarketThermometer";
import { FixedIncomeComparator } from "./FixedIncomeComparator";
import { MarkToMarket } from "./MarkToMarket";
import { StockAnalyzer } from "./StockAnalyzer";
import { GoalPlanner } from "./GoalPlanner";
import { RentVsBuy } from "./RentVsBuy";
import { MonteCarlo } from "./MonteCarlo";
import { PortfolioVsMarket } from "./PortfolioVsMarket";

type Ferramenta = { id: string; nome: string; desc: string; Componente: ComponentType };

export const TOOLS: Ferramenta[] = [
  { id: "carteira-mercado", nome: "Carteira × CDI, Ibovespa e IFIX", desc: "Como a sua composição de hoje teria se saído contra o CDI e os índices da bolsa.", Componente: PortfolioVsMarket },
  { id: "renda-fixa", nome: "Projeção da renda fixa", desc: "Quanto os seus títulos de renda fixa vão valer numa data futura, já descontado o IR.", Componente: FixedIncomeProjection },
  { id: "aportes", nome: "Simulador de aportes", desc: "Quanto você terá aportando todo mês, e quando chega na meta de patrimônio ou de renda.", Componente: CompoundSimulator },
  { id: "ipca-pre", nome: "IPCA+ × Prefixado", desc: "Qual inflação faz os dois títulos empatarem, e quem ganha com a inflação que você espera.", Componente: IpcaVsFixedRate },
  { id: "termometro", nome: "Termômetro econômico", desc: "IPCA, Selic, CDI e juros reais, com histórico e expectativas do mercado.", Componente: MarketThermometer },
  { id: "comparador", nome: "Comparador de renda fixa", desc: "CDB, LCI, LCA e Tesouro lado a lado, com IR e cenários de juros e inflação do Focus.", Componente: FixedIncomeComparator },
  { id: "marcacao", nome: "Marcação a mercado", desc: "Quanto você recebe vendendo um Tesouro antes do vencimento, e se compensa mais que manter.", Componente: MarkToMarket },
  { id: "analisador", nome: "Analisador de ações e FIIs", desc: "Pontuação de 0 a 100 de ações e FIIs pelos fundamentos, com o peso de cada critério.", Componente: StockAnalyzer },
  { id: "planejador", nome: "Planejador de metas", desc: "Quanto aportar por mês para chegar na sua meta, comparado com o que sobra do seu orçamento.", Componente: GoalPlanner },
  { id: "moradia", nome: "Alugar × Financiar", desc: "Quem termina com mais patrimônio: financiando o imóvel ou alugando e investindo a diferença.", Componente: RentVsBuy },
  { id: "monte-carlo", nome: "Monte Carlo", desc: "Milhares de futuros de inflação e juros: a faixa de resultados do pós-fixado, do IPCA+ e do prefixado.", Componente: MonteCarlo },
];

export function ToolsPage() {
  const { hash } = useLocation();
  const tool = TOOLS.find(t => t.id === hash.slice(1));
  usePageTitle(tool ? tool.nome : "Ferramentas");
  // A página já carrega a carteira e as taxas do BCB (as ferramentas usam; o cabeçalho mostra a hora)
  useFixedIncome();
  useEffect(() => { scrollTo(0, 0); }, [tool]);
  if (tool) return <><BackLink /><tool.Componente /></>;
  return <>
    <div className="panel">
      <h2>Ferramentas</h2>
      <div className="hint" style={{ margin: 0 }}>Simuladores e calculadoras para planejar seus investimentos. Os resultados são estimativas com as premissas que você escolher, não previsões.</div>
    </div>
    <div className="tools">
      {TOOLS.map(t => (
        <Link key={t.id} className="tool-card" to={{ hash: t.id }}>
          {/* SVG estático do próprio app (arte.ts), sem dado do usuário */}
          <div className="tool-art" dangerouslySetInnerHTML={{ __html: TOOL_ART[t.id] }} />
          <div className="tool-body"><h3>{t.nome}</h3><p>{t.desc}</p></div>
        </Link>
      ))}
    </div>
  </>;
}

function BackLink() {
  return <Link className="tool-back" to={{ hash: "" }}>← Ferramentas</Link>;
}
