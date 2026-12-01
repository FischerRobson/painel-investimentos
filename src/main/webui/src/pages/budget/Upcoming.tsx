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
    queries: months.map(m => ({ queryKey: ["orcamento-futuro", m], queryFn: () => api.readMonth(m), staleTime: 60_000, retry: false })),
  });
  if (lookups.some(c => c.isPending)) return <PanelSkeleton tiles={0} rows={6} columns={4} text="Calculando os próximos meses…" />;
  const rows = months.map((m, i) => committedThisMonth(m, lookups[i].data ?? { incomes: [], expenses: [] }, doc));
  if (!rows.some(l => l.total > 0 || l.inflows > 0)) return null;
  const installments = rows.reduce((s, l) => s + l.installments, 0), total = rows.reduce((s, l) => s + l.total, 0);
  const error = lookups.some(c => c.isError);

  return (
    <div className="panel">
      <h2>Próximos meses</h2>
      <div className="hint">O que já está comprometido: parcelas do cartão lançadas nas importações, lançamentos recorrentes (previstos pelas regras até serem criados) e outros lançamentos já feitos nesses meses.</div>
      <Tiles>
        <Tile label={<>Comprometido em {MONTHS} meses</>} value={money(total)} detail={<>{money(total / MONTHS)} por mês, em média</>} />
        <Tile label="Só em parcelas do cartão" value={money(installments)} detail={rows[0].installmentCount ? `${rows[0].installmentCount} em ${monthTitle(rows[0].month).toLowerCase()}` : "nenhuma parcela lançada"} />
      </Tiles>
      <Table className="b-table">
        <thead><tr><th className="b-left">Mês</th><th>Parcelas</th><th>Recorrentes</th><th>Outros</th><th>Comprometido</th><th>Entradas previstas</th><th>Sobra prevista</th></tr></thead>
        <tbody>{rows.map(l => {
          const surplus = l.inflows - l.total;
          return (
            <tr key={l.month}>
              <td className="b-left">{monthTitle(l.month)}</td>
              <td>{money(l.installments)}{l.installmentCount > 0 && <> <span className="muted">({l.installmentCount})</span></>}</td>
              <td>{money(l.recurring)}</td><td>{money(l.others)}</td>
              <td><strong>{money(l.total)}</strong></td>
              <td>{l.inflows ? money(l.inflows) : <span className="muted">—</span>}</td>
              <td>{l.inflows ? <SignedMoney value={surplus} /> : <span className="muted">—</span>}</td>
            </tr>
          );
        })}</tbody>
      </Table>
      <div className="status">{error ? "Não consegui ler algum dos meses; o total pode estar menor. " : ""}
        Entradas previstas são só as que você já lançou ou configurou como recorrentes (salário, por exemplo).</div>
    </div>
  );
}
