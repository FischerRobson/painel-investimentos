// Páginas do app, na ordem do menu (as mesmas URLs da versão 1).
export type Page = {
  id: string;       // id do ícone (components/icons.tsx)
  caminho: string;  // relativo à base do app
  titulo: string;   // menu e <title>
};

export const PAGES: Page[] = [
  { id: "carteira", caminho: "/carteira", titulo: "Carteira" },
  { id: "operacoes", caminho: "/operacoes", titulo: "Operações" },
  { id: "posicao", caminho: "/posicao", titulo: "Posição" },
  { id: "saude", caminho: "/saude", titulo: "Saúde" },
  { id: "budget", caminho: "/orcamento", titulo: "Orçamento" },
  { id: "ferramentas", caminho: "/ferramentas", titulo: "Ferramentas" },
  { id: "ativos", caminho: "/ativos", titulo: "Ativos" },
  { id: "moedas", caminho: "/moedas", titulo: "Moedas" },
  { id: "bens", caminho: "/bens", titulo: "Bens" },
  { id: "custos", caminho: "/custos", titulo: "Custos" },
  { id: "glossario", caminho: "/glossario", titulo: "Glossário" },
];

export const pageTitle = (title: string) => `${title} · Meus Investimentos`;
