import { money } from "../../lib/formato";
import { TARGET_NAME, planRebalance, type Trade } from "../../motor";
import type { HealthPrefs, Health } from "../../lib/saude";
import { Input, Field } from "../../components/Fields";
import { Table } from "../../components/ui/Table";
import { Tile, Tiles } from "../../components/ui/Tiles";

const p1 = (v: number) => v.toFixed(1).replace(".", ",") + "%";
const quantity = (q: number) => q.toLocaleString("pt-BR", { maximumFractionDigits: 8 });

export function Rebalance({ saude: s, prefs, setPrefs, operacoes: trades, hoje: today }: {
  saude: Health; prefs: HealthPrefs; setPrefs: (m: Partial<HealthPrefs>) => void; operacoes: Trade[]; hoje: string;
}) {
  const contribution = Math.max(0, Number(prefs.aporte.replace(",", ".")) || 0);
  const plan = s.semCotacao.length || !s.total ? null : planRebalance({
    ativos: s.vendaveis, valores: s.valores, metas: prefs.metas, aporte: contribution, banda: prefs.banda, reservaAlvo: s.reserva.alvo, operacoes: trades, hoje: today,
  });
  return (
    <div className="panel">
      <h2>Rebalancear vendendo</h2>
      <div className="hint">Aportar na classe atrasada é o jeito mais barato de voltar à meta, porque não paga IR. Vender vale quando o desvio é grande e o aporte demora demais para corrigir.
        {" "}Aqui só são vendidas as classes que passam da meta além da tolerância, e a reserva de emergência fica de fora.</div>
      <Field inline rotulo="Tolerância (pontos percentuais acima da meta)"><Input type="number" min="0" max="50" step="1" value={prefs.banda} onChange={e => setPrefs({ banda: Math.min(50, Math.max(0, Number(e.target.value) || 0)) })} style={{ width: 70 }} /></Field>
      {s.semCotacao.length > 0 && <div className="status down" role="status">Sem o valor de {s.semCotacao.join(", ")} agora. O plano fica suspenso, porque sem esses ativos as classes sairiam erradas.</div>}
      {plan && !plan.vendas.length && <>
        <div className="status" style={{ marginTop: 8 }}>{plan.naoVendido.length ? "Há classe acima da tolerância, mas nada pode ser vendido agora." : "Nada a vender: nenhuma classe passa da meta além da tolerância."}
          {contribution > 0 && " O aporte informado em “Onde aportar” já entra nessa conta."}
          {plan.aporteSemVender > 0.5 && ` Para chegar exatamente nas metas só aportando, seriam ${money(plan.aporteSemVender)}.`}</div>
      </>}
      {plan && plan.vendas.length > 0 && <>
        <Tiles>
          <Tile label="Vender" value={money(plan.vendido)} detail={<>{plan.vendas.length} ativo{plan.vendas.length > 1 ? "s" : ""}</>} />
          <Tile label="IR a pagar (DARF ou declaração)" value={money(plan.impostoAPagar)} detail={<>{plan.semIR.length ? "sem contar " + plan.semIR.join(", ") : "ações, FIIs, cripto e exterior"}{plan.irRetido > 0.5 && ` · na renda fixa, ${money(plan.irRetido)} já retidos`}</>} />
          <Tile label="Para reinvestir" value={money(plan.caixa)} detail={contribution > 0 ? `com o aporte de ${money(contribution)}` : "vendas menos o IR"} />
          <Tile label="Sem vender" value={money(plan.aporteSemVender)} detail="de aporte para chegar nas metas" />
        </Tiles>
        <h3>1. Vender</h3>
        <Table>
          <thead><tr><th className="txt-sm">Ativo</th><th>Quantidade</th><th>Valor</th><th>Lucro ou prejuízo</th><th className="txt">Atenção</th></tr></thead>
          <tbody>{plan.vendas.map(v => (
            <tr key={v.id}><td className="txt-sm"><span className="tk">{v.nome}</span> <span className="muted">{TARGET_NAME[v.classe]}</span></td>
              <td>{v.qtd != null ? quantity(v.qtd) : "resgate"}{v.total && <span className="muted"> (tudo)</span>}</td>
              <td><b>{money(v.valor)}</b></td>
              <td className={v.lucro == null ? "muted" : v.lucro >= 0 ? "up" : "down"}>{v.lucro != null ? money(v.lucro) : v.classeIR == null ? "—" : "IR desconhecido"}</td>
              <td className="txt muted">{[v.classeIR != null && v.lucro == null ? "sem operações lançadas: lance as compras em Operações" : null, v.aviso].filter(Boolean).join("; ") || "—"}</td></tr>
          ))}</tbody>
        </Table>
        {plan.avisoIsencao && <div className="status">{plan.avisoIsencao}</div>}
        <h3>2. Reinvestir e conferir</h3>
        <Table>
          <thead><tr><th className="txt-sm">Classe</th><th>Hoje</th><th>Comprar</th><th>Depois</th><th>Meta</th></tr></thead>
          <tbody>{plan.depois.linhas.map((l, i) => (
            <tr key={l.classe}><td className="txt-sm">{TARGET_NAME[l.classe]}</td><td>{p1(plan.antes.linhas[i].pct)}</td>
              <td>{plan.compras[i].valor > 0.5 ? <b>{money(plan.compras[i].valor)}</b> : "—"}</td><td>{p1(l.pct)}</td><td>{p1(l.meta)}</td></tr>
          ))}</tbody>
        </Table>
      </>}
      {plan?.naoVendido.map(n => <div key={n.classe} className="status">{TARGET_NAME[n.classe]}: ficam {money(n.valor)} acima da meta ({n.motivo}).</div>)}
      <div className="status">Dentro da classe, saem primeiro os ativos com IR conhecido, de menor nota e menor ganho. O IR considera as vendas já feitas no mês e os prejuízos acumulados, sem o IRRF retido pela corretora.
        {" "}Não entram spread, corretagem nem IOF. É um plano para conferir, não uma ordem de venda.</div>
    </div>
  );
}
