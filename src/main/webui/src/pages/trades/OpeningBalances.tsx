import { useState } from "react";
import { quantity } from "../../lib/format";
import { tradesStore } from "../../lib/trades";
import { CLASS_NAME, type AssetClass } from "../../engine";
import { Input, Select } from "../../components/Fields";
import { Table } from "../../components/ui/Table";
import { todayIso } from "../../lib/todayIso";

export type Pending = { t: string; q: number; crypto: boolean };
type OpeningFields = { date: string; averagePrice: string; assetClass: AssetClass };

// Assets already in the portfolio: an opening balance with the date and the average price from then on
export function OpeningBalances({ pending: pendingItems, classOf }: { pending: Pending[]; classOf: (a: string) => AssetClass | undefined }) {
  const [fields, setFields] = useState<Record<string, OpeningFields>>({});
  const fieldsOf = (p: Pending) => fields[p.t] ?? { date: todayIso(), averagePrice: "", assetClass: p.crypto ? "cripto" : classOf(p.t) ?? "acao" };
  const change = (t: string, v: Partial<OpeningFields>, p: Pending) => setFields(c => ({ ...c, [t]: { ...fieldsOf(p), ...v } }));
  const save = (p: Pending) => {
    const c = fieldsOf(p), pm = Number(c.averagePrice);
    if (!(pm > 0)) return;
    tradesStore.post({ id: Date.now().toString(36) + p.t, data: c.date, tipo: "compra", classe: c.assetClass, ativo: p.t, qtd: p.q, preco: pm, inicial: true });
  };
  return <>
    <h3>Saldo inicial</h3>
    <div className="hint">Estes ativos estão na carteira sem histórico. Informe a data e o preço médio (o da nota de corretagem ou do informe da corretora) para o painel calcular o lucro e o imposto.</div>
    <Table>
      <thead><tr><th>Ativo</th><th>Quantidade</th><th>Classe</th><th>Data</th><th>Preço médio (R$)</th><th></th></tr></thead>
      <tbody>{pendingItems.map(p => {
        const c = fieldsOf(p);
        return (
          <tr key={p.t}>
            <td><span className="tk">{p.t}</span></td><td>{quantity(p.q)}</td>
            <td>{p.crypto ? "Cripto" : <Select aria-label={`Classe de ${p.t}`} value={c.assetClass} onChange={e => change(p.t, { assetClass: e.target.value as AssetClass }, p)}>
              {(["acao", "fii", "etf", "bdr", "exterior"] as AssetClass[]).map(k => <option key={k} value={k}>{CLASS_NAME[k]}</option>)}</Select>}</td>
            <td><Input type="date" aria-label={`Data do saldo inicial de ${p.t}`} max={todayIso()} value={c.date} onChange={e => change(p.t, { date: e.target.value }, p)} /></td>
            <td><Input type="number" step="any" min="0" aria-label={`Preço médio de ${p.t}`} value={c.averagePrice} onChange={e => change(p.t, { averagePrice: e.target.value }, p)} /></td>
            <td><button type="button" className="primary" disabled={!(Number(c.averagePrice) > 0)} onClick={() => save(p)}>Salvar</button></td>
          </tr>
        );
      })}</tbody>
    </Table>
  </>;
}
