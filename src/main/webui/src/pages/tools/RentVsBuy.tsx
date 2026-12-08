import { useFixedIncome, formatTerm } from "../../lib/marketData";
import { usePortfolioPreference } from "../../lib/usePreference";
import { big, brl, money } from "../../lib/format";
import { nominalFromReal, RENT_RULE, simulateHousing, type HousingConfig } from "../../engine";
import { lineChartConfig, css } from "../../lib/charts";
import { Legend, NumberField, Select } from "../../components/Fields";
import { PortfolioError } from "../../components/PortfolioError";
import { ChartBox } from "../../components/ui/ChartBox";
import { Table } from "../../components/ui/Table";
import { Tile, Tiles } from "../../components/ui/Tiles";

// Rendimento padrão de longo prazo: o CDI de hoje não vale por 30 anos
const DEFAULT_REAL_RATE = 5;

type Config = {
  valor?: number | null; entrada?: number | null; custosCompra?: number | null; juros?: number | null; prazo?: number | null;
  sistema?: HousingConfig["amortizationSystem"] | null; seguros?: number | null; tarifas?: number | null; manutencao?: number | null;
  aluguel?: number | null; reajuste?: number | null; valorizacao?: number | null; rendimento?: number | null; anos?: number | null;
};
const STORED_KEY: Record<keyof HousingConfig, keyof Config> = {
  propertyValue: "valor", downPayment: "entrada", purchaseCosts: "custosCompra", interestRate: "juros", termMonths: "prazo",
  amortizationSystem: "sistema", insurance: "seguros", fees: "tarifas", maintenance: "manutencao", rent: "aluguel",
  rentIncrease: "reajuste", appreciation: "valorizacao", investmentReturn: "rendimento", years: "anos",
};

export function RentVsBuy() {
  const rf = useFixedIncome();
  const [saved, setCfg] = usePortfolioPreference<Config>("moradia", {});
  if (rf.portfolioError) return <PortfolioError message={rf.portfolioError} />;
  if (!saved) return null;

  const ipca = rf.current ? +rf.current.ipca.toFixed(2) : 4.5;
  const def: HousingConfig = {
    propertyValue: 500_000, downPayment: 100_000, purchaseCosts: 5, interestRate: 11.5, termMonths: 360, amortizationSystem: "sac", insurance: 100, fees: 0,
    maintenance: 1, rent: 2500, rentIncrease: ipca, appreciation: ipca, investmentReturn: +nominalFromReal(DEFAULT_REAL_RATE, ipca).toFixed(2), years: 30,
  };
  const c = { ...def };
  for (const k of Object.keys(def) as (keyof HousingConfig)[]) {
    const v = saved[STORED_KEY[k]];
    if (v != null) (c as Record<string, unknown>)[k] = v;
  }
  c.termMonths = Math.min(420, c.termMonths); c.years = Math.min(50, c.years);
  const s = simulateHousing(c);
  const field = (n: keyof Config) => (v: number | null) => setCfg({ [n]: v });
  const today = new Date(); today.setDate(1);
  const tx = (m: number) => { const d = new Date(today); d.setMonth(d.getMonth() + m); return d.getTime(); };
  const milestones = [...new Set([1, 5, 10, 15, 20, 25, 30, 40, 50].filter(a => a < c.years).concat(c.years))];

  return (
    <div className="panel">
      <h2>Alugar × Financiar</h2>
      <div className="hint">Os dois gastam o mesmo por mês. Quem aluga começa investindo a entrada e os custos da compra, e em cada mês quem paga menos investe a diferença. Os valores iniciais são só um exemplo: use os da sua proposta.</div>
      <form className="w-add proj-form" onSubmit={e => e.preventDefault()}>
        <NumberField label="Valor do imóvel (R$)" min="0" step="10000" value={c.propertyValue} onValue={field("valor")} />
        <NumberField label="Entrada (R$)" min="0" step="5000" value={c.downPayment} onValue={field("entrada")} />
        <NumberField label="ITBI e cartório (% do imóvel)" min="0" step="0.5" value={c.purchaseCosts} onValue={field("custosCompra")} />
        <NumberField label="Juros do financiamento (% a.a.)" min="0" step="0.1" value={c.interestRate} onValue={field("juros")} />
        <NumberField label="Prazo do financiamento (meses)" min="1" max="420" step="12" value={c.termMonths} onValue={field("prazo")} />
        <label>Tabela<Select value={c.amortizationSystem} onChange={e => setCfg({ sistema: e.target.value as HousingConfig["amortizationSystem"] })}>
          <option value="sac">SAC (prestação cai)</option><option value="price">Price (prestação fixa)</option></Select></label>
        <NumberField label="Seguros e taxa mensal (R$)" min="0" step="10" value={c.insurance} onValue={field("seguros")} />
        <NumberField label="Tarifas do banco na contratação (R$)" min="0" step="100" value={c.fees} onValue={field("tarifas")} />
        <NumberField label="Aluguel de um imóvel igual (R$/mês)" min="0" step="100" value={c.rent} onValue={field("aluguel")} />
        <NumberField label="Reajuste do aluguel (% a.a.)" step="0.1" value={c.rentIncrease} onValue={field("reajuste")} />
        <NumberField label="Valorização do imóvel (% a.a.)" step="0.1" value={c.appreciation} onValue={field("valorizacao")} />
        <NumberField label="Manutenção só do dono (% do imóvel ao ano)" min="0" step="0.1" value={c.maintenance} onValue={field("manutencao")} />
        <NumberField label="Rendimento dos investimentos (% a.a., antes do IR)" min="0" step="0.1" value={c.investmentReturn} onValue={field("rendimento")} />
        <NumberField label="Comparar depois de (anos)" min="1" max="50" step="1" value={c.years} onValue={field("anos")} />
      </form>
      <div className="hint">Padrões: reajuste e valorização = IPCA dos últimos 12 meses; rendimento = {DEFAULT_REAL_RATE}% acima desse IPCA, uma premissa de longo prazo (o resultado depende muito dela). Condomínio e IPTU ficam de fora, supondo que o inquilino também os paga.</div>
      {!s && <div className="status down">Confira os valores: a entrada não pode passar do valor do imóvel.</div>}
      {s && <>
        <div className={"status " + (s.winner === "empate" ? "muted" : "up")} style={{ margin: "12px 0" }}>
          {s.winner === "empate" ? `Em ${c.years} anos os dois terminam iguais.`
            : `Em ${c.years} anos, ${s.winner === "comprar" ? "comprar" : "alugar e investir"} deixa você com ${money(Math.abs(s.end.buy - s.end.rentAndInvest))} a mais (${money(Math.abs(s.end.buy - s.end.rentAndInvest) / Math.pow(1 + ipca / 100, c.years))} em reais de hoje, com o IPCA atual).`}
          {s.winner === "comprar" && s.turnover != null && s.turnover > 1 && ` Comprar passa à frente depois de ${formatTerm(s.turnover)}.`}
        </div>
        <Tiles>
          <Tile label="Aluguel ÷ valor do imóvel" value={<>{brl(s.rentRatio * 100, 2)}% ao mês</>} detail={s.rentRatio < RENT_RULE ? "abaixo de 0,5%: pela regra do AUVP, o aluguel está barato" : "0,5% ou mais: pela regra do AUVP, o aluguel não está barato"} />
          <Tile label="Aluguel de equilíbrio" value={s.breakEvenRent != null ? money(s.breakEvenRent) : "—"} detail={s.breakEvenRent != null ? "abaixo disso, alugar ganha com estas premissas" : "nenhum aluguel até 5% do imóvel por mês muda o resultado"} />
          <Tile label="CET do financiamento" value={s.cet != null ? brl(s.cet, 2) + "% a.a." : "—"} detail={<>juros, seguros e tarifas ({brl(c.interestRate, 2)}% só de juros)</>} />
          <Tile label="Primeira prestação" value={s.table.length ? money(s.table[0].payment + c.insurance) : "—"} detail={s.table.length ? `última ${money(s.table[s.table.length - 1].payment + c.insurance)} · juros no total ${money(s.totalInterest)}` : "sem financiamento"} />
        </Tiles>
        <Legend items={[["Comprar: imóvel − dívida + investimentos", "var(--s1)"], ["Alugar e investir", "var(--s2)"]]} />
        <ChartBox label="Patrimônio comprando e alugando" deps={[JSON.stringify(c)]} config={canvas => lineChartConfig(canvas, [
            { label: "Comprar", color: css("--s1"), data: s.points.map(p => ({ x: tx(p.m), y: p.buy })) },
            { label: "Alugar", color: css("--s2"), data: s.points.map(p => ({ x: tx(p.m), y: p.rentAndInvest })) },
          ], { fmtY: v => "R$ " + big(v), fmtTip: v => money(v), height: 230, fill: false })} />
        <Table>
          <thead><tr><th>Prazo</th><th>Imóvel</th><th>Dívida</th><th>Patrimônio comprando</th><th>Patrimônio alugando</th></tr></thead>
          <tbody>{milestones.map(a => { const x = s.points[Math.round(a * 12)]; return x && (
            <tr key={a}><td>{a} ano{a > 1 ? "s" : ""}</td><td>{money(x.propertyValue)}</td><td>{money(x.outstandingBalance)}</td><td><b>{money(x.buy)}</b></td><td><b>{money(x.rentAndInvest)}</b></td></tr>
          ); })}</tbody>
        </Table>
        <div className="status">Estimativa com taxas constantes. Não entram a correção do saldo devedor (TR ou IPCA), FGTS, amortização antecipada, nem corretagem e IR na venda do imóvel. Investimentos já líquidos de IR.
          {" "}A decisão também depende de prazo, localização e do quanto você quer ter a casa própria.</div>
      </>}
    </div>
  );
}
