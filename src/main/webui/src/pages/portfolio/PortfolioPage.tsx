import { Fragment, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { usePageTitle } from "../../lib/usePageTitle";
import { portfolioStore } from "../../lib/portfolio";
import { useComposition } from "../../lib/useComposition";
import { useComparison } from "../../lib/useComparison";
import { PortfolioSkeleton } from "../../components/Skeletons";
import { investmentsFromLegacyBonds, tradesStore } from "../../lib/trades";
import { moneyC } from "../../lib/exchangeRates";
import { belongingName } from "../../lib/belongings";
import { isoBR, useHistory } from "../../lib/marketData";
import { arrow, brl, money, pct, signCls, signedMoney } from "../../lib/format";
import type { Composition } from "../../lib/composition";

// Composição vazia para chamar o useComparativo antes de a carteira chegar (regras dos hooks); ele fica desligado
const EMPTY_ONE: Composition = { equities: [], cryptoRows: [], fixedIncomeRows: [], currencyRows: [], belongingRows: [], stocksValue: 0, fiisValue: 0, cryptoValue: 0, fixedIncomeValue: 0, currenciesValue: 0, belongingsValue: 0, foreignValue: 0,
  total: 0, netWorth: 0, dayTotal: 0, dayPct: null, div12: 0, fixedIncomeYield: 0, fixedIncomeInvested: 0, isEmpty: true };
import { fixedIncomeRate } from "../tools/FixedIncomeProjection";
import { PortfolioError } from "../../components/PortfolioError";
import { Allocation, type Category } from "./Allocation";
import { useStoredFlag } from "../../lib/useStoredFlag";
import { RecentDays } from "./RecentDays";
import { exportBackup, importBackup } from "./backup";
import { Input } from "../../components/Fields";
import { Table } from "../../components/ui/Table";
import { Tile, Tiles } from "../../components/ui/Tiles";
import { Accordion } from "../../components/ui/Accordion";

export function PortfolioPage() {
  usePageTitle("Carteira");
  const { carteira: portfolio, doc, composicao: composition, pronta: readyOne, erroCripto: cryptoError, rf, itens: items } = useComposition();
  const history = useHistory();
  // Mapa e desempenho de 30 dias: só buscam depois que o valor de cada ativo chegou
  const isEmptyRow = !composition || composition.isEmpty;
  const comparison = useComparison(composition ?? EMPTY_ONE, "1mo", readyOne && !isEmptyRow, items);
  // Os gráficos têm até 6 s depois dos valores; passando disso, a página aparece e eles mostram o skeleton no lugar
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    if (!readyOne) return;
    const t = setTimeout(() => setGaveUp(true), 6000);
    return () => clearTimeout(t);
  }, [readyOne]);

  // Títulos de renda fixa de antes das operações viram uma aplicação com os mesmos dados (uma vez)
  const migrate = doc ? investmentsFromLegacyBonds(doc).length : 0;
  useEffect(() => { if (migrate) tradesStore.migrateBonds(); }, [migrate]);

  if (portfolio.error) return <PortfolioError message={portfolio.error} />;
  // Espera tudo o que entra nos números (cotações, cripto, câmbio, taxas) e o histórico: nada aparece pela metade
  const chartsReady = isEmptyRow || gaveUp || !!comparison.d || !!comparison.error;
  if (!doc || !composition || !readyOne || history.isPending || !chartsReady) return <PortfolioSkeleton />;
  const c = composition;

  return <>
    <PortfolioDashboard composition={c} hasOps={new Set((doc.operacoes ?? []).map(o => o.ativo))} errors={[cryptoError, rf.ratesErr]} noRates={!!rf.titulos.length && !rf.rates} ratesErr={rf.ratesErr}
      history={history.data ?? {}} />
    {!c.isEmpty && <RecentDays d={comparison.d} error={comparison.error} version={comparison.versao} />}
    {/* sem /api/historico (erro), o painel trata como histórico vazio */}
  </>;
}

function AllocationShare({ value, percent }: { value: number | null | undefined; percent: number }) {
  return <div className="alloc">{value ? brl(percent, 1) + "%" : "—"}<div className="track"><div className="fill" style={{ width: `${percent}%` }} /></div></div>;
}

type SectionSummaryProps = { title: string; count: number; value: number; percent: number; nouns?: [string, string] };

function SectionSummary({ title, count, value, percent, nouns: [one, many] = ["ativo", "ativos"] }: SectionSummaryProps) {
  return <summary><span className="acc-t">{title}</span><span className="acc-s">{count} {count === 1 ? one : many} · {money(value)} · {brl(percent, 1)}%</span></summary>;
}

function PortfolioDashboard({ composition: c, hasOps: withOps, errors, noRates, ratesErr, history }: {
  composition: Composition; hasOps: Set<string>; errors: (string | null)[]; noRates: boolean; ratesErr: string | null; history: Record<string, unknown>;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const file = useRef<HTMLInputElement>(null);
  const share = (v: number | null) => c.total && v ? v / c.total * 100 : 0;
  const { stocksValue: vStocks, fiisValue: vFiis, cryptoValue: vCrypto, fixedIncomeValue: vRf, currenciesValue: vFx, belongingsValue: vBelongings, foreignValue: vForeign, total } = c;

  const cats: Category[] = [
    {
      name: "Renda variável", color: "--s1", value: vStocks + vFiis,
      items: c.equities.filter(r => r.value).map(r => ({ name: r.t, sub: r.label, value: r.value! })),
      note: vStocks + vFiis ? `Ações ${money(vStocks - vForeign)} · FIIs ${money(vFiis)}${vForeign ? ` · Exterior ${money(vForeign)}` : ""}` : "",
    },
    { name: "Renda fixa", color: "--s2", value: vRf, items: c.fixedIncomeRows.filter(r => r.calc).map(r => ({ name: r.nome, sub: fixedIncomeRate(r), value: r.calc!.net })), note: "valores líquidos de IR" },
    { name: "Cripto", color: "--s3", value: vCrypto, items: c.cryptoRows.filter(r => r.value).map(r => ({ name: r.t, sub: brl(r.q, 8).replace(/0+$/, "").replace(/,$/, ""), value: r.value! })), note: "" },
    { name: "Moedas", color: "--s4", value: vFx, items: c.currencyRows.filter(r => r.value).map(r => ({ name: r.c, sub: moneyC(r.q, r.c), value: r.value! })), note: "valores convertidos para reais" },
  ].filter(x => x.value > 0);

  const importFile = async (f: File) => {
    if (!(await importBackup(f))) return;
    await portfolioStore.reload();
    void qc.invalidateQueries(); // histórico, taxas e cotações dos ativos novos
  };

  const equityRows = [...c.equities, ...c.cryptoRows].sort((a, b) => (b.value || 0) - (a.value || 0));
  const fixedIncomeRows = [...c.fixedIncomeRows].sort((a, b) => (b.calc?.net || 0) - (a.calc?.net || 0));
  // Liquidez diária separada do que só sai no vencimento, como no app do banco
  const fixedIncomeGroup = [
    { id: "liq", nome: "Liquidez diária", linhas: fixedIncomeRows.filter(r => r.liquidezDiaria) },
    { id: "venc", nome: "Só no vencimento", linhas: fixedIncomeRows.filter(r => !r.liquidezDiaria) },
  ].filter(g => g.linhas.length);
  const alloc = (v: number | null | undefined) => <AllocationShare value={v} percent={share(v ?? null)} />;
  const summary = (title: string, count: number, value: number, nouns?: [string, string]) =>
    <SectionSummary title={title} count={count} value={value} percent={share(value)} nouns={nouns} />;

  return (
    <div className="panel">
      <div className="w-head">
        <div><h2>Minha carteira</h2><div className="hint" style={{ margin: 0 }}>Salva no servidor: disponível em qualquer dispositivo. Proventos estimados com base no que foi pago nos últimos 12 meses.</div></div>
        <div className="w-actions">
          {c.equities.length > 0 && (
            <button onClick={() => navigate("/ativos#" + encodeURIComponent(c.equities.map(w => w.t).join(",")))}>Ver ações e FIIs em Ativos</button>
          )}
          <button disabled={c.isEmpty} onClick={() => void exportBackup(history)}>Exportar backup</button>
          <button onClick={() => file.current?.click()}>Importar backup</button>
          <Input type="file" ref={file} accept=".json,application/json" hidden aria-label="Arquivo de backup"
            onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void importFile(f); }} />
        </div>
      </div>
      {errors.filter(Boolean).map(m => <div key={m} className="err" style={{ marginTop: 8 }}>{m}</div>)}
      {!c.isEmpty && (
        <Tiles>
          <Tile label="Patrimônio total" value={money(c.netWorth)} detail={noRates ? "sem a renda fixa (aguardando taxas)" : vBelongings ? `investimentos ${money(total)} + bens ${money(vBelongings)}` : "renda fixa líquida de IR"} />
          {vBelongings > 0 && <Tile label="Investimentos" value={money(total)} detail="sem contar bens" />}
          <Tile label="Hoje (renda variável)" value={<>{arrow(c.dayTotal)} {money(Math.abs(c.dayTotal))}</>} tone={signCls(c.dayTotal)}><div className={"s " + signCls(c.dayPct ?? 0)}>{pct(c.dayPct)}</div></Tile>
          <Tile label="Proventos 12 meses" value={money(c.div12)} detail={<>{money(c.div12 / 12)} por mês · DY {vStocks + vFiis ? brl(c.div12 / (vStocks + vFiis) * 100) + "%" : "—"}</>} />
          {c.fixedIncomeRows.length > 0 && <Tile label="Rendimento renda fixa" value={noRates ? "—" : signedMoney(c.fixedIncomeYield)} tone={signCls(c.fixedIncomeYield)} detail={<>líquido desde a aplicação · {c.fixedIncomeInvested ? pct(c.fixedIncomeYield / c.fixedIncomeInvested * 100) : "—"} sobre {money(c.fixedIncomeInvested)}</>} />}
        </Tiles>
      )}
      {cats.length > 0 && <Allocation categories={cats} total={total} belongingsValue={vBelongings} share={share} />}
      {c.isEmpty && <div className="hint" style={{ marginTop: 8 }}>Sua carteira está vazia. Adicione algo abaixo.</div>}

      {equityRows.length > 0 && (
        <PortfolioSection storageKey="rv" summary={summary("Ações, FIIs e cripto", equityRows.length, vStocks + vFiis + vCrypto)}>
          <Table>
            <thead><tr><th>Ativo</th><th>Quantidade</th><th>Preço</th><th>Valor</th><th>% da carteira</th><th>Hoje</th><th>Proventos 12m</th><th>Por mês</th></tr></thead>
            <tbody>{equityRows.map(r => (
              <tr key={r.kind + r.t}>
                <td><span className="tk">{r.t}</span> <span className="muted">{r.label}</span></td>
                <td>{withOps.has(r.t)
                  ? <Link to={`/operacoes?classe=${r.kind === "cr" ? "cripto" : "rv"}&mov=saida&ativo=${encodeURIComponent(r.t)}`} title="A quantidade vem das operações: abre a venda deste ativo">{brl(r.q, r.q % 1 ? 4 : 0)}</Link>
                  : <>{brl(r.q, r.q % 1 ? 4 : 0)} <Link to="/operacoes" className="muted" title="Este ativo ainda não tem operações">sem histórico</Link></>}</td>
                <td>{r.price != null ? moneyC(r.price, r.cur || "BRL") : <span className="muted">{r.err ? "não encontrado" : "carregando…"}</span>}</td>
                <td>{money(r.value)}</td>
                <td>{alloc(r.value)}</td>
                <td className={signCls(r.dayChg ?? 0)} title={r.kind === "cr" ? "Variação em 24 horas" : undefined}>
                  {signedMoney(r.dayChg)}{r.kind === "cr" && r.dayChg != null && <> <span className="muted">24h</span></>}</td>
                <td>{r.div12 ? money(r.div12) : "—"}</td>
                <td>{r.div12 ? money(r.div12 / 12) : "—"}</td>
              </tr>
            ))}</tbody>
          </Table>
          <div className="status">Para mudar a quantidade, lance uma compra ou venda em <Link to="/operacoes">Operações</Link>.</div>
        </PortfolioSection>
      )}

      {fixedIncomeRows.length > 0 && (
        <PortfolioSection storageKey="rf" summary={summary("Renda fixa", fixedIncomeRows.length, vRf, ["título", "títulos"])}>
          <Table>
            <thead><tr><th>Título</th><th>Rentabilidade</th><th>Aplicado</th><th>Aplicação</th><th>Vencimento</th><th>Valor bruto</th><th>IR</th><th>Valor líquido</th><th>Rendimento líq.</th><th>% da carteira</th><th></th></tr></thead>
            <tbody>{fixedIncomeGroup.map(g => {
              const sl = g.linhas.reduce((t, r) => t + (r.calc?.net ?? 0), 0);
              const sr = g.linhas.reduce((t, r) => t + (r.calc ? r.calc.net - r.aplicado : 0), 0);
              return <Fragment key={g.id}>
              <tr className="grupo">
                <th scope="rowgroup" colSpan={7}>{g.nome} <span className="muted">{g.linhas.length} {g.linhas.length === 1 ? "título" : "títulos"}</span></th>
                <th>{money(sl)}</th><th className={signCls(sr)}>{signedMoney(sr)}</th><th>{alloc(sl)}</th><th></th>
              </tr>
              {g.linhas.map(r => {
              const k = r.calc, netYield = k ? k.net - r.aplicado : null;
              return (
                <tr key={r.id}>
                  <td><span className="tk">{r.nome}</span> <span className="muted">{r.tipo}</span>{r.liquidezDiaria && <> <span className="badge">Liquidez diária</span></>}</td>
                  <td>{fixedIncomeRate(r)}</td>
                  <td>{money(r.aplicado)}</td>
                  <td>{isoBR(r.data)}</td>
                  <td>{r.venc ? <>{isoBR(r.venc)}{k?.matured && <> <span className="muted">(venceu)</span></>}</> : "—"}</td>
                  <td>{k ? money(k.gross) : <span className="muted">{ratesErr ? "sem taxas" : "calculando…"}</span>}</td>
                  <td>{k ? (r.isento ? <span className="muted">isento</span> : <>{money(k.tax)} <span className="muted">{brl(k.taxRate * 100, 1)}%</span></>) : "—"}</td>
                  <td>{k ? money(k.net) : "—"}</td>
                  <td className={signCls(netYield ?? 0)}>{k ? <>{signedMoney(netYield)} <span className="muted">{pct(netYield! / r.aplicado * 100)}</span></> : "—"}</td>
                  <td>{alloc(k?.net)}</td>
                  <td><Link to={`/operacoes?classe=rf&mov=saida&ativo=${encodeURIComponent(r.id)}`} aria-label={`Resgatar ${r.nome}`}>Resgatar</Link></td>
                </tr>
              );
            })}
              </Fragment>;
            })}</tbody>
          </Table>
          <div className="status">Errou algum dado do título? Estorne a aplicação em <Link to="/operacoes">Operações</Link> e aplique de novo.</div>
        </PortfolioSection>
      )}

      {c.currencyRows.length > 0 && (
        <PortfolioSection storageKey="fx" summary={summary("Moedas", c.currencyRows.length, vFx, ["moeda", "moedas"])}>
          <Table><thead><tr><th>Moeda</th><th>Quantidade</th><th>Cotação</th><th>Valor</th><th>% da carteira</th><th>Hoje</th></tr></thead>
            <tbody>{c.currencyRows.map(r => (
              <tr key={r.c}><td><span className="tk">{r.c}</span></td><td>{moneyC(r.q, r.c)}</td>
                <td>{r.ok ? "R$ " + brl(r.rate!, r.rate! < 0.1 ? 5 : 4) : "—"}</td><td>{money(r.value)}</td><td>{alloc(r.value)}</td>
                <td className={signCls(r.dayChg ?? 0)}>{signedMoney(r.dayChg)}</td></tr>
            ))}</tbody></Table>
          <div className="status">Para comprar ou vender, use a página <Link to="/moedas">Moedas</Link>.</div>
        </PortfolioSection>
      )}

      {c.belongingRows.length > 0 && (
        <PortfolioSection storageKey="bens" summary={<summary><span className="acc-t">Bens</span><span className="acc-s">{c.belongingRows.length} · {money(vBelongings)} · fora dos investimentos</span></summary>}>
          <Table><thead><tr><th>Bem</th><th>Ano</th><th>Código FIPE</th><th>Referência</th><th>Valor FIPE</th></tr></thead>
            <tbody>{c.belongingRows.map(b => (
              <tr key={b.id}><td><span className="tk">{belongingName(b)}</span> <span className="muted">{b.info?.model || ""}</span></td>
                <td>{String(b.info?.modelYear || "")}</td><td>{b.info?.codeFipe || ""}</td><td>{b.last?.month || ""}</td><td>{money(b.value)}</td></tr>
            ))}</tbody></Table>
          <div className="status">Para adicionar ou remover, use a página <Link to="/bens">Bens</Link>.</div>
        </PortfolioSection>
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
function PortfolioSection({ storageKey, summary, children }: { storageKey: string; summary: React.ReactNode; children: React.ReactNode }) {
  const [open, setOpen] = useStoredFlag("acc2_" + storageKey, "0");
  return <Accordion open={open} onOpenChange={setOpen} summary={summary}>{children}</Accordion>;
}
