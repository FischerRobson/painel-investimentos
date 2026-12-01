import { useState } from "react";
import { money, signCls } from "../../lib/formato";
import { isoBR } from "../../lib/dados";
import { STOCKS_LIMIT, CRYPTO_LIMIT, computeForeignTax, computeIncomeTax, type Realized } from "../../motor";
import { Table } from "../../components/ui/Table";
import { Tile, Tiles } from "../../components/ui/Tiles";
import { YearSelect } from "../../components/ui/YearSelect";
import { todayIso } from "../../lib/todayIso";

const monthName = (month: string) => { const s = new Date(month + "-15T12:00:00").toLocaleDateString("pt-BR", { month: "long" }); return s[0].toUpperCase() + s.slice(1); };
const SignedValue = ({ v }: { v: number }) => <span className={signCls(v)}>{v < 0 ? "−" : ""}{money(Math.abs(v))}</span>;

export function Taxes({ realizados: realizedItems }: { realizados: Realized[] }) {
  const allItems = computeIncomeTax(realizedItems);
  const years = [...new Set([...allItems.map(m => +m.mes.slice(0, 4)), new Date().getFullYear()])].sort((a, b) => b - a);
  const [year, setYear] = useState(years[0]);
  const months = allItems.filter(m => m.mes.startsWith(String(year)));
  const foreign = computeForeignTax(realizedItems).find(a => a.ano === year);
  const today = todayIso();
  const darfs = months.flatMap(m => [
    ...(m.darfRV ? [{ mes: m.mes, codigo: "6015", valor: m.darfRV, vencimento: m.vencimento }] : []),
    ...(m.darfCripto ? [{ mes: m.mes, codigo: "4600", valor: m.darfCripto, vencimento: m.vencimento }] : []),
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
        <Tile label="Prejuízo a compensar" value={money(last ? last.prejuizoComum + last.prejuizoDayTrade + last.prejuizoFii : 0)} detail={last ? `comum ${money(last.prejuizoComum)} · day trade ${money(last.prejuizoDayTrade)} · FII ${money(last.prejuizoFii)}` : "nenhuma venda ainda"} />
      </Tiles>
      {months.length ? <Table>
        <thead><tr><th>Mês</th><th>Vendas de ações</th><th>Ações</th><th>ETF/BDR</th><th>Day trade</th><th>FII</th><th>Cripto</th><th>IRRF</th><th>DARF 6015</th><th>DARF 4600</th><th>Vencimento</th></tr></thead>
        <tbody>{months.map(m => (
          <tr key={m.mes}>
            <td>{monthName(m.mes)}</td>
            <td>{money(m.vendasAcoes)}{m.vendasAcoes > 0 && <> <span className="muted">{m.acoesIsentas ? "isento" : "tributável"}</span></>}</td>
            <td><SignedValue v={m.lucroAcoes} /></td>
            <td><SignedValue v={m.lucroEtfBdr} /></td>
            <td><SignedValue v={m.lucroDayTrade} /></td>
            <td><SignedValue v={m.lucroFii} /></td>
            <td>{m.vendasCripto ? <><SignedValue v={m.lucroCripto} /> <span className="muted">{m.criptoIsenta ? "isento" : "tributável"}</span></> : "—"}</td>
            <td>{money(m.irrf)}</td>
            <td>{m.darfRV ? <b>{money(m.darfRV)}</b> : m.acumuladoRV ? <span className="muted" title="Abaixo de R$ 10: soma no próximo DARF">acumula {money(m.acumuladoRV)}</span> : "—"}</td>
            <td>{m.darfCripto ? <b>{money(m.darfCripto)}</b> : m.acumuladoCripto ? <span className="muted">acumula {money(m.acumuladoCripto)}</span> : "—"}</td>
            <td>{m.darfRV || m.darfCripto ? isoBR(m.vencimento) : "—"}</td>
          </tr>
        ))}</tbody>
      </Table> : <div className="hint" style={{ marginTop: 8 }}>Nenhuma venda em {year}.</div>}
      {foreign && <div className="hint" style={{ marginTop: 10 }}>
        <b>Exterior em {year}:</b> resultado de <SignedValue v={foreign.lucro} />{foreign.base > 0 ? <>; imposto de {money(foreign.imposto)} (15% sobre {money(foreign.base)}), pago na declaração de ajuste.</> : "; nada a pagar."}
        {foreign.prejuizo > 0 && ` Prejuízo de ${money(foreign.prejuizo)} para compensar nos próximos anos.`}
      </div>}
      <div className="status" style={{ marginTop: 8 }}>
        Ações: isenção quando as vendas do mês (sem day trade) somam até {money(STOCKS_LIMIT)}; acima, 15%. ETF e BDR: 15%, sem isenção, compensando prejuízo com ações.
        Day trade: 20%. FII: 20%, prejuízo só com FII. Cripto: isenção até {money(CRYPTO_LIMIT)} de vendas no mês; acima, 15% do ganho.
        O IRRF (0,005% das vendas e 1% do lucro de day trade) abate o imposto. DARF abaixo de R$ 10 soma no mês seguinte.
      </div>
    </div>
  );
}
