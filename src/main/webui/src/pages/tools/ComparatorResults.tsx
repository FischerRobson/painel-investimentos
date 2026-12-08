import { brl, money } from "../../lib/format";
import { LIQUIDITY_TEXT, RISK_TEXT, fixedIncomeLiquidity, fixedIncomeRisk, type FixedIncomeResult, type IndexType } from "../../engine";
import { Table } from "../../components/ui/Table";
import { RATE_TEXT } from "./FixedIncomeComparator";

export type ComparedProduct = FixedIncomeResult<{
  id: number; nome: string; tipo: string; idx: IndexType; taxa: number; isento: boolean; anosVenc: number; minha: boolean;
  irBase?: number; irDias?: number; carteiraId?: string; selic: boolean; liquidezDiaria: boolean;
}>;

const yearsText = (a: number) => brl(a, Number.isInteger(a) ? 0 : 2);

type ComparisonResultsProps = { sorted: ComparedProduct[]; after: ComparedProduct[]; amount: number; years: number };

export function ComparisonResults({ sorted, after, amount, years }: ComparisonResultsProps) {
  return <>
    <h3>Resultado no vencimento</h3>
    <Table className="cards-m">
      <thead><tr><th>Produto</th><th>Taxa</th><th>Vencimento</th><th>Bruto</th><th>IR</th><th>Líquido</th><th>Real</th><th>Liquidez</th><th>Risco</th><th>Observação</th></tr></thead>
      <tbody>
        {sorted.map(r => (
          <tr key={r.id}>
            <td className="titulo"><b>{r.nome}</b>{r.nome !== r.tipo && <> <span className="muted">{r.tipo}</span></>}{r.minha && <> <span className="tool-tag">da carteira</span></>}</td>
            <td data-label="Taxa">{RATE_TEXT(r)}</td><td data-label="Vencimento">{yearsText(r.anosVenc)} ano{r.anosVenc > 1 ? "s" : ""}</td>
            <td data-label="Bruto">{money(r.gross)}</td><td data-label="IR">{r.isento ? <span className="muted">isento</span> : money(r.tax)}</td>
            <td data-label="Líquido"><b>{money(r.net)}</b></td><td data-label="Real">{money(r.real)}</td>
            <td data-label="Liquidez">{LIQUIDITY_TEXT[fixedIncomeLiquidity(r)]}</td><td data-label="Risco">{RISK_TEXT[fixedIncomeRisk(r, amount)]}</td>
            <td data-label="Observação" className="muted">{[r.status === "antes" ? `vence antes: reaplicado a 100% do CDI até ${yearsText(years)} anos` : "",
              /^LC[IA]$/.test(r.tipo) && r.anosVenc < 0.5 ? "LCI e LCA têm carência mínima de 6 meses" : ""].filter(Boolean).join(" · ")}</td>
          </tr>
        ))}
        {after.map(r => (
          <tr key={r.id}><td className="titulo"><b>{r.nome}</b> <span className="muted">{r.tipo}</span></td><td data-label="Taxa">{RATE_TEXT(r)}</td><td data-label="Vencimento">{r.anosVenc} anos</td>
            <td colSpan={7} className="muted">vence depois do prazo: seria preciso vender antes do vencimento (marcação a mercado, ainda não disponível aqui)</td></tr>
        ))}
      </tbody>
    </Table>
  </>;
}
