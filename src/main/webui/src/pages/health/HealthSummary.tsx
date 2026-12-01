import { money } from "../../lib/formato";
import type { Health } from "../../lib/saude";
import { Table } from "../../components/ui/Table";
import { Tile, Tiles } from "../../components/ui/Tiles";

const color = (n: number | null) => n == null ? "" : n >= 70 ? "up" : n >= 50 ? "" : "down";
const band = (n: number | null) => n == null ? "sem dados" : n >= 70 ? "boa" : n >= 50 ? "regular" : "pede atenção";

export function HealthSummary({ saude: s, avisos: warnings }: { saude: Health; avisos: string[] }) {
  const priorities = [
    ...s.sinais.filter(x => x.severidade === "alta"),
    ...s.subs.filter(x => x.nota != null && x.nota < 50 && x.acao).map(x => ({ id: x.id, ativo: undefined, titulo: x.nome, detalhe: x.acao! })),
    ...s.sinais.filter(x => x.severidade === "media"),
  ].slice(0, 5);
  return (
    <div className="panel">
      <div className="w-head">
        <div><h2>Saúde da carteira</h2><div className="hint" style={{ margin: 0 }}>Sinais com o número e a regra de cada um, não ordens de compra ou venda. Queda de preço, sozinha, nunca vira alerta.</div></div>
      </div>
      {warnings.map(a => <div key={a} className="status" role="status">{a}</div>)}
      <Tiles>
        <Tile label="Nota geral" value={<>{s.geral ?? "—"}<span className="muted" style={{ fontSize: 13 }}> / 100</span></>} tone={color(s.geral)} detail={band(s.geral)} />
        <Tile label="Investido" value={money(s.total)} detail="renda fixa, variável e cripto" />
        <Tile label="Proventos (12 meses)" value={money(s.renda.proventos12m)} detail={s.renda.dyCarteira != null ? `${s.renda.dyCarteira.toFixed(1).replace(".", ",")}% da renda variável` : "—"} />
        <Tile label="Reserva" value={s.reserva.atual != null ? s.reserva.atual.toFixed(1).replace(".", ",") + " meses" : "—"} detail={<>meta: {s.reserva.meses} meses · {money(s.reserva.liquidez)} em liquidez diária</>} />
      </Tiles>
      <Table>
        <thead><tr><th className="txt-sm">Critério</th><th>Nota</th><th className="txt">Situação</th><th className="txt">O que fazer</th></tr></thead>
        <tbody>{s.subs.map(x => (
          <tr key={x.id}><td className="txt-sm">{x.nome}</td><td className={color(x.nota)}><b>{x.nota ?? "—"}</b></td><td className="txt">{x.resumo}</td><td className="txt muted">{x.acao ?? "—"}</td></tr>
        ))}</tbody>
      </Table>
      <div className="status" style={{ marginTop: 6 }}>Pesos da nota geral: reserva 20, concentração 20, qualidade 20, metas 15, FGC 15, vencimentos 10. O que não tem dado sai da média.</div>
      {priorities.length > 0 && <>
        <h3>Para olhar primeiro</h3>
        <ul className="saude-lista">{priorities.map(p => (
          <li key={p.id}><b>{p.ativo ? `${p.ativo}: ` : ""}{p.titulo}.</b> <span className="muted">{p.detalhe}</span></li>
        ))}</ul>
      </>}
    </div>
  );
}
