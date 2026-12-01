import { useEffect, type ComponentType } from "react";
import { Link, useLocation } from "react-router";
import { usePageTitle } from "../../lib/usePageTitle";
import { useFixedIncome } from "../../lib/marketData";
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

type Tool = { id: string; name: string; description: string; Component: ComponentType };

export const TOOLS: Tool[] = [
  { id: "carteira-mercado", name: "Carteira × CDI, Ibovespa e IFIX", description: "Como a sua composição de hoje teria se saído contra o CDI e os índices da bolsa.", Component: PortfolioVsMarket },
  { id: "renda-fixa", name: "Projeção da renda fixa", description: "Quanto os seus títulos de renda fixa vão valer numa data futura, já descontado o IR.", Component: FixedIncomeProjection },
  { id: "aportes", name: "Simulador de aportes", description: "Quanto você terá aportando todo mês, e quando chega na meta de patrimônio ou de renda.", Component: CompoundSimulator },
  { id: "ipca-pre", name: "IPCA+ × Prefixado", description: "Qual inflação faz os dois títulos empatarem, e quem ganha com a inflação que você espera.", Component: IpcaVsFixedRate },
  { id: "termometro", name: "Termômetro econômico", description: "IPCA, Selic, CDI e juros reais, com histórico e expectativas do mercado.", Component: MarketThermometer },
  { id: "comparador", name: "Comparador de renda fixa", description: "CDB, LCI, LCA e Tesouro lado a lado, com IR e cenários de juros e inflação do Focus.", Component: FixedIncomeComparator },
  { id: "marcacao", name: "Marcação a mercado", description: "Quanto você recebe vendendo um Tesouro antes do vencimento, e se compensa mais que manter.", Component: MarkToMarket },
  { id: "analisador", name: "Analisador de ações e FIIs", description: "Pontuação de 0 a 100 de ações e FIIs pelos fundamentos, com o peso de cada critério.", Component: StockAnalyzer },
  { id: "planejador", name: "Planejador de metas", description: "Quanto aportar por mês para chegar na sua meta, comparado com o que sobra do seu orçamento.", Component: GoalPlanner },
  { id: "moradia", name: "Alugar × Financiar", description: "Quem termina com mais patrimônio: financiando o imóvel ou alugando e investindo a diferença.", Component: RentVsBuy },
  { id: "monte-carlo", name: "Monte Carlo", description: "Milhares de futuros de inflação e juros: a faixa de resultados do pós-fixado, do IPCA+ e do prefixado.", Component: MonteCarlo },
];

export function ToolsPage() {
  const { hash } = useLocation();
  const tool = TOOLS.find(t => t.id === hash.slice(1));
  usePageTitle(tool ? tool.name : "Ferramentas");
  // A página já carrega a carteira e as taxas do BCB (as ferramentas usam; o cabeçalho mostra a hora)
  useFixedIncome();
  useEffect(() => { scrollTo(0, 0); }, [tool]);
  if (tool) return <><BackLink /><tool.Component /></>;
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
          <div className="tool-body"><h3>{t.name}</h3><p>{t.description}</p></div>
        </Link>
      ))}
    </div>
  </>;
}

function BackLink() {
  return <Link className="tool-back" to={{ hash: "" }}>← Ferramentas</Link>;
}
