// Overall score month by month (saved when you open the page).
import type { MonthRecord } from "../../lib/health";
import { monthTitle } from "../../lib/budget";
import { Table } from "../../components/ui/Table";

export function HealthHistory({ history: hist }: { history: Record<string, MonthRecord> }) {
  const months = Object.keys(hist).sort().slice(-12);
  if (months.length < 1) return null;
  return (
    <div className="panel">
      <h2>Histórico da saúde</h2>
      <div className="hint">A nota do mês é gravada quando você abre esta página (uma por mês, atualizada se mudar). Serve para ver se a carteira melhora e há quantos meses um ativo está fraco.</div>
      <Table>
        <thead><tr><th>Mês</th><th>Nota geral</th><th>Variação</th><th>Ativos com nota</th></tr></thead>
        <tbody>{[...months].reverse().map((m, i, arr) => {
          const prev = arr[i + 1] ? hist[arr[i + 1]].geral : null, g = hist[m].geral;
          const d = g != null && prev != null ? g - prev : null;
          return <tr key={m}><td>{monthTitle(m)}</td><td><b>{g ?? "—"}</b></td><td className={d == null ? "muted" : d > 0 ? "up" : d < 0 ? "down" : "muted"}>{d == null ? "—" : (d > 0 ? "+" : "") + d}</td><td className="muted">{Object.keys(hist[m].ativos).length}</td></tr>;
        })}</tbody>
      </Table>
    </div>
  );
}
