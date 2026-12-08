import { money } from "../../lib/format";
import { TARGET_NAME, planRebalance, type Trade } from "../../engine";
import type { HealthPrefs, Health } from "../../lib/health";
import { Input, Field } from "../../components/Fields";
import { Table } from "../../components/ui/Table";
import { Tile, Tiles } from "../../components/ui/Tiles";

const p1 = (v: number) => v.toFixed(1).replace(".", ",") + "%";
const quantity = (q: number) => q.toLocaleString("pt-BR", { maximumFractionDigits: 8 });

export function Rebalance({ health: s, prefs, setPrefs, trades, today }: {
  health: Health; prefs: HealthPrefs; setPrefs: (m: Partial<HealthPrefs>) => void; trades: Trade[]; today: string;
}) {
  const contribution = Math.max(0, Number(prefs.aporte.replace(",", ".")) || 0);
  const plan = s.unquoted.length || !s.total ? null : planRebalance({
    assets: s.sellables, values: s.values, targets: prefs.metas, contribution, band: prefs.banda, reserveTarget: s.reserve.target, trades, today,
  });
  return (
    <div className="panel">
      <h2>Rebalancear vendendo</h2>
      <div className="hint">Aportar na classe atrasada é o jeito mais barato de voltar à meta, porque não paga IR. Vender vale quando o desvio é grande e o aporte demora demais para corrigir.
        {" "}Aqui só são vendidas as classes que passam da meta além da tolerância, e a reserva de emergência fica de fora.</div>
      <Field inline label="Tolerância (pontos percentuais acima da meta)"><Input type="number" min="0" max="50" step="1" value={prefs.banda} onChange={e => setPrefs({ banda: Math.min(50, Math.max(0, Number(e.target.value) || 0)) })} style={{ width: 70 }} /></Field>
      {s.unquoted.length > 0 && <div className="status down" role="status">Sem o valor de {s.unquoted.join(", ")} agora. O plano fica suspenso, porque sem esses ativos as classes sairiam erradas.</div>}
      {plan && !plan.sales.length && <>
        <div className="status" style={{ marginTop: 8 }}>{plan.unsold.length ? "Há classe acima da tolerância, mas nada pode ser vendido agora." : "Nada a vender: nenhuma classe passa da meta além da tolerância."}
          {contribution > 0 && " O aporte informado em “Onde aportar” já entra nessa conta."}
          {plan.contributionWithoutSelling > 0.5 && ` Para chegar exatamente nas metas só aportando, seriam ${money(plan.contributionWithoutSelling)}.`}</div>
      </>}
      {plan && plan.sales.length > 0 && <>
        <Tiles>
          <Tile label="Vender" value={money(plan.sold)} detail={<>{plan.sales.length} ativo{plan.sales.length > 1 ? "s" : ""}</>} />
          <Tile label="IR a pagar (DARF ou declaração)" value={money(plan.taxToPay)} detail={<>{plan.taxFree.length ? "sem contar " + plan.taxFree.join(", ") : "ações, FIIs, cripto e exterior"}{plan.withheldTax > 0.5 && ` · na renda fixa, ${money(plan.withheldTax)} já retidos`}</>} />
          <Tile label="Para reinvestir" value={money(plan.cash)} detail={contribution > 0 ? `com o aporte de ${money(contribution)}` : "vendas menos o IR"} />
          <Tile label="Sem vender" value={money(plan.contributionWithoutSelling)} detail="de aporte para chegar nas metas" />
        </Tiles>
        <h3>1. Vender</h3>
        <Table>
          <thead><tr><th className="txt-sm">Ativo</th><th>Quantidade</th><th>Valor</th><th>Lucro ou prejuízo</th><th className="txt">Atenção</th></tr></thead>
          <tbody>{plan.sales.map(v => (
            <tr key={v.id}><td className="txt-sm"><span className="tk">{v.name}</span> <span className="muted">{TARGET_NAME[v.assetClass]}</span></td>
              <td>{v.qty != null ? quantity(v.qty) : "resgate"}{v.total && <span className="muted"> (tudo)</span>}</td>
              <td><b>{money(v.value)}</b></td>
              <td className={v.profit == null ? "muted" : v.profit >= 0 ? "up" : "down"}>{v.profit != null ? money(v.profit) : v.taxClass == null ? "—" : "IR desconhecido"}</td>
              <td className="txt muted">{[v.taxClass != null && v.profit == null ? "sem operações lançadas: lance as compras em Operações" : null, v.warning].filter(Boolean).join("; ") || "—"}</td></tr>
          ))}</tbody>
        </Table>
        {plan.exemptionNotice && <div className="status">{plan.exemptionNotice}</div>}
        <h3>2. Reinvestir e conferir</h3>
        <Table>
          <thead><tr><th className="txt-sm">Classe</th><th>Hoje</th><th>Comprar</th><th>Depois</th><th>Meta</th></tr></thead>
          <tbody>{plan.after.rows.map((l, i) => (
            <tr key={l.assetClass}><td className="txt-sm">{TARGET_NAME[l.assetClass]}</td><td>{p1(plan.before.rows[i].pct)}</td>
              <td>{plan.purchases[i].value > 0.5 ? <b>{money(plan.purchases[i].value)}</b> : "—"}</td><td>{p1(l.pct)}</td><td>{p1(l.target)}</td></tr>
          ))}</tbody>
        </Table>
      </>}
      {plan?.unsold.map(n => <div key={n.assetClass} className="status">{TARGET_NAME[n.assetClass]}: ficam {money(n.value)} acima da meta ({n.reason}).</div>)}
      <div className="status">Dentro da classe, saem primeiro os ativos com IR conhecido, de menor nota e menor ganho. O IR considera as vendas já feitas no mês e os prejuízos acumulados, sem o IRRF retido pela corretora.
        {" "}Não entram spread, corretagem nem IOF. É um plano para conferir, não uma ordem de venda.</div>
    </div>
  );
}
