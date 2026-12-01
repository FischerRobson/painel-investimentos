// Páginas do app, na ordem do menu (as mesmas URLs da versão 1).
export type Page = {
  id: string;       // id do ícone (components/icons.tsx)
  path: string;  // relativo à base do app
  title: string;   // menu e <title>
};

export const PAGES: Page[] = [
  { id: "carteira", path: "/carteira", title: "Carteira" },
  { id: "operacoes", path: "/operacoes", title: "Operações" },
  { id: "posicao", path: "/posicao", title: "Posição" },
  { id: "saude", path: "/saude", title: "Saúde" },
  { id: "budget", path: "/orcamento", title: "Orçamento" },
  { id: "ferramentas", path: "/ferramentas", title: "Ferramentas" },
  { id: "ativos", path: "/ativos", title: "Ativos" },
  { id: "moedas", path: "/moedas", title: "Moedas" },
  { id: "bens", path: "/bens", title: "Bens" },
  { id: "custos", path: "/custos", title: "Custos" },
  { id: "glossario", path: "/glossario", title: "Glossário" },
];

export const pageTitle = (title: string) => `${title} · Meus Investimentos`;
