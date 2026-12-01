import { Navigate, Route, Routes } from "react-router";
import { Layout } from "./components/Layout";
import { GlossaryPage } from "./pages/glossary/GlossaryPage";
import { CurrenciesPage } from "./pages/currencies/CurrenciesPage";
import { BelongingsPage } from "./pages/belongings/BelongingsPage";
import { CostsPage } from "./pages/costs/CostsPage";
import { ToolsPage } from "./pages/tools/ToolsPage";
import { PortfolioPage } from "./pages/portfolio/PortfolioPage";
import { AssetsPage } from "./pages/assets/AssetsPage";
import { TradesPage } from "./pages/trades/TradesPage";
import { HealthPage } from "./pages/health/HealthPage";
import { BudgetPage } from "./pages/budget/BudgetPage";
import { MealVoucher } from "./pages/budget/MealVoucher";
import { MonthlyClosing, LegacyClosingRedirect } from "./pages/budget/MonthlyClosing";
import { AssetPositionPage } from "./pages/position/AssetPositionPage";
import { PAGINAS } from "./rotas";
import type { ReactElement } from "react";
import type { Sessao } from "./lib/api";

// Elemento de cada página do menu (rotas.ts)
const PAGINA: Record<string, ReactElement> = {
  carteira: <PortfolioPage />,
  operacoes: <TradesPage />,
  posicao: <AssetPositionPage />,
  ativos: <AssetsPage />,
  saude: <HealthPage />,
  budget: <BudgetPage />,
  ferramentas: <ToolsPage />,
  moedas: <CurrenciesPage />,
  bens: <BelongingsPage />,
  custos: <CostsPage />,
  glossario: <GlossaryPage />,
};

export function App({ sessao }: { sessao: Sessao }) {
  return (
    <Routes>
      <Route element={<Layout sessao={sessao} />}>
        <Route index element={<Navigate to="/carteira" replace />} />
        {PAGINAS.map(p => (
          <Route key={p.id} path={p.caminho} element={PAGINA[p.id]} />
        ))}
        {/* /projecao virou a ferramenta "Projeção da renda fixa" dentro de /ferramentas */}
        <Route path="/orcamento/vr" element={<MealVoucher />} />
        {/* O fechamento do mês fica dentro do Orçamento; /fechamento leva para o mês dele */}
        <Route path="/orcamento/:mes/fechamento" element={<MonthlyClosing />} />
        <Route path="/fechamento" element={<LegacyClosingRedirect />} />
        <Route path="/projecao" element={<Navigate to="/ferramentas#renda-fixa" replace />} />
        <Route path="*" element={<Navigate to="/carteira" replace />} />
      </Route>
    </Routes>
  );
}
