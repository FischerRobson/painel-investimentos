import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { usePageTitle } from "../../lib/usePageTitle";
import { portfolioStore } from "../../lib/portfolio";
import { useComposition } from "../../lib/useComposition";
import { useComparison } from "../../lib/useComparison";
import { PortfolioSkeleton } from "../../components/Skeletons";
import { investmentsFromLegacyBonds, tradesStore } from "../../lib/trades";
import { moneyC } from "../../lib/exchangeRates";
import { useHistory } from "../../lib/marketData";
import { arrow, brl, money, pct, signCls, signedMoney } from "../../lib/format";
import type { Composition } from "../../lib/composition";
import { fixedIncomeRate } from "../tools/FixedIncomeProjection";
import { PortfolioError } from "../../components/PortfolioError";
import { Allocation, type Category } from "./Allocation";
import { RecentDays } from "./RecentDays";
import { BelongingsSection, CurrencySection, EquitySection, FixedIncomeSection } from "./PortfolioSections";
import { exportBackup, importBackup } from "./backup";
import { Input } from "../../components/Fields";
import { Tile, Tiles } from "../../components/ui/Tiles";
import { PanelHeader } from "../../components/ui/PanelHeader";

// Empty composition so useComparison can be called before the portfolio arrives (rules of hooks); it stays disabled
const EMPTY_COMPOSITION: Composition = { equities: [], cryptoRows: [], fixedIncomeRows: [], currencyRows: [], belongingRows: [], stocksValue: 0, fiisValue: 0, cryptoValue: 0, fixedIncomeValue: 0, currenciesValue: 0, belongingsValue: 0, foreignValue: 0,
  total: 0, netWorth: 0, dayTotal: 0, dayPct: null, div12: 0, fixedIncomeYield: 0, fixedIncomeInvested: 0, isEmpty: true };

export function PortfolioPage() {
  usePageTitle("Carteira");
  const { portfolio, doc, composition, ready, cryptoError, rf, items } = useComposition();
  const history = useHistory();
  // Heat map and 30-day performance only fetch after every asset's value has arrived
  const isEmpty = !composition || composition.isEmpty;
  const comparison = useComparison(composition ?? EMPTY_COMPOSITION, "1mo", ready && !isEmpty, items);
  // The charts get up to 6 s after the values; past that the page shows and they render a skeleton instead
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => setGaveUp(true), 6000);
    return () => clearTimeout(t);
  }, [ready]);

  // Fixed income bonds from before trades become an investment with the same data (once)
  const migrate = doc ? investmentsFromLegacyBonds(doc).length : 0;
  useEffect(() => { if (migrate) tradesStore.migrateBonds(); }, [migrate]);

  if (portfolio.error) return <PortfolioError message={portfolio.error} />;
  // Waits for everything in the numbers (quotes, crypto, fx, rates) and the history: nothing shows half-done
  const chartsReady = isEmpty || gaveUp || !!comparison.d || !!comparison.error;
  if (!doc || !composition || !ready || history.isPending || !chartsReady) return <PortfolioSkeleton />;
  const c = composition;

  return <>
    <PortfolioDashboard composition={c} hasOps={new Set((doc.operacoes ?? []).map(o => o.ativo))} errors={[cryptoError, rf.ratesError]} noRates={!!rf.bonds.length && !rf.rates} ratesError={rf.ratesError}
      history={history.data ?? {}} />
    {!c.isEmpty && <RecentDays d={comparison.d} error={comparison.error} version={comparison.version} />}
    {/* without /api/historico (error) the page treats it as an empty history */}
  </>;
}

function PortfolioDashboard({ composition: c, hasOps, errors, noRates, ratesError, history }: {
  composition: Composition; hasOps: Set<string>; errors: (string | null)[]; noRates: boolean; ratesError: string | null; history: Record<string, unknown>;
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
    void qc.invalidateQueries(); // history, rates and quotes of new assets
  };

  const equityRows = [...c.equities, ...c.cryptoRows].sort((a, b) => (b.value || 0) - (a.value || 0));

  return (
    <div className="panel">
      <PanelHeader title="Minha carteira" description="Salva no servidor: disponível em qualquer dispositivo. Proventos estimados com base no que foi pago nos últimos 12 meses.">
        <div className="w-actions">
          {c.equities.length > 0 && (
            <button onClick={() => navigate("/ativos#" + encodeURIComponent(c.equities.map(w => w.t).join(",")))}>Ver ações e FIIs em Ativos</button>
          )}
          <button disabled={c.isEmpty} onClick={() => void exportBackup(history)}>Exportar backup</button>
          <button onClick={() => file.current?.click()}>Importar backup</button>
          <Input type="file" ref={file} accept=".json,application/json" hidden aria-label="Arquivo de backup"
            onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void importFile(f); }} />
        </div>
      </PanelHeader>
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

      <EquitySection rows={equityRows} hasOps={hasOps} value={vStocks + vFiis + vCrypto} share={share} />
      <FixedIncomeSection rows={c.fixedIncomeRows} value={vRf} share={share} ratesError={ratesError} />
      <CurrencySection rows={c.currencyRows} value={vFx} share={share} />
      <BelongingsSection rows={c.belongingRows} value={vBelongings} />

      <div className="w-add" style={{ marginTop: 16, alignItems: "center" }}>
        <Link className="btn primary" to="/operacoes">Lançar operação</Link>
        <span className="status">Comprar, vender, aplicar ou resgatar: tudo entra como operação, na página <Link to="/operacoes">Operações</Link>. Moedas, na página <Link to="/moedas">Moedas</Link>.</span>
      </div>
    </div>
  );
}
