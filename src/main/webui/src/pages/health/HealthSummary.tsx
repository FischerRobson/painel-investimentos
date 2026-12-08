import { money } from "../../lib/format";
import type { Health } from "../../lib/health";
import { Table } from "../../components/ui/Table";
import { Tile, Tiles } from "../../components/ui/Tiles";

const color = (n: number | null) => n == null ? "" : n >= 70 ? "up" : n >= 50 ? "" : "down";
const band = (n: number | null) => n == null ? "sem dados" : n >= 70 ? "boa" : n >= 50 ? "regular" : "pede atenção";

export function HealthSummary({ health: s, warnings }: { health: Health; warnings: string[] }) {
  const priorities = [
    ...s.signals.filter(x => x.severity === "high"),
    ...s.subs.filter(x => x.score != null && x.score < 50 && x.action).map(x => ({ id: x.id, asset: undefined, title: x.name, detail: x.action! })),
    ...s.signals.filter(x => x.severity === "medium"),
  ].slice(0, 5);
  return (
    <div className="panel">
      <div className="w-head">
        <div><h2>Saúde da carteira</h2><div className="hint" style={{ margin: 0 }}>Sinais com o número e a regra de cada um, não ordens de compra ou venda. Queda de preço, sozinha, nunca vira alerta.</div></div>
      </div>
      {warnings.map(a => <div key={a} className="status" role="status">{a}</div>)}
      <Tiles>
        <Tile label="Nota geral" value={<>{s.overall ?? "—"}<span className="muted" style={{ fontSize: 13 }}> / 100</span></>} tone={color(s.overall)} detail={band(s.overall)} />
        <Tile label="Investido" value={money(s.total)} detail="renda fixa, variável e cripto" />
        <Tile label="Proventos (12 meses)" value={money(s.income.dividends12m)} detail={s.income.portfolioDy != null ? `${s.income.portfolioDy.toFixed(1).replace(".", ",")}% da renda variável` : "—"} />
        <Tile label="Reserva" value={s.reserve.current != null ? s.reserve.current.toFixed(1).replace(".", ",") + " meses" : "—"} detail={<>meta: {s.reserve.months} meses · {money(s.reserve.liquid)} em liquidez diária</>} />
      </Tiles>
      <Table>
        <thead><tr><th className="txt-sm">Critério</th><th>Nota</th><th className="txt">Situação</th><th className="txt">O que fazer</th></tr></thead>
        <tbody>{s.subs.map(x => (
          <tr key={x.id}><td className="txt-sm">{x.name}</td><td className={color(x.score)}><b>{x.score ?? "—"}</b></td><td className="txt">{x.summary}</td><td className="txt muted">{x.action ?? "—"}</td></tr>
        ))}</tbody>
      </Table>
      <div className="status" style={{ marginTop: 6 }}>Pesos da nota geral: reserva 20, concentração 20, qualidade 20, metas 15, FGC 15, vencimentos 10. O que não tem dado sai da média.</div>
      {priorities.length > 0 && <>
        <h3>Para olhar primeiro</h3>
        <ul className="saude-lista">{priorities.map(p => (
          <li key={p.id}><b>{p.asset ? `${p.asset}: ` : ""}{p.title}.</b> <span className="muted">{p.detail}</span></li>
        ))}</ul>
      </>}
    </div>
  );
}
