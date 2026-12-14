import { FGC, LIQUIDITY_TEXT, fixedIncomeLiquidity } from "../../engine";
import { Input, NumberInput, Select, TextInput } from "../../components/Fields";
import { Table } from "../../components/ui/Table";
import { FIXED_INCOME_KINDS, type Product } from "./FixedIncomeComparator";

type ProductsTableProps = {
  products: Product[];
  defaultYears: number | null;
  onChange: (id: number, m: Partial<Product>) => void;
  onRemove: (id: number) => void;
};

export function ProductsTable({ products, defaultYears, onChange, onRemove }: ProductsTableProps) {
  return (
    <Table className="cards-m">
      <thead><tr><th>Produto</th><th>Tipo</th><th>Taxa</th><th>Vencimento (anos)</th><th>Liquidez diária</th><th></th></tr></thead>
      <tbody>{products.map(p => {
        const tp = FIXED_INCOME_KINDS[p.tipo] || FIXED_INCOME_KINDS["CDB"];
        return (
          <tr key={p.id}>
            <td data-label="Produto"><TextInput value={p.nome} placeholder={p.tipo} style={{ width: 150 }} aria-label="Nome do produto" onValue={v => onChange(p.id, { nome: v })} /></td>
            <td data-label="Tipo"><Select value={p.tipo} aria-label="Tipo" onChange={e => onChange(p.id, { tipo: e.target.value, taxa: FIXED_INCOME_KINDS[e.target.value].defaultRate })}>
              {Object.keys(FIXED_INCOME_KINDS).map(k => <option key={k}>{k}</option>)}
            </Select></td>
            <td data-label="Taxa"><NumberInput step="0.01" min="0" style={{ width: 90 }} aria-label="Taxa" value={p.taxa ?? tp.defaultRate} onValue={v => onChange(p.id, { taxa: v })} />{" "}
              <span className="muted">{tp.idx === "cdi" ? "% CDI" : tp.idx === "pre" ? "% a.a." : "IPCA +"}</span></td>
            <td data-label="Vencimento (anos)"><NumberInput step="0.5" min="0.5" max="40" style={{ width: 80 }} aria-label="Vencimento (anos)" value={p.anosVenc ?? defaultYears} onValue={v => onChange(p.id, { anosVenc: v })} /></td>
            <td data-label="Liquidez diária">{FGC(p.tipo)
              ? <Input type="checkbox" checked={!!p.liquidezDiaria} aria-label="Liquidez diária" onChange={e => onChange(p.id, { liquidezDiaria: e.target.checked })} />
              : <span className="muted">{LIQUIDITY_TEXT[fixedIncomeLiquidity(p)]}</span>}</td>
            <td className="acao"><button type="button" onClick={() => onRemove(p.id)}>remover</button></td>
          </tr>
        );
      })}</tbody>
    </Table>
  );
}
