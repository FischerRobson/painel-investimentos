import { Link } from "react-router";
import { money } from "../../lib/format";
import { isoBR } from "../../lib/marketData";
import { TYPE_NAME, tradeAmount, type Trade } from "../../engine";
import type { InvestmentList } from "../../lib/budget";
import { assetNamer } from "../../lib/trades";
import { PanelHeader } from "../../components/ui/PanelHeader";
import { Table } from "../../components/ui/Table";

export function MonthInvestments({ investments: inv, trades }: { investments: InvestmentList; trades: Trade[] }) {
  if (!inv.items.length) return null;
  const assetName = assetNamer(trades);
  return (
    <div className="panel">
      <PanelHeader title="Investimentos" description="Compras, aplicações, vendas e resgates lançados em Operações. Para corrigir, estorne lá.">
        <Link to="/operacoes">Abrir Operações</Link>
      </PanelHeader>
      <div className="b-list-bar">
        <span>{inv.items.length === 1 ? "1 operação" : `${inv.items.length} operações`}</span>
        <span>Aportes <strong>{money(inv.contributions)}</strong> · Resgates <strong>{money(inv.redemptions)}</strong></span>
      </div>
      <Table className="b-table">
        <thead><tr><th>Data</th><th>Operação</th><th>Valor</th></tr></thead>
        <tbody>{inv.items.map(o => {
          const cameIn = o.tipo === "venda" || o.tipo === "resgate";
          return (
            <tr key={o.id}>
              <td>{isoBR(o.data)}</td>
              <td className="b-desc">{TYPE_NAME[o.tipo]} <span className="tk">{assetName(o)}</span></td>
              <td className={cameIn ? "b-in" : undefined}>{cameIn ? "+ " : "− "}{money(tradeAmount(o))}</td>
            </tr>
          );
        })}</tbody>
      </Table>
    </div>
  );
}
