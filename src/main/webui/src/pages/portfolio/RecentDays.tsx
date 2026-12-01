// Mapa da carteira e desempenho por ativo, os dois sobre os últimos 30 dias. As cotações de ações e FIIs são as que a página
// já buscou (nenhuma consulta a mais na brapi); o /api/benchmarks traz cripto, câmbio, CDI e IPCA.
// A busca (useComparativo) fica na página da Carteira, que espera o resultado antes de mostrar tudo.
import type { Comparison } from "../../lib/comparativo";
import { HeatMap } from "./HeatMap";
import { Performance } from "./Performance";

export function RecentDays({ d, erro: error, versao: version }: { d: Comparison | null; erro: string | null; versao: string }) {
  return <>
    <HeatMap d={d} erro={error} />
    <Performance d={d} erro={error} versao={version} />
  </>;
}
