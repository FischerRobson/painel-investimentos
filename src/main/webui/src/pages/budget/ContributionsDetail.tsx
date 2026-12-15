import { money } from "../../lib/format";
import { isoBR } from "../../lib/marketData";
import { TYPE_NAME, tradeAmount, type Trade } from "../../engine";
import type { InvestmentList } from "../../lib/budget";
import { assetNamer } from "../../lib/trades";
import { Table } from "../../components/ui/Table";

// What makes up "Liberdade financeira": every buy and investment of the month. Sales and redemptions are not subtracted.
export function ContributionsDetail({ investments, trades }: { investments: InvestmentList; trades: Trade[] }) {
  const items = investments.items.filter(o => o.tipo === "compra" || o.tipo === "aplicacao");
  if (!items.length) return null;
  const assetName = assetNamer(trades);
  return (
    <details className="b-leftover">
      <summary>Ver o que entra neste valor</summary>
      <Table className="b-table">
        <thead><tr><th>Aporte</th><th>Valor</th></tr></thead>
        <tbody>{items.map(o => <tr key={o.id}><td className="b-desc">{isoBR(o.data)} · {TYPE_NAME[o.tipo]} <span className="tk">{assetName(o)}</span></td><td>{money(tradeAmount(o))}</td></tr>)}</tbody>
      </Table>
    </details>
  );
}
