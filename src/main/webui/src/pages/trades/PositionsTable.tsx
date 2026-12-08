import { money, pct, quantity, signCls } from "../../lib/format";
import { CLASS_NAME, type AssetClass, type Position } from "../../engine";
import { Table } from "../../components/ui/Table";

type PositionsTableProps = {
  rows: Position[];
  currentPrice: (assetClass: AssetClass, asset: string) => number | null;
  received: (asset: string) => number;
};

export function PositionsTable({ rows, currentPrice, received }: PositionsTableProps) {
  if (!rows.length) return null;
  return (
    <div className="panel">
      <h2>Posições e preço médio</h2>
      <Table>
        <thead><tr><th>Ativo</th><th>Quantidade</th><th>Preço médio</th><th>Custo</th><th>Preço atual</th><th>Valor</th><th>Resultado</th><th>Lucro realizado</th><th>Proventos</th></tr></thead>
        <tbody>{[...rows].sort((a, b) => b.cost - a.cost).map(p => {
          const current = currentPrice(p.assetClass, p.asset), amount = current != null ? current * p.qty : null, res = amount != null ? amount - p.cost : null;
          return (
            <tr key={p.asset}>
              <td><span className="tk">{p.asset}</span> <span className="muted">{CLASS_NAME[p.assetClass]}</span></td>
              <td>{quantity(p.qty)}</td><td>{p.qty ? money(p.averagePrice) : "—"}</td><td>{money(p.cost)}</td>
              <td>{current != null && p.qty ? money(current) : <span className="muted">—</span>}</td><td>{p.qty ? money(amount) : "—"}</td>
              <td className={signCls(res ?? 0)}>{res != null && p.qty ? <>{money(res)} <span className="muted">{pct(res / p.cost * 100)}</span></> : "—"}</td>
              <td className={signCls(p.realized)}>{p.realized ? money(p.realized) : "—"}</td>
              <td>{received(p.asset) ? money(received(p.asset)) : "—"}</td>
            </tr>
          );
        })}</tbody>
      </Table>
      <div className="status">Preço atual e valor em reais (exterior convertido pelo câmbio de hoje). Resultado = valor − custo, sem os proventos.</div>
    </div>
  );
}
