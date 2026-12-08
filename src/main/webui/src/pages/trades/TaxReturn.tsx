import { useState } from "react";
import { money } from "../../lib/format";
import { taxAssets, yearIncomeOf, type Trade, type Dividend, type Realized } from "../../engine";
import { Table } from "../../components/ui/Table";
import { Tile, Tiles } from "../../components/ui/Tiles";
import { YearSelect } from "../../components/ui/YearSelect";
import { PanelHeader } from "../../components/ui/PanelHeader";

type IncomeListProps = { title: string; items: { asset: string; amount: number; withheldTax?: number }[]; extra?: string };

function IncomeList({ title, items, extra }: IncomeListProps) {
  if (!items.length) return null;
  return <>
    <h3>{title}</h3>
    <Table><thead><tr><th>Ativo (fonte pagadora)</th><th>Valor</th>{extra && <th>{extra}</th>}</tr></thead>
      <tbody>{items.map(i => <tr key={i.asset}><td><span className="tk">{i.asset}</span> <span className="muted">CNPJ: ____</span></td><td>{money(i.amount)}</td>{extra && <td>{money(i.withheldTax ?? 0)}</td>}</tr>)}</tbody>
    </Table>
  </>;
}

export function TaxReturn({ trades, dividends, realized: realizedItems }: { trades: Trade[]; dividends: Dividend[]; realized: Realized[] }) {
  const current = new Date().getFullYear();
  const years = [...new Set([...trades.map(o => +o.data.slice(0, 4)), current - 1, current])].sort((a, b) => b - a);
  // until April, the previous year's return applies
  const [year, setYear] = useState(new Date().getMonth() < 5 ? current - 1 : current);
  const belongings = taxAssets(trades, year);
  const r = yearIncomeOf(dividends, realizedItems, year);
  const copy = (t: string) => { void navigator.clipboard?.writeText(t); };

  return (
    <div className="panel">
      <PanelHeader title="Declaração do imposto de renda" description="Para preencher o IRPF. Os CNPJs e a corretora vêm do informe de rendimentos; confira os códigos no programa da Receita.">
        <YearSelect caption="Ano-calendário" label="Ano-calendário" years={years} value={year} onChange={v => setYear(+v)} />
      </PanelHeader>

      <h3>Bens e direitos</h3>
      {belongings.length ? <Table>
        <thead><tr><th>Ativo</th><th>Grupo</th><th>Código</th><th>Situação em 31/12/{year - 1}</th><th>Situação em 31/12/{year}</th><th>Discriminação</th></tr></thead>
        <tbody>{belongings.map(b => (
          <tr key={b.asset}>
            <td><span className="tk">{b.asset}</span></td><td>{b.group}</td><td>{b.code}</td>
            <td>{money(b.costBefore)}</td><td>{money(b.cost)}</td>
            <td style={{ whiteSpace: "normal", minWidth: 220 }}>{b.description} <button type="button" className="link" onClick={() => copy(b.description)}>copiar</button></td>
          </tr>
        ))}</tbody>
      </Table> : <div className="hint">Nenhum ativo com operações em 31/12/{year - 1} ou 31/12/{year}.</div>}

      <h3>Rendimentos isentos e não tributáveis</h3>
      <Tiles>
        <Tile label="Lucros e dividendos" value={money(r.dividends.reduce((s, i) => s + i.amount, 0))} detail={<>{r.dividends.length} fontes</>} />
        <Tile label="Rendimentos de FII" value={money(r.fiiIncome.reduce((s, i) => s + i.amount, 0))} detail={<>{r.fiiIncome.length} fundos</>} />
        <Tile label="Lucro em ações (vendas até R$ 20 mil/mês)" value={money(r.exemptStockProfit)} detail="ganhos líquidos isentos" />
        {r.exemptCryptoProfit > 0 && <Tile label="Lucro em cripto (vendas até R$ 35 mil/mês)" value={money(r.exemptCryptoProfit)} detail="ganho de capital isento" />}
      </Tiles>
      <IncomeList title="Lucros e dividendos recebidos" items={r.dividends} />
      <IncomeList title="Rendimentos de FII" items={r.fiiIncome} />
      <IncomeList title="Tributação exclusiva: juros sobre capital próprio (JCP)" items={r.jcp} extra="IR retido" />
      <IncomeList title="Outros proventos" items={r.others} />
      <div className="status" style={{ marginTop: 8 }}>Ganhos tributáveis de renda variável vão mês a mês na ficha "Renda variável" (veja a apuração acima); o ganho do exterior, na ficha de aplicações no exterior.</div>
    </div>
  );
}
