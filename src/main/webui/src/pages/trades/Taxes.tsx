import { useState } from "react";
import { money, signCls } from "../../lib/format";
import { isoBR } from "../../lib/marketData";
import { STOCKS_LIMIT, CRYPTO_LIMIT, computeForeignTax, computeIncomeTax, type Realized } from "../../engine";
import { Table } from "../../components/ui/Table";
import { Tile, Tiles } from "../../components/ui/Tiles";
import { YearSelect } from "../../components/ui/YearSelect";
import { todayIso } from "../../lib/todayIso";

const monthName = (month: string) => { const s = new Date(month + "-15T12:00:00").toLocaleDateString("pt-BR", { month: "long" }); return s[0].toUpperCase() + s.slice(1); };
const SignedValue = ({ v }: { v: number }) => <span className={signCls(v)}>{v < 0 ? "−" : ""}{money(Math.abs(v))}</span>;

export function Taxes({ realized: realizedItems }: { realized: Realized[] }) {
  const allItems = computeIncomeTax(realizedItems);
  const years = [...new Set([...allItems.map(m => +m.month.slice(0, 4)), new Date().getFullYear()])].sort((a, b) => b - a);
  const [year, setYear] = useState(years[0]);
  const months = allItems.filter(m => m.month.startsWith(String(year)));
  const foreign = computeForeignTax(realizedItems).find(a => a.year === year);
  const today = todayIso();
  const darfs = months.flatMap(m => [
    ...(m.equityDarf ? [{ mes: m.month, codigo: "6015", valor: m.equityDarf, vencimento: m.dueDate }] : []),
    ...(m.cryptoDarf ? [{ mes: m.month, codigo: "4600", valor: m.cryptoDarf, vencimento: m.dueDate }] : []),
  ]);
  const dueSoon = darfs.filter(d => d.vencimento >= today);
  const last = allItems.at(-1);

  return (
    <div className="panel">
      <div className="w-head">
        <div><h2>Imposto de renda</h2><div className="hint" style={{ margin: 0 }}>Apuração mensal das vendas (renda variável e cripto). Confira com o informe da corretora antes de pagar.</div></div>
        <YearSelect label="Ano do imposto" years={years} value={year} onChange={v => setYear(+v)} />
      </div>
      <Tiles>
        <Tile label={<>DARFs de {year}</>} value={money(darfs.reduce((s, d) => s + d.valor, 0))} detail={<>{darfs.length} {darfs.length === 1 ? "guia" : "guias"}</>} />
        <Tile label="A vencer" value={money(dueSoon.reduce((s, d) => s + d.valor, 0))} tone={dueSoon.length ? "down" : ""} detail={dueSoon.length ? `próximo em ${isoBR(dueSoon[0].vencimento)} (código ${dueSoon[0].codigo})` : "nada a pagar"} />
        <Tile label="Prejuízo a compensar" value={money(last ? last.commonLoss + last.dayTradeLoss + last.fiiLoss : 0)} detail={last ? `comum ${money(last.commonLoss)} · day trade ${money(last.dayTradeLoss)} · FII ${money(last.fiiLoss)}` : "nenhuma venda ainda"} />
      </Tiles>
      {months.length ? <Table>
        <thead><tr><th>Mês</th><th>Vendas de ações</th><th>Ações</th><th>ETF/BDR</th><th>Day trade</th><th>FII</th><th>Cripto</th><th>IRRF</th><th>DARF 6015</th><th>DARF 4600</th><th>Vencimento</th></tr></thead>
        <tbody>{months.map(m => (
          <tr key={m.month}>
            <td>{monthName(m.month)}</td>
            <td>{money(m.stockSales)}{m.stockSales > 0 && <> <span className="muted">{m.exemptStocks ? "isento" : "tributável"}</span></>}</td>
            <td><SignedValue v={m.stockProfit} /></td>
            <td><SignedValue v={m.etfBdrProfit} /></td>
            <td><SignedValue v={m.dayTradeProfit} /></td>
            <td><SignedValue v={m.fiiProfit} /></td>
            <td>{m.cryptoSales ? <><SignedValue v={m.cryptoProfit} /> <span className="muted">{m.exemptCrypto ? "isento" : "tributável"}</span></> : "—"}</td>
            <td>{money(m.withholdingTax)}</td>
            <td>{m.equityDarf ? <b>{money(m.equityDarf)}</b> : m.equityAccum ? <span className="muted" title="Abaixo de R$ 10: soma no próximo DARF">acumula {money(m.equityAccum)}</span> : "—"}</td>
            <td>{m.cryptoDarf ? <b>{money(m.cryptoDarf)}</b> : m.cryptoAccum ? <span className="muted">acumula {money(m.cryptoAccum)}</span> : "—"}</td>
            <td>{m.equityDarf || m.cryptoDarf ? isoBR(m.dueDate) : "—"}</td>
          </tr>
        ))}</tbody>
      </Table> : <div className="hint" style={{ marginTop: 8 }}>Nenhuma venda em {year}.</div>}
      {foreign && <div className="hint" style={{ marginTop: 10 }}>
        <b>Exterior em {year}:</b> resultado de <SignedValue v={foreign.profit} />{foreign.base > 0 ? <>; imposto de {money(foreign.tax)} (15% sobre {money(foreign.base)}), pago na declaração de ajuste.</> : "; nada a pagar."}
        {foreign.loss > 0 && ` Prejuízo de ${money(foreign.loss)} para compensar nos próximos anos.`}
      </div>}
      <div className="status" style={{ marginTop: 8 }}>
        Ações: isenção quando as vendas do mês (sem day trade) somam até {money(STOCKS_LIMIT)}; acima, 15%. ETF e BDR: 15%, sem isenção, compensando prejuízo com ações.
        Day trade: 20%. FII: 20%, prejuízo só com FII. Cripto: isenção até {money(CRYPTO_LIMIT)} de vendas no mês; acima, 15% do ganho.
        O IRRF (0,005% das vendas e 1% do lucro de day trade) abate o imposto. DARF abaixo de R$ 10 soma no mês seguinte.
      </div>
    </div>
  );
}
