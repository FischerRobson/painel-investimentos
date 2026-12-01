import { useState } from "react";
import { money } from "../../lib/formato";
import { bensEDireitos, rendimentosDoAno, type Operacao, type Provento, type Realizado } from "../../motor";
import { Select, Field } from "../../components/Fields";
import { Table } from "../../components/ui/Table";
import { Tile, Tiles } from "../../components/ui/Tiles";

type IncomeListProps = { titulo: string; itens: { ativo: string; valor: number; irRetido?: number }[]; extra?: string };

function IncomeList({ titulo, itens, extra }: IncomeListProps) {
  if (!itens.length) return null;
  return <>
    <h3>{titulo}</h3>
    <Table><thead><tr><th>Ativo (fonte pagadora)</th><th>Valor</th>{extra && <th>{extra}</th>}</tr></thead>
      <tbody>{itens.map(i => <tr key={i.ativo}><td><span className="tk">{i.ativo}</span> <span className="muted">CNPJ: ____</span></td><td>{money(i.valor)}</td>{extra && <td>{money(i.irRetido ?? 0)}</td>}</tr>)}</tbody>
    </Table>
  </>;
}

export function TaxReturn({ operacoes, proventos, realizados }: { operacoes: Operacao[]; proventos: Provento[]; realizados: Realizado[] }) {
  const atual = new Date().getFullYear();
  const anos = [...new Set([...operacoes.map(o => +o.data.slice(0, 4)), atual - 1, atual])].sort((a, b) => b - a);
  // até abril vale a declaração do ano anterior
  const [ano, setAno] = useState(new Date().getMonth() < 5 ? atual - 1 : atual);
  const bens = bensEDireitos(operacoes, ano);
  const r = rendimentosDoAno(proventos, realizados, ano);
  const copiar = (t: string) => { void navigator.clipboard?.writeText(t); };

  return (
    <div className="panel">
      <div className="w-head">
        <div><h2>Declaração do imposto de renda</h2><div className="hint" style={{ margin: 0 }}>Para preencher o IRPF. Os CNPJs e a corretora vêm do informe de rendimentos; confira os códigos no programa da Receita.</div></div>
        <Field inline rotulo="Ano-calendário"><Select value={ano} onChange={e => setAno(+e.target.value)} aria-label="Ano-calendário">{anos.map(a => <option key={a}>{a}</option>)}</Select></Field>
      </div>

      <h3>Bens e direitos</h3>
      {bens.length ? <Table>
        <thead><tr><th>Ativo</th><th>Grupo</th><th>Código</th><th>Situação em 31/12/{ano - 1}</th><th>Situação em 31/12/{ano}</th><th>Discriminação</th></tr></thead>
        <tbody>{bens.map(b => (
          <tr key={b.ativo}>
            <td><span className="tk">{b.ativo}</span></td><td>{b.grupo}</td><td>{b.codigo}</td>
            <td>{money(b.custoAntes)}</td><td>{money(b.custo)}</td>
            <td style={{ whiteSpace: "normal", minWidth: 220 }}>{b.discriminacao} <button type="button" className="link" onClick={() => copiar(b.discriminacao)}>copiar</button></td>
          </tr>
        ))}</tbody>
      </Table> : <div className="hint">Nenhum ativo com operações em 31/12/{ano - 1} ou 31/12/{ano}.</div>}

      <h3>Rendimentos isentos e não tributáveis</h3>
      <Tiles>
        <Tile label="Lucros e dividendos" value={money(r.dividendos.reduce((s, i) => s + i.valor, 0))} detail={<>{r.dividendos.length} fontes</>} />
        <Tile label="Rendimentos de FII" value={money(r.rendimentosFii.reduce((s, i) => s + i.valor, 0))} detail={<>{r.rendimentosFii.length} fundos</>} />
        <Tile label="Lucro em ações (vendas até R$ 20 mil/mês)" value={money(r.lucroIsentoAcoes)} detail="ganhos líquidos isentos" />
        {r.lucroIsentoCripto > 0 && <Tile label="Lucro em cripto (vendas até R$ 35 mil/mês)" value={money(r.lucroIsentoCripto)} detail="ganho de capital isento" />}
      </Tiles>
      <IncomeList titulo="Lucros e dividendos recebidos" itens={r.dividendos} />
      <IncomeList titulo="Rendimentos de FII" itens={r.rendimentosFii} />
      <IncomeList titulo="Tributação exclusiva: juros sobre capital próprio (JCP)" itens={r.jcp} extra="IR retido" />
      <IncomeList titulo="Outros proventos" itens={r.outros} />
      <div className="status" style={{ marginTop: 8 }}>Ganhos tributáveis de renda variável vão mês a mês na ficha "Renda variável" (veja a apuração acima); o ganho do exterior, na ficha de aplicações no exterior.</div>
    </div>
  );
}
