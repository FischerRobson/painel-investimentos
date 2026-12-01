import { useState } from "react";
import { money } from "../../lib/formato";
import { isoBR } from "../../lib/dados";
import { tradesStore } from "../../lib/operacoes";
import { suggestDividends, type Trade, type Dividend, type DividendType } from "../../motor";
import { Input, Select } from "../../components/Fields";
import { IconButton } from "../../components/ui/IconButton";
import { Table } from "../../components/ui/Table";
import { Tile, Tiles } from "../../components/ui/Tiles";
import { newId } from "../../lib/newId";
import { YearSelect } from "../../components/ui/YearSelect";
import { todayIso } from "../../lib/todayIso";

const NAME: Record<DividendType, string> = { dividendo: "Dividendo", jcp: "JCP", rendimento: "Rendimento (FII)", outro: "Outro" };

export function Dividends({ operacoes: trades, proventos: dividends, historico: history }: {
  operacoes: Trade[]; proventos: Dividend[]; historico: Record<string, { date: string; amount: number }[]>;
}) {
  const years = [...new Set([...dividends.map(p => +p.data.slice(0, 4)), new Date().getFullYear()])].sort((a, b) => b - a);
  const [year, setYear] = useState(years[0]);
  const [f, setF] = useState({ data: todayIso(), ativo: "", tipo: "dividendo" as DividendType, valor: "", irRetido: "" });
  const ofYear = dividends.filter(p => p.data.startsWith(String(year))).sort((a, b) => b.data.localeCompare(a.data));
  const total = (t?: DividendType) => ofYear.filter(p => !t || p.tipo === t).reduce((s, p) => s + p.valor, 0);
  const suggestions = suggestDividends(trades, history, dividends).filter(s => s.data <= todayIso());

  const post = (e: React.FormEvent) => {
    e.preventDefault();
    const asset = f.ativo.trim().toUpperCase(), amount = Number(f.valor);
    if (!asset || !(amount > 0)) return;
    tradesStore.mudarProventos(ps => [...ps, { id: newId(), data: f.data, ativo: asset, tipo: f.tipo, valor: amount, ...(f.irRetido ? { irRetido: Number(f.irRetido) } : {}) }]);
    setF({ ...f, ativo: "", valor: "", irRetido: "" });
  };
  const accept = (s: Dividend) => tradesStore.mudarProventos(ps => [...ps, { ...s, id: newId() }]);
  const remove = (p: Dividend) => { if (confirm(`Remover o provento de ${p.ativo} de ${isoBR(p.data)} (${money(p.valor)})?`)) tradesStore.mudarProventos(ps => ps.filter(x => x.id !== p.id)); };

  return (
    <div className="panel">
      <div className="w-head">
        <div><h2>Proventos recebidos</h2><div className="hint" style={{ margin: 0 }}>O que caiu na conta: entra na declaração e na rentabilidade. Confira os valores com o extrato da corretora.</div></div>
        <YearSelect label="Ano dos proventos" years={years} value={year} onChange={v => setYear(+v)} />
      </div>
      <Tiles>
        <Tile label={<>Total em {year}</>} value={money(total())} detail={<>{ofYear.length} pagamentos</>} />
        <Tile label="Dividendos e FIIs" value={money(total("dividendo") + total("rendimento"))} detail="isentos" />
        <Tile label="JCP" value={money(total("jcp"))} detail="líquido (15% retido na fonte)" />
      </Tiles>

      {suggestions.length > 0 && <>
        <h3>Sugestões a partir do histórico de pagamentos</h3>
        <div className="hint">Valor por ação × a quantidade que você tinha na véspera da data-ex. O Yahoo não separa JCP de dividendo: ajuste depois se precisar.</div>
        <Table>
          <thead><tr><th>Data-ex</th><th>Ativo</th><th>Tipo</th><th>Valor</th><th></th></tr></thead>
          <tbody>{suggestions.slice(0, 12).map(s => (
            <tr key={s.id}><td>{isoBR(s.data)}</td><td><span className="tk">{s.ativo}</span></td><td>{NAME[s.tipo]}</td><td>{money(s.valor)}</td>
              <td><button type="button" className="link" onClick={() => accept(s)}>Adicionar</button></td></tr>
          ))}</tbody>
        </Table>
        {suggestions.length > 12 && <div className="status">Mais {suggestions.length - 12} sugestões aparecem conforme você adiciona estas.</div>}
      </>}

      <h3>Lançar provento</h3>
      <form className="w-add rf-form" onSubmit={post}>
        <label>Data<Input type="date" required max={todayIso()} value={f.data} onChange={e => setF({ ...f, data: e.target.value })} /></label>
        <label>Ativo<Input required placeholder="Ex.: ITSA4" style={{ textTransform: "uppercase" }} value={f.ativo} onChange={e => setF({ ...f, ativo: e.target.value })} /></label>
        <label>Tipo<Select value={f.tipo} onChange={e => setF({ ...f, tipo: e.target.value as DividendType })}>{(Object.keys(NAME) as DividendType[]).map(t => <option key={t} value={t}>{NAME[t]}</option>)}</Select></label>
        <label>Valor recebido (R$)<Input type="number" step="0.01" min="0.01" required value={f.valor} onChange={e => setF({ ...f, valor: e.target.value })} /></label>
        {f.tipo === "jcp" && <label>IR retido (R$)<Input type="number" step="0.01" min="0" value={f.irRetido} onChange={e => setF({ ...f, irRetido: e.target.value })} /></label>}
        <button className="primary" type="submit">Lançar</button>
      </form>

      {ofYear.length > 0 ? <div className="table-wrap" style={{ marginTop: 10 }}><table className="w-table">
        <thead><tr><th>Data</th><th>Ativo</th><th>Tipo</th><th>Valor</th><th>IR retido</th><th></th></tr></thead>
        <tbody>{ofYear.map(p => (
          <tr key={p.id}><td>{isoBR(p.data)}</td><td><span className="tk">{p.ativo}</span></td><td>{NAME[p.tipo]}</td><td>{money(p.valor)}</td><td>{p.irRetido ? money(p.irRetido) : "—"}</td>
            <td><IconButton title="Remover" aria-label={`Remover provento de ${p.ativo}`} onClick={() => remove(p)}>×</IconButton></td></tr>
        ))}</tbody>
      </table></div> : <div className="hint" style={{ marginTop: 8 }}>Nenhum provento lançado em {year}.</div>}
    </div>
  );
}
