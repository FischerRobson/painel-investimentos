import { brl, money, pct, signCls, signedMoney } from "../../lib/format";
import type { Verdict } from "../../engine";
import type { AssetRow, Health } from "../../lib/health";
import { Table } from "../../components/ui/Table";

const TEXT: Record<Verdict, string> = { compensando: "Compensando", "no-cdi": "No ritmo do CDI", abaixo: "Abaixo do CDI", cedo: "Pouco tempo (< 6 meses)", "sem-dados": "Sem dados" };
const COLOR: Record<Verdict, string> = { compensando: "up", "no-cdi": "", abaixo: "down", cedo: "muted", "sem-dados": "muted" };
const KIND: Record<AssetRow["kind"], string> = { acao: "Ação", fii: "FII", cripto: "Cripto", exterior: "Exterior", rf: "Renda fixa" };

export function Ranking({ health: s }: { health: Health }) {
  const rows = [...s.assets].sort((a, b) => (b.evaluation?.spread ?? -999) - (a.evaluation?.spread ?? -999));
  return (
    <div className="panel">
      <h2>Quem está compensando</h2>
      <div className="hint">Retorno anual de cada ativo (preço, proventos e taxas) contra o CDI líquido de IR nos mesmos aportes e datas. Renda variável já desconta o IR de vender hoje. É o que aconteceu, não uma previsão: leia junto da nota, que mostra os fundamentos de hoje.</div>
      <Table>
        <thead><tr><th className="txt-sm">Ativo</th><th>Valor</th><th>Peso</th><th>Retorno a.a.</th><th>CDI líq. a.a.</th><th>Diferença</th><th>Ganho vs CDI</th><th>Nota</th><th className="txt-sm">Situação</th></tr></thead>
        <tbody>{rows.map(a => {
          const av = a.evaluation;
          return <tr key={a.ticker + a.kind}>
            <td className="txt-sm"><span className="tk">{a.ticker}</span><div className="muted">{KIND[a.kind]}</div></td>
            <td>{money(a.value)}</td><td>{(a.weight * 100).toFixed(1).replace(".", ",")}%</td>
            <td>{av?.annual != null ? brl(av.annual, 1) + "%" : "—"}</td>
            <td>{av?.annualCdi != null ? brl(av.annualCdi, 1) + "%" : "—"}</td>
            <td className={av?.spread != null ? signCls(av.spread) : ""}>{av?.spread != null ? pct(av.spread, 1).replace("%", " p.p.") : "—"}</td>
            <td className={av?.vsCdi != null ? signCls(av.vsCdi) : ""}>{av?.vsCdi != null ? signedMoney(av.vsCdi) : "—"}</td>
            <td>{a.score ?? "—"}{a.coverage != null && a.coverage < 0.7 && <div className="muted">cobertura {Math.round(a.coverage * 100)}%</div>}</td>
            <td className={"txt-sm " + (av ? COLOR[av.verdict] : "muted")}>{av ? TEXT[av.verdict] : a.withoutTrades ? "Sem operações lançadas" : "—"}
              {a.incomplete && <div className="muted">saldo inicial: data e preço aproximados</div>}</td>
          </tr>;
        })}</tbody>
      </Table>
      <div className="status" style={{ marginTop: 6 }}>Compensando: pelo menos 2 p.p. ao ano acima do CDI líquido. Abaixo: 2 p.p. ou mais abaixo. Lance as compras em Operações para ativos sem histórico. A nota só existe para ações e FIIs com indicadores no Fundamentus.</div>
    </div>
  );
}
