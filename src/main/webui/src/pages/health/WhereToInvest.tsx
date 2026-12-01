import { brl, money } from "../../lib/format";
import { TARGET_NAME, type TargetClass } from "../../engine";
import type { HealthPrefs, Health } from "../../lib/health";
import { Input, Field } from "../../components/Fields";

export function WhereToInvest({ health: s, prefs, setPrefs }: { health: Health; prefs: HealthPrefs; setPrefs: (m: Partial<HealthPrefs>) => void }) {
  const a = s.contribution;
  const hint: Partial<Record<TargetClass, string>> = { rf: "Tesouro Selic ou CDB de liquidez diária se a reserva está incompleta; senão compare na ferramenta Comparador.", exterior: "ETF ou BDR de índice amplo, em vários aportes.", cripto: "Parcela pequena e fixa; é a classe mais volátil." };
  return (
    <div className="panel">
      <h2>Onde aportar</h2>
      <div className="hint">Ordem: 1) completar a reserva de emergência; 2) classes mais abaixo da meta; 3) em ações e FIIs, ativos com nota ≥ 60, sem alerta grave, abaixo de 15% da carteira, e preço atraente (Graham, P/VP).</div>
      <Field inline label="Aporte deste mês (R$)"><Input type="number" min="0" step="50" value={prefs.aporte} onChange={e => setPrefs({ aporte: e.target.value })} style={{ width: 120 }} placeholder="Ex.: 2000" /></Field>
      {!a && <div className="hint" style={{ marginTop: 8 }}>Informe o valor para ver a divisão.</div>}
      {a && <>
        <div className="table-wrap" style={{ marginTop: 10 }}><table className="w-table">
          <thead><tr><th className="txt-sm">Classe</th><th>Aportar</th><th className="txt">Por quê</th><th className="txt">Como</th></tr></thead>
          <tbody>{a.parts.filter(p => p.amount > 0.5).map(p => (
            <tr key={p.assetClass}><td className="txt-sm">{TARGET_NAME[p.assetClass]}</td><td><b>{money(p.amount)}</b>{p.reserve > 0 && <div className="muted">{money(p.reserve)} na reserva</div>}</td><td className="txt">{p.reason}</td>
              <td className="txt">{a.purchases[p.assetClass]?.length
                ? a.purchases[p.assetClass].map(c => <div key={c.ticker}><span className="tk">{c.ticker}</span> {c.qty} cota{c.qty > 1 ? "s" : ""} ≈ {money(c.amount)} <span className="muted">({c.reason})</span></div>)
                : <span className="muted">{a.purchases[p.assetClass] ? "Nenhum ativo passa nos filtros agora: espere ou acrescente candidatos em “Trocas”." : hint[p.assetClass] ?? "—"}</span>}</td></tr>
          ))}</tbody>
        </table></div>
        {s.reserve.falta > 0 && <div className="status" style={{ marginTop: 6 }}>Reserva incompleta: faltam {money(s.reserve.falta)} (R$ {brl(s.reserve.liquid, 0)} de {money(s.reserve.liquid + s.reserve.falta)}).</div>}
      </>}
    </div>
  );
}
