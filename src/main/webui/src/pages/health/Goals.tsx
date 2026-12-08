import { money } from "../../lib/format";
import { TARGET_CLASSES, DEFAULT_TARGETS, TARGET_NAME, type TargetClass } from "../../engine";
import type { HealthPrefs, Health } from "../../lib/health";
import { Input, Field } from "../../components/Fields";
import { Table } from "../../components/ui/Table";

export function Goals({ health: s, prefs, setPrefs }: { health: Health; prefs: HealthPrefs; setPrefs: (m: Partial<HealthPrefs>) => void }) {
  const total = TARGET_CLASSES.reduce((a, c) => a + (prefs.metas[c] || 0), 0);
  const changes = (c: TargetClass, v: string) => setPrefs({ metas: { ...prefs.metas, [c]: Math.max(0, Number(v) || 0) } });
  return (
    <div className="panel">
      <h2>Metas por classe</h2>
      <div className="hint">O padrão é só um ponto de partida: ajuste ao seu perfil e prazo. Se a soma não der 100%, as metas são proporcionais.</div>
      <Table>
        <thead><tr><th>Classe</th><th>Valor</th><th>Hoje</th><th>Meta (%)</th><th>Desvio</th><th>Aportar para chegar</th></tr></thead>
        <tbody>{s.rows.map(l => (
          <tr key={l.assetClass}>
            <td>{TARGET_NAME[l.assetClass]}</td><td>{money(l.value)}</td><td>{l.pct.toFixed(1).replace(".", ",")}%</td>
            <td><Input type="number" min="0" max="100" step="1" value={prefs.metas[l.assetClass]} onChange={e => changes(l.assetClass, e.target.value)} aria-label={`Meta de ${TARGET_NAME[l.assetClass]}`} /></td>
            <td className={Math.abs(l.deviation) < 3 ? "" : l.deviation > 0 ? "muted" : "down"}>{(l.deviation > 0 ? "+" : "") + l.deviation.toFixed(1).replace(".", ",")} p.p.</td>
            <td>{l.missing > 0.5 ? money(l.missing) : "—"}</td>
          </tr>
        ))}</tbody>
      </Table>
      <div className="w-head" style={{ marginTop: 8 }}>
        <span className="status">Soma das metas: {total}%{total !== 100 && " (proporcional)"} · <button type="button" className="link" onClick={() => setPrefs({ metas: DEFAULT_TARGETS })}>Restaurar padrão</button></span>
        <Field inline label="Reserva de emergência (meses de custos fixos)"><Input type="number" min="1" max="24" step="1" value={prefs.meses} onChange={e => setPrefs({ meses: Math.max(1, Number(e.target.value) || 6) })} style={{ width: 70 }} /></Field>
      </div>
      <div className="status">Moedas e bens ficam fora das metas. A coluna “Aportar para chegar” é o que cada classe precisa para atingir a meta sem vender nada.</div>
    </div>
  );
}
