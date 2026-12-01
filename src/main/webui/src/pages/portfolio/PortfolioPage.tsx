// Carteira: ações, FIIs, cripto, renda fixa, moedas e bens, com os totais, a divisão por classe, o desempenho de cada ativo e a
// evolução do patrimônio. Contas em lib/composicao.ts e no motor.
import { Fragment, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { usePageTitle } from "../../lib/usePageTitle";
import { carteiraStore } from "../../lib/carteira";
import { useComposition } from "../../lib/useComposition";
import { useComparison } from "../../lib/useComparison";
import { PortfolioSkeleton } from "../../components/Skeletons";
import { aplicacoesDosTitulosAntigos, operacoesStore } from "../../lib/operacoes";
import { moneyC } from "../../lib/cambio";
import { bemNome } from "../../lib/bens";
import { isoBR, useHistory } from "../../lib/dados";
import { arrow, brl, money, pct, signCls } from "../../lib/formato";
import type { Composicao } from "../../lib/composicao";

// Composição vazia para chamar o useComparativo antes de a carteira chegar (regras dos hooks); ele fica desligado
const VAZIA: Composicao = { rv: [], cr: [], rf: [], mo: [], bens: [], vAcoes: 0, vFiis: 0, vCripto: 0, vRf: 0, vFx: 0, vBens: 0, vExt: 0,
  total: 0, patrimonio: 0, dayTotal: 0, dayPct: null, div12: 0, rfRend: 0, rfAplic: 0, vazia: true };
import { rfTaxa } from "../tools/FixedIncomeProjection";
import { PortfolioError } from "../../components/PortfolioError";
import { Allocation, type Categoria } from "./Allocation";
import { useExpanded } from "../../lib/useExpanded";
import { RecentDays } from "./RecentDays";
import { exportarBackup, importarBackup } from "./backup";
import { Input } from "../../components/Fields";

export const signedMoney = (v: number | null) => v == null ? "—" : (v > 0 ? "+" : v < 0 ? "−" : "") + money(Math.abs(v));

export function PortfolioPage() {
  usePageTitle("Carteira");
  const { carteira, doc, composicao, pronta, erroCripto, rf, itens } = useComposition();
  const historico = useHistory();
  // Mapa e desempenho de 30 dias: só buscam depois que o valor de cada ativo chegou
  const vazia = !composicao || composicao.vazia;
  const comparativo = useComparison(composicao ?? VAZIA, "1mo", pronta && !vazia, itens);
  // Os gráficos têm até 6 s depois dos valores; passando disso, a página aparece e eles mostram o skeleton no lugar
  const [cansou, setCansou] = useState(false);
  useEffect(() => {
    if (!pronta) return;
    const t = setTimeout(() => setCansou(true), 6000);
    return () => clearTimeout(t);
  }, [pronta]);

  // Títulos de renda fixa de antes das operações viram uma aplicação com os mesmos dados (uma vez)
  const migrar = doc ? aplicacoesDosTitulosAntigos(doc).length : 0;
  useEffect(() => { if (migrar) operacoesStore.migrarTitulos(); }, [migrar]);

  if (carteira.erro) return <PortfolioError msg={carteira.erro} />;
  // Espera tudo o que entra nos números (cotações, cripto, câmbio, taxas) e o histórico: nada aparece pela metade
  const graficosProntos = vazia || cansou || !!comparativo.d || !!comparativo.erro;
  if (!doc || !composicao || !pronta || historico.isPending || !graficosProntos) return <PortfolioSkeleton />;
  const c = composicao;

  return <>
    <PortfolioDashboard c={c} comOps={new Set((doc.operacoes ?? []).map(o => o.ativo))} erros={[erroCripto, rf.ratesErr]} semTaxas={!!rf.titulos.length && !rf.rates} ratesErr={rf.ratesErr}
      historico={historico.data ?? {}} />
    {!c.vazia && <RecentDays d={comparativo.d} erro={comparativo.erro} versao={comparativo.versao} />}
    {/* sem /api/historico (erro), o painel trata como histórico vazio */}
  </>;
}

function PortfolioDashboard({ c, comOps, erros, semTaxas, ratesErr, historico }: {
  c: Composicao; comOps: Set<string>; erros: (string | null)[]; semTaxas: boolean; ratesErr: string | null; historico: Record<string, unknown>;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const arquivo = useRef<HTMLInputElement>(null);
  const share = (v: number | null) => c.total && v ? v / c.total * 100 : 0;
  const { vAcoes, vFiis, vCripto, vRf, vFx, vBens, vExt, total } = c;

  const cats: Categoria[] = [
    {
      name: "Renda variável", color: "--s1", value: vAcoes + vFiis,
      items: c.rv.filter(r => r.value).map(r => ({ name: r.t, sub: r.rotulo, value: r.value! })),
      note: vAcoes + vFiis ? `Ações ${money(vAcoes - vExt)} · FIIs ${money(vFiis)}${vExt ? ` · Exterior ${money(vExt)}` : ""}` : "",
    },
    { name: "Renda fixa", color: "--s2", value: vRf, items: c.rf.filter(r => r.calc).map(r => ({ name: r.nome, sub: rfTaxa(r), value: r.calc!.liquido })), note: "valores líquidos de IR" },
    { name: "Cripto", color: "--s3", value: vCripto, items: c.cr.filter(r => r.value).map(r => ({ name: r.t, sub: brl(r.q, 8).replace(/0+$/, "").replace(/,$/, ""), value: r.value! })), note: "" },
    { name: "Moedas", color: "--s4", value: vFx, items: c.mo.filter(r => r.value).map(r => ({ name: r.c, sub: moneyC(r.q, r.c), value: r.value! })), note: "valores convertidos para reais" },
  ].filter(x => x.value > 0);

  const importar = async (f: File) => {
    if (!(await importarBackup(f))) return;
    await carteiraStore.recarregar();
    void qc.invalidateQueries(); // histórico, taxas e cotações dos ativos novos
  };

  const rvRows = [...c.rv, ...c.cr].sort((a, b) => (b.value || 0) - (a.value || 0));
  const rfRows = [...c.rf].sort((a, b) => (b.calc?.liquido || 0) - (a.calc?.liquido || 0));
  // Liquidez diária separada do que só sai no vencimento, como no app do banco
  const grupoRF = [
    { id: "liq", nome: "Liquidez diária", linhas: rfRows.filter(r => r.liquidezDiaria) },
    { id: "venc", nome: "Só no vencimento", linhas: rfRows.filter(r => !r.liquidezDiaria) },
  ].filter(g => g.linhas.length);
  const Alloc = ({ v }: { v: number | null | undefined }) => (
    <div className="alloc">{v ? brl(share(v), 1) + "%" : "—"}<div className="track"><div className="fill" style={{ width: `${share(v ?? null)}%` }} /></div></div>
  );
  const Resumo = ({ titulo, n, v, nomes: [um, varios] = ["ativo", "ativos"] }: { titulo: string; n: number; v: number; nomes?: [string, string] }) => (
    <summary><span className="acc-t">{titulo}</span><span className="acc-s">{n} {n === 1 ? um : varios} · {money(v)} · {brl(share(v), 1)}%</span></summary>
  );

  return (
    <div className="panel">
      <div className="w-head">
        <div><h2>Minha carteira</h2><div className="hint" style={{ margin: 0 }}>Salva no servidor: disponível em qualquer dispositivo. Proventos estimados com base no que foi pago nos últimos 12 meses.</div></div>
        <div className="w-actions">
          {c.rv.length > 0 && (
            <button onClick={() => navigate("/ativos#" + encodeURIComponent(c.rv.map(w => w.t).join(",")))}>Ver ações e FIIs em Ativos</button>
          )}
          <button disabled={c.vazia} onClick={() => void exportarBackup(historico)}>Exportar backup</button>
          <button onClick={() => arquivo.current?.click()}>Importar backup</button>
          <Input type="file" ref={arquivo} accept=".json,application/json" hidden aria-label="Arquivo de backup"
            onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void importar(f); }} />
        </div>
      </div>
      {erros.filter(Boolean).map(m => <div key={m} className="err" style={{ marginTop: 8 }}>{m}</div>)}
      {!c.vazia && (
        <div className="tiles">
          <div className="tile"><div className="k">Patrimônio total</div><div className="v">{money(c.patrimonio)}</div>
            <div className="s">{semTaxas ? "sem a renda fixa (aguardando taxas)" : vBens ? `investimentos ${money(total)} + bens ${money(vBens)}` : "renda fixa líquida de IR"}</div></div>
          {vBens > 0 && <div className="tile"><div className="k">Investimentos</div><div className="v">{money(total)}</div><div className="s">sem contar bens</div></div>}
          <div className="tile"><div className="k">Hoje (renda variável)</div><div className={"v " + signCls(c.dayTotal)}>{arrow(c.dayTotal)} {money(Math.abs(c.dayTotal))}</div>
            <div className={"s " + signCls(c.dayPct ?? 0)}>{pct(c.dayPct)}</div></div>
          <div className="tile"><div className="k">Proventos 12 meses</div><div className="v">{money(c.div12)}</div>
            <div className="s">{money(c.div12 / 12)} por mês · DY {vAcoes + vFiis ? brl(c.div12 / (vAcoes + vFiis) * 100) + "%" : "—"}</div></div>
          {c.rf.length > 0 && <div className="tile"><div className="k">Rendimento renda fixa</div><div className={"v " + signCls(c.rfRend)}>{semTaxas ? "—" : signedMoney(c.rfRend)}</div>
            <div className="s">líquido desde a aplicação · {c.rfAplic ? pct(c.rfRend / c.rfAplic * 100) : "—"} sobre {money(c.rfAplic)}</div></div>}
        </div>
      )}
      {cats.length > 0 && <Allocation cats={cats} total={total} vBens={vBens} share={share} />}
      {c.vazia && <div className="hint" style={{ marginTop: 8 }}>Sua carteira está vazia. Adicione algo abaixo.</div>}

      {rvRows.length > 0 && (
        <Accordion k="rv" resumo={<Resumo titulo="Ações, FIIs e cripto" n={rvRows.length} v={vAcoes + vFiis + vCripto} />}>
          <div className="table-wrap"><table className="w-table">
            <thead><tr><th>Ativo</th><th>Quantidade</th><th>Preço</th><th>Valor</th><th>% da carteira</th><th>Hoje</th><th>Proventos 12m</th><th>Por mês</th></tr></thead>
            <tbody>{rvRows.map(r => (
              <tr key={r.kind + r.t}>
                <td><span className="tk">{r.t}</span> <span className="muted">{r.rotulo}</span></td>
                <td>{comOps.has(r.t)
                  ? <Link to={`/operacoes?classe=${r.kind === "cr" ? "cripto" : "rv"}&mov=saida&ativo=${encodeURIComponent(r.t)}`} title="A quantidade vem das operações: abre a venda deste ativo">{brl(r.q, r.q % 1 ? 4 : 0)}</Link>
                  : <>{brl(r.q, r.q % 1 ? 4 : 0)} <Link to="/operacoes" className="muted" title="Este ativo ainda não tem operações">sem histórico</Link></>}</td>
                <td>{r.price != null ? moneyC(r.price, r.cur || "BRL") : <span className="muted">{r.err ? "não encontrado" : "carregando…"}</span>}</td>
                <td>{money(r.value)}</td>
                <td><Alloc v={r.value} /></td>
                <td className={signCls(r.dayChg ?? 0)} title={r.kind === "cr" ? "Variação em 24 horas" : undefined}>
                  {signedMoney(r.dayChg)}{r.kind === "cr" && r.dayChg != null && <> <span className="muted">24h</span></>}</td>
                <td>{r.div12 ? money(r.div12) : "—"}</td>
                <td>{r.div12 ? money(r.div12 / 12) : "—"}</td>
              </tr>
            ))}</tbody>
          </table></div>
          <div className="status">Para mudar a quantidade, lance uma compra ou venda em <Link to="/operacoes">Operações</Link>.</div>
        </Accordion>
      )}

      {rfRows.length > 0 && (
        <Accordion k="rf" resumo={<Resumo titulo="Renda fixa" n={rfRows.length} v={vRf} nomes={["título", "títulos"]} />}>
          <div className="table-wrap"><table className="w-table">
            <thead><tr><th>Título</th><th>Rentabilidade</th><th>Aplicado</th><th>Aplicação</th><th>Vencimento</th><th>Valor bruto</th><th>IR</th><th>Valor líquido</th><th>Rendimento líq.</th><th>% da carteira</th><th></th></tr></thead>
            <tbody>{grupoRF.map(g => {
              const sl = g.linhas.reduce((t, r) => t + (r.calc?.liquido ?? 0), 0);
              const sr = g.linhas.reduce((t, r) => t + (r.calc ? r.calc.liquido - r.aplicado : 0), 0);
              return <Fragment key={g.id}>
              <tr className="grupo">
                <th scope="rowgroup" colSpan={7}>{g.nome} <span className="muted">{g.linhas.length} {g.linhas.length === 1 ? "título" : "títulos"}</span></th>
                <th>{money(sl)}</th><th className={signCls(sr)}>{signedMoney(sr)}</th><th><Alloc v={sl} /></th><th></th>
              </tr>
              {g.linhas.map(r => {
              const k = r.calc, rendLiq = k ? k.liquido - r.aplicado : null;
              return (
                <tr key={r.id}>
                  <td><span className="tk">{r.nome}</span> <span className="muted">{r.tipo}</span>{r.liquidezDiaria && <> <span className="badge">Liquidez diária</span></>}</td>
                  <td>{rfTaxa(r)}</td>
                  <td>{money(r.aplicado)}</td>
                  <td>{isoBR(r.data)}</td>
                  <td>{r.venc ? <>{isoBR(r.venc)}{k?.venceu && <> <span className="muted">(venceu)</span></>}</> : "—"}</td>
                  <td>{k ? money(k.bruto) : <span className="muted">{ratesErr ? "sem taxas" : "calculando…"}</span>}</td>
                  <td>{k ? (r.isento ? <span className="muted">isento</span> : <>{money(k.ir)} <span className="muted">{brl(k.aliq * 100, 1)}%</span></>) : "—"}</td>
                  <td>{k ? money(k.liquido) : "—"}</td>
                  <td className={signCls(rendLiq ?? 0)}>{k ? <>{signedMoney(rendLiq)} <span className="muted">{pct(rendLiq! / r.aplicado * 100)}</span></> : "—"}</td>
                  <td><Alloc v={k?.liquido} /></td>
                  <td><Link to={`/operacoes?classe=rf&mov=saida&ativo=${encodeURIComponent(r.id)}`} aria-label={`Resgatar ${r.nome}`}>Resgatar</Link></td>
                </tr>
              );
            })}
              </Fragment>;
            })}</tbody>
          </table></div>
          <div className="status">Errou algum dado do título? Estorne a aplicação em <Link to="/operacoes">Operações</Link> e aplique de novo.</div>
        </Accordion>
      )}

      {c.mo.length > 0 && (
        <Accordion k="fx" resumo={<Resumo titulo="Moedas" n={c.mo.length} v={vFx} nomes={["moeda", "moedas"]} />}>
          <div className="table-wrap"><table className="w-table"><thead><tr><th>Moeda</th><th>Quantidade</th><th>Cotação</th><th>Valor</th><th>% da carteira</th><th>Hoje</th></tr></thead>
            <tbody>{c.mo.map(r => (
              <tr key={r.c}><td><span className="tk">{r.c}</span></td><td>{moneyC(r.q, r.c)}</td>
                <td>{r.ok ? "R$ " + brl(r.rate!, r.rate! < 0.1 ? 5 : 4) : "—"}</td><td>{money(r.value)}</td><td><Alloc v={r.value} /></td>
                <td className={signCls(r.dayChg ?? 0)}>{signedMoney(r.dayChg)}</td></tr>
            ))}</tbody></table></div>
          <div className="status">Para comprar ou vender, use a página <Link to="/moedas">Moedas</Link>.</div>
        </Accordion>
      )}

      {c.bens.length > 0 && (
        <Accordion k="bens" resumo={<summary><span className="acc-t">Bens</span><span className="acc-s">{c.bens.length} · {money(vBens)} · fora dos investimentos</span></summary>}>
          <div className="table-wrap"><table className="w-table"><thead><tr><th>Bem</th><th>Ano</th><th>Código FIPE</th><th>Referência</th><th>Valor FIPE</th></tr></thead>
            <tbody>{c.bens.map(b => (
              <tr key={b.id}><td><span className="tk">{bemNome(b)}</span> <span className="muted">{b.info?.model || ""}</span></td>
                <td>{String(b.info?.modelYear || "")}</td><td>{b.info?.codeFipe || ""}</td><td>{b.last?.month || ""}</td><td>{money(b.value)}</td></tr>
            ))}</tbody></table></div>
          <div className="status">Para adicionar ou remover, use a página <Link to="/bens">Bens</Link>.</div>
        </Accordion>
      )}

      <div className="w-add" style={{ marginTop: 16, alignItems: "center" }}>
        <Link className="btn primary" to="/operacoes">Lançar operação</Link>
        <span className="status">Comprar, vender, aplicar ou resgatar: tudo entra como operação, na página <Link to="/operacoes">Operações</Link>. Moedas, na página <Link to="/moedas">Moedas</Link>.</span>
      </div>
    </div>
  );
}

// Seção recolhível, fechada por padrão; o que você abrir fica guardado (acc2_rv, acc2_rf, acc2_fx, acc2_bens). As chaves
// antigas (acc_*) são ignoradas: o navegador as gravava como "aberto" mesmo sem clique, quando esse era o padrão.
function Accordion({ k, resumo, children }: { k: string; resumo: React.ReactNode; children: React.ReactNode }) {
  const [aberto, setAberto] = useExpanded("acc2_" + k, "0");
  return <details className="acc" open={aberto} onToggle={e => setAberto(e.currentTarget.open)}>{resumo}{children}</details>;
}
