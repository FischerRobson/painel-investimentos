import { money } from "../../lib/format";
import type { Swap } from "../../engine";
import type { HealthPrefs, Health } from "../../lib/health";
import { Input, Field } from "../../components/Fields";
import { Table } from "../../components/ui/Table";

const COLOR = { high: "down", medium: "", info: "muted" } as const;
const NAME = { high: "Atenção", medium: "Revisar", info: "Informação" } as const;
const VERDICT: Record<Swap["verdict"], [string, string]> = { vale: ["Vale trocar", "up"], avaliar: ["Avaliar", ""], "nao-vale": ["Não vale agora", "down"] };

export function Signals({ health: s, prefs, setPrefs }: { health: Health; prefs: HealthPrefs; setPrefs: (m: Partial<HealthPrefs>) => void }) {
  const por = new Map(s.assets.map(a => [a.ticker, a]));
  return <>
    <div className="panel">
      <h2>Quando reduzir ou sair</h2>
      <div className="hint">Só aparece com motivo objetivo: nota baixa que persiste, armadilha de FII, concentração, rendimento abaixo do CDI, título que já entregou o ganho ou vence logo. Queda de preço não entra. Vender é decisão sua: confira a tese de compra antes.</div>
      {s.signals.length === 0 ? <div className="hint" style={{ margin: 0 }}>Nenhum sinal agora.</div> : (
        <Table>
          <thead><tr><th className="txt-sm">Ativo</th><th className="txt">Sinal</th><th className="txt">Detalhe</th><th>IR de vender tudo</th></tr></thead>
          <tbody>{s.signals.map(x => {
            const a = x.asset ? por.get(x.asset) : undefined;
            return <tr key={x.id}>
              <td className="txt-sm"><span className="tk">{x.asset ?? "—"}</span></td>
              <td className={"txt " + COLOR[x.severity]}><b>{NAME[x.severity]}:</b> {x.title}</td>
              <td className="txt muted">{x.detail}</td>
              <td>{a && a.netSaleValue != null && a.kind !== "rf" ? money(a.value - a.netSaleValue) : a?.withoutTrades ? <span className="muted">sem operações</span> : "—"}</td>
            </tr>;
          })}</tbody>
        </Table>
      )}
    </div>
    <div className="panel">
      <h2>Trocas</h2>
      <div className="hint">Para cada ação ou FII fraco (nota abaixo de 50, ou abaixo do CDI com nota abaixo de 60), procura um substituto do mesmo setor (ações) ou tipo (FIIs) com nota pelo menos 15 pontos maior. O veredicto compara o IR da venda com a renda extra em proventos do substituto.</div>
      <Field inline label="Outros ativos para considerar (separe por vírgula)"><Input value={prefs.candidatos} onChange={e => setPrefs({ candidatos: e.target.value })} style={{ width: 260 }} placeholder="Ex.: BBAS3, KNCR11, HGLG11" /></Field>
      {s.swaps.length === 0 ? <div className="hint" style={{ marginTop: 8 }}>Nenhuma troca a sugerir: nenhum ativo fraco tem um substituto claramente melhor.</div> : (
        <div className="table-wrap" style={{ marginTop: 10 }}><table className="w-table">
          <thead><tr><th className="txt-sm">Sair de</th><th className="txt-sm">Entrar em</th><th>Notas</th><th>IR da troca</th><th className="txt-sm">Veredicto</th><th className="txt">Por quê</th></tr></thead>
          <tbody>{s.swaps.map(t => {
            const [txt, color] = VERDICT[t.verdict];
            return <tr key={t.from}>
              <td className="txt-sm"><span className="tk">{t.from}</span></td><td className="txt-sm"><span className="tk">{t.to}</span></td><td>{t.fromScore} → {t.toScore}</td>
              <td>{t.cost.exempt ? "isento" : t.cost.loss ? "prejuízo (sem IR)" : money(t.cost.tax)}</td>
              <td className={"txt-sm " + color}><b>{txt}</b></td><td className="txt muted">{t.reasons.join("; ")}.</td>
            </tr>;
          })}</tbody>
        </table></div>
      )}
      <div className="status" style={{ marginTop: 6 }}>Cálculo sem taxas de corretagem e com a isenção de R$ 20 mil/mês em ações só se as vendas do mês permitirem. Mudar de ativo também troca o risco: confira o substituto no Analisador antes.</div>
    </div>
  </>;
}
