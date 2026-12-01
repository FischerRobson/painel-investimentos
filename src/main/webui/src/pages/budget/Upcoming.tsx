// Próximos meses: o que já está comprometido, somando as parcelas do cartão já lançadas (vindas das importações), os
// recorrentes (lançados ou previstos pelas regras) e outros lançamentos. Âncora é o mês de hoje, não o mês aberto.
import { useQueries } from "@tanstack/react-query";
import { money } from "../../lib/formato";
import { api, committedThisMonth, monthOf, addMonthsTo, monthTitle, type RecurringDoc } from "../../lib/orcamento";
import { PanelSkeleton } from "../../components/Skeletons";
import { Table } from "../../components/ui/Table";
import { Tile, Tiles } from "../../components/ui/Tiles";
import { SignedMoney } from "../../components/ui/SignedMoney";

const MONTHS = 6;
export function Upcoming({ doc }: { doc: RecurringDoc }) {
  const today = monthOf(new Date());
  const months = Array.from({ length: MONTHS }, (_, i) => addMonthsTo(today, i + 1));
  const lookups = useQueries({
    queries: months.map(m => ({ queryKey: ["orcamento-futuro", m], queryFn: () => api.lerMes(m), staleTime: 60_000, retry: false })),
  });
  if (lookups.some(c => c.isPending)) return <PanelSkeleton tiles={0} linhas={6} colunas={4} texto="Calculando os próximos meses…" />;
  const rows = months.map((m, i) => committedThisMonth(m, lookups[i].data ?? { incomes: [], expenses: [] }, doc));
  if (!rows.some(l => l.total > 0 || l.entradas > 0)) return null;
  const installments = rows.reduce((s, l) => s + l.parcelas, 0), total = rows.reduce((s, l) => s + l.total, 0);
  const error = lookups.some(c => c.isError);

  return (
    <div className="panel">
      <h2>Próximos meses</h2>
      <div className="hint">O que já está comprometido: parcelas do cartão lançadas nas importações, lançamentos recorrentes (previstos pelas regras até serem criados) e outros lançamentos já feitos nesses meses.</div>
      <Tiles>
        <Tile label={<>Comprometido em {MONTHS} meses</>} value={money(total)} detail={<>{money(total / MONTHS)} por mês, em média</>} />
        <Tile label="Só em parcelas do cartão" value={money(installments)} detail={rows[0].qtdParcelas ? `${rows[0].qtdParcelas} em ${monthTitle(rows[0].mes).toLowerCase()}` : "nenhuma parcela lançada"} />
      </Tiles>
      <Table className="b-table">
        <thead><tr><th className="b-left">Mês</th><th>Parcelas</th><th>Recorrentes</th><th>Outros</th><th>Comprometido</th><th>Entradas previstas</th><th>Sobra prevista</th></tr></thead>
        <tbody>{rows.map(l => {
          const surplus = l.entradas - l.total;
          return (
            <tr key={l.mes}>
              <td className="b-left">{monthTitle(l.mes)}</td>
              <td>{money(l.parcelas)}{l.qtdParcelas > 0 && <> <span className="muted">({l.qtdParcelas})</span></>}</td>
              <td>{money(l.recorrentes)}</td><td>{money(l.outros)}</td>
              <td><strong>{money(l.total)}</strong></td>
              <td>{l.entradas ? money(l.entradas) : <span className="muted">—</span>}</td>
              <td>{l.entradas ? <SignedMoney value={surplus} /> : <span className="muted">—</span>}</td>
            </tr>
          );
        })}</tbody>
      </Table>
      <div className="status">{error ? "Não consegui ler algum dos meses; o total pode estar menor. " : ""}
        Entradas previstas são só as que você já lançou ou configurou como recorrentes (salário, por exemplo).</div>
    </div>
  );
}
