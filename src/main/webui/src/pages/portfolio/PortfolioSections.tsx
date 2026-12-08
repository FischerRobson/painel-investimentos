import { Fragment, type ReactNode } from "react";
import { Link } from "react-router";
import { moneyC } from "../../lib/exchangeRates";
import { belongingName } from "../../lib/belongings";
import { isoBR } from "../../lib/marketData";
import { brl, money, pct, signCls, signedMoney } from "../../lib/format";
import { useStoredFlag } from "../../lib/useStoredFlag";
import type { BelongingRow, CurrencyRow, EquityRow, FixedIncomeRow } from "../../lib/composition";
import { fixedIncomeRate } from "../tools/FixedIncomeProjection";
import { Table } from "../../components/ui/Table";
import { Accordion } from "../../components/ui/Accordion";

type Share = (v: number | null) => number;

function AllocationShare({ value, share }: { value: number | null | undefined; share: Share }) {
  const percent = share(value ?? null);
  return <div className="alloc">{value ? brl(percent, 1) + "%" : "—"}<div className="track"><div className="fill" style={{ width: `${percent}%` }} /></div></div>;
}

function SectionSummary({ title, count, value, percent, nouns: [one, many] = ["ativo", "ativos"] }: { title: string; count: number; value: number; percent: number; nouns?: [string, string] }) {
  return <summary><span className="acc-t">{title}</span><span className="acc-s">{count} {count === 1 ? one : many} · {money(value)} · {brl(percent, 1)}%</span></summary>;
}

// Collapsible section, closed by default; what you open is remembered (acc2_rv, acc2_rf, acc2_fx, acc2_bens). The old keys
// (acc_*) are ignored: the browser stored them as "open" without a click back when that was the default.
function PortfolioSection({ storageKey, summary, children }: { storageKey: string; summary: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useStoredFlag("acc2_" + storageKey, "0");
  return <Accordion open={open} onOpenChange={setOpen} summary={summary}>{children}</Accordion>;
}

export function EquitySection({ rows, hasOps, value, share }: { rows: EquityRow[]; hasOps: Set<string>; value: number; share: Share }) {
  if (!rows.length) return null;
  return (
    <PortfolioSection storageKey="rv" summary={<SectionSummary title="Ações, FIIs e cripto" count={rows.length} value={value} percent={share(value)} />}>
      <Table>
        <thead><tr><th>Ativo</th><th>Quantidade</th><th>Preço</th><th>Valor</th><th>% da carteira</th><th>Hoje</th><th>Proventos 12m</th><th>Por mês</th></tr></thead>
        <tbody>{rows.map(r => (
          <tr key={r.kind + r.t}>
            <td><span className="tk">{r.t}</span> <span className="muted">{r.label}</span></td>
            <td>{hasOps.has(r.t)
              ? <Link to={`/operacoes?classe=${r.kind === "cr" ? "cripto" : "rv"}&mov=saida&ativo=${encodeURIComponent(r.t)}`} title="A quantidade vem das operações: abre a venda deste ativo">{brl(r.q, r.q % 1 ? 4 : 0)}</Link>
              : <>{brl(r.q, r.q % 1 ? 4 : 0)} <Link to="/operacoes" className="muted" title="Este ativo ainda não tem operações">sem histórico</Link></>}</td>
            <td>{r.price != null ? moneyC(r.price, r.cur || "BRL") : <span className="muted">{r.err ? "não encontrado" : "carregando…"}</span>}</td>
            <td>{money(r.value)}</td>
            <td><AllocationShare value={r.value} share={share} /></td>
            <td className={signCls(r.dayChg ?? 0)} title={r.kind === "cr" ? "Variação em 24 horas" : undefined}>
              {signedMoney(r.dayChg)}{r.kind === "cr" && r.dayChg != null && <> <span className="muted">24h</span></>}</td>
            <td>{r.div12 ? money(r.div12) : "—"}</td>
            <td>{r.div12 ? money(r.div12 / 12) : "—"}</td>
          </tr>
        ))}</tbody>
      </Table>
      <div className="status">Para mudar a quantidade, lance uma compra ou venda em <Link to="/operacoes">Operações</Link>.</div>
    </PortfolioSection>
  );
}

export function FixedIncomeSection({ rows, value, share, ratesError }: { rows: FixedIncomeRow[]; value: number; share: Share; ratesError: string | null }) {
  if (!rows.length) return null;
  const sorted = [...rows].sort((a, b) => (b.calc?.net || 0) - (a.calc?.net || 0));
  // Daily liquidity apart from what only pays at maturity, like the bank's app
  const groups = [
    { id: "liq", name: "Liquidez diária", rows: sorted.filter(r => r.liquidezDiaria) },
    { id: "venc", name: "Só no vencimento", rows: sorted.filter(r => !r.liquidezDiaria) },
  ].filter(g => g.rows.length);
  return (
    <PortfolioSection storageKey="rf" summary={<SectionSummary title="Renda fixa" count={rows.length} value={value} percent={share(value)} nouns={["título", "títulos"]} />}>
      <Table>
        <thead><tr><th>Título</th><th>Rentabilidade</th><th>Aplicado</th><th>Aplicação</th><th>Vencimento</th><th>Valor bruto</th><th>IR</th><th>Valor líquido</th><th>Rendimento líq.</th><th>% da carteira</th><th></th></tr></thead>
        <tbody>{groups.map(g => {
          const net = g.rows.reduce((t, r) => t + (r.calc?.net ?? 0), 0);
          const netYield = g.rows.reduce((t, r) => t + (r.calc ? r.calc.net - r.aplicado : 0), 0);
          return <Fragment key={g.id}>
            <tr className="grupo">
              <th scope="rowgroup" colSpan={7}>{g.name} <span className="muted">{g.rows.length} {g.rows.length === 1 ? "título" : "títulos"}</span></th>
              <th>{money(net)}</th><th className={signCls(netYield)}>{signedMoney(netYield)}</th><th><AllocationShare value={net} share={share} /></th><th></th>
            </tr>
            {g.rows.map(r => {
              const k = r.calc, rowYield = k ? k.net - r.aplicado : null;
              return (
                <tr key={r.id}>
                  <td><span className="tk">{r.nome}</span> <span className="muted">{r.tipo}</span>{r.liquidezDiaria && <> <span className="badge">Liquidez diária</span></>}</td>
                  <td>{fixedIncomeRate(r)}</td>
                  <td>{money(r.aplicado)}</td>
                  <td>{isoBR(r.data)}</td>
                  <td>{r.venc ? <>{isoBR(r.venc)}{k?.matured && <> <span className="muted">(venceu)</span></>}</> : "—"}</td>
                  <td>{k ? money(k.gross) : <span className="muted">{ratesError ? "sem taxas" : "calculando…"}</span>}</td>
                  <td>{k ? (r.isento ? <span className="muted">isento</span> : <>{money(k.tax)} <span className="muted">{brl(k.taxRate * 100, 1)}%</span></>) : "—"}</td>
                  <td>{k ? money(k.net) : "—"}</td>
                  <td className={signCls(rowYield ?? 0)}>{k ? <>{signedMoney(rowYield)} <span className="muted">{pct(rowYield! / r.aplicado * 100)}</span></> : "—"}</td>
                  <td><AllocationShare value={k?.net} share={share} /></td>
                  <td><Link to={`/operacoes?classe=rf&mov=saida&ativo=${encodeURIComponent(r.id)}`} aria-label={`Resgatar ${r.nome}`}>Resgatar</Link></td>
                </tr>
              );
            })}
          </Fragment>;
        })}</tbody>
      </Table>
      <div className="status">Errou algum dado do título? Estorne a aplicação em <Link to="/operacoes">Operações</Link> e aplique de novo.</div>
    </PortfolioSection>
  );
}

export function CurrencySection({ rows, value, share }: { rows: CurrencyRow[]; value: number; share: Share }) {
  if (!rows.length) return null;
  return (
    <PortfolioSection storageKey="fx" summary={<SectionSummary title="Moedas" count={rows.length} value={value} percent={share(value)} nouns={["moeda", "moedas"]} />}>
      <Table><thead><tr><th>Moeda</th><th>Quantidade</th><th>Cotação</th><th>Valor</th><th>% da carteira</th><th>Hoje</th></tr></thead>
        <tbody>{rows.map(r => (
          <tr key={r.c}><td><span className="tk">{r.c}</span></td><td>{moneyC(r.q, r.c)}</td>
            <td>{r.ok ? "R$ " + brl(r.rate!, r.rate! < 0.1 ? 5 : 4) : "—"}</td><td>{money(r.value)}</td><td><AllocationShare value={r.value} share={share} /></td>
            <td className={signCls(r.dayChg ?? 0)}>{signedMoney(r.dayChg)}</td></tr>
        ))}</tbody></Table>
      <div className="status">Para comprar ou vender, use a página <Link to="/moedas">Moedas</Link>.</div>
    </PortfolioSection>
  );
}

export function BelongingsSection({ rows, value }: { rows: BelongingRow[]; value: number }) {
  if (!rows.length) return null;
  return (
    <PortfolioSection storageKey="bens" summary={<summary><span className="acc-t">Bens</span><span className="acc-s">{rows.length} · {money(value)} · fora dos investimentos</span></summary>}>
      <Table><thead><tr><th>Bem</th><th>Ano</th><th>Código FIPE</th><th>Referência</th><th>Valor FIPE</th></tr></thead>
        <tbody>{rows.map(b => (
          <tr key={b.id}><td><span className="tk">{belongingName(b)}</span> <span className="muted">{b.info?.model || ""}</span></td>
            <td>{String(b.info?.modelYear || "")}</td><td>{b.info?.codeFipe || ""}</td><td>{b.last?.month || ""}</td><td>{money(b.value)}</td></tr>
        ))}</tbody></Table>
      <div className="status">Para adicionar ou remover, use a página <Link to="/bens">Bens</Link>.</div>
    </PortfolioSection>
  );
}
