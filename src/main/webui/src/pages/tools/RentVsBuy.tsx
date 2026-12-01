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

type Config = { [K in keyof HousingConfig]?: HousingConfig[K] | null };

export function RentVsBuy() {
  const rf = useFixedIncome();
  const [saved, setCfg] = usePortfolioPreference<Config>("moradia", {});
  if (rf.erroCarteira) return <PortfolioError message={rf.erroCarteira} />;
  if (!saved) return null;

  const ipca = rf.atuais ? +rf.atuais.ipca.toFixed(2) : 4.5;
  const def: HousingConfig = {
    valor: 500_000, entrada: 100_000, custosCompra: 5, juros: 11.5, prazo: 360, sistema: "sac", seguros: 100, tarifas: 0,
    manutencao: 1, aluguel: 2500, reajuste: ipca, valorizacao: ipca, rendimento: +nominalFromReal(DEFAULT_REAL_RATE, ipca).toFixed(2), anos: 30,
  };
  const c = { ...def };
  for (const k of Object.keys(def) as (keyof HousingConfig)[]) if (saved[k] != null) (c as Record<string, unknown>)[k] = saved[k];
  c.prazo = Math.min(420, c.prazo); c.anos = Math.min(50, c.anos);
  const s = simulateHousing(c);
  const field = (n: keyof HousingConfig) => (v: number | null) => setCfg({ [n]: v });
  const today = new Date(); today.setDate(1);
  const tx = (m: number) => { const d = new Date(today); d.setMonth(d.getMonth() + m); return d.getTime(); };
  const milestones = [...new Set([1, 5, 10, 15, 20, 25, 30, 40, 50].filter(a => a < c.anos).concat(c.anos))];

  return (
    <div className="panel">
      <h2>Alugar × Financiar</h2>
      <div className="hint">Os dois gastam o mesmo por mês. Quem aluga começa investindo a entrada e os custos da compra, e em cada mês quem paga menos investe a diferença. Os valores iniciais são só um exemplo: use os da sua proposta.</div>
      <form className="w-add proj-form" onSubmit={e => e.preventDefault()}>
        <NumberField label="Valor do imóvel (R$)" min="0" step="10000" value={c.valor} onValue={field("valor")} />
        <NumberField label="Entrada (R$)" min="0" step="5000" value={c.entrada} onValue={field("entrada")} />
        <NumberField label="ITBI e cartório (% do imóvel)" min="0" step="0.5" value={c.custosCompra} onValue={field("custosCompra")} />
        <NumberField label="Juros do financiamento (% a.a.)" min="0" step="0.1" value={c.juros} onValue={field("juros")} />
        <NumberField label="Prazo do financiamento (meses)" min="1" max="420" step="12" value={c.prazo} onValue={field("prazo")} />
        <label>Tabela<Select value={c.sistema} onChange={e => setCfg({ sistema: e.target.value as HousingConfig["sistema"] })}>
          <option value="sac">SAC (prestação cai)</option><option value="price">Price (prestação fixa)</option></Select></label>
        <NumberField label="Seguros e taxa mensal (R$)" min="0" step="10" value={c.seguros} onValue={field("seguros")} />
        <NumberField label="Tarifas do banco na contratação (R$)" min="0" step="100" value={c.tarifas} onValue={field("tarifas")} />
        <NumberField label="Aluguel de um imóvel igual (R$/mês)" min="0" step="100" value={c.aluguel} onValue={field("aluguel")} />
        <NumberField label="Reajuste do aluguel (% a.a.)" step="0.1" value={c.reajuste} onValue={field("reajuste")} />
        <NumberField label="Valorização do imóvel (% a.a.)" step="0.1" value={c.valorizacao} onValue={field("valorizacao")} />
        <NumberField label="Manutenção só do dono (% do imóvel ao ano)" min="0" step="0.1" value={c.manutencao} onValue={field("manutencao")} />
        <NumberField label="Rendimento dos investimentos (% a.a., antes do IR)" min="0" step="0.1" value={c.rendimento} onValue={field("rendimento")} />
        <NumberField label="Comparar depois de (anos)" min="1" max="50" step="1" value={c.anos} onValue={field("anos")} />
      </form>
      <div className="hint">Padrões: reajuste e valorização = IPCA dos últimos 12 meses; rendimento = {DEFAULT_REAL_RATE}% acima desse IPCA, uma premissa de longo prazo (o resultado depende muito dela). Condomínio e IPTU ficam de fora, supondo que o inquilino também os paga.</div>
      {!s && <div className="status down">Confira os valores: a entrada não pode passar do valor do imóvel.</div>}
      {s && <>
        <div className={"status " + (s.vencedor === "empate" ? "muted" : "up")} style={{ margin: "12px 0" }}>
          {s.vencedor === "empate" ? `Em ${c.anos} anos os dois terminam iguais.`
            : `Em ${c.anos} anos, ${s.vencedor === "comprar" ? "comprar" : "alugar e investir"} deixa você com ${money(Math.abs(s.fim.buy - s.fim.rentAndInvest))} a mais (${money(Math.abs(s.fim.buy - s.fim.rentAndInvest) / Math.pow(1 + ipca / 100, c.anos))} em reais de hoje, com o IPCA atual).`}
          {s.vencedor === "comprar" && s.virada != null && s.virada > 1 && ` Comprar passa à frente depois de ${formatTerm(s.virada)}.`}
        </div>
        <Tiles>
          <Tile label="Aluguel ÷ valor do imóvel" value={<>{brl(s.razaoAluguel * 100, 2)}% ao mês</>} detail={s.razaoAluguel < RENT_RULE ? "abaixo de 0,5%: pela regra do AUVP, o aluguel está barato" : "0,5% ou mais: pela regra do AUVP, o aluguel não está barato"} />
          <Tile label="Aluguel de equilíbrio" value={s.equilibrio != null ? money(s.equilibrio) : "—"} detail={s.equilibrio != null ? "abaixo disso, alugar ganha com estas premissas" : "nenhum aluguel até 5% do imóvel por mês muda o resultado"} />
          <Tile label="CET do financiamento" value={s.cet != null ? brl(s.cet, 2) + "% a.a." : "—"} detail={<>juros, seguros e tarifas ({brl(c.juros, 2)}% só de juros)</>} />
          <Tile label="Primeira prestação" value={s.tabela.length ? money(s.tabela[0].payment + c.seguros) : "—"} detail={s.tabela.length ? `última ${money(s.tabela[s.tabela.length - 1].payment + c.seguros)} · juros no total ${money(s.totalJuros)}` : "sem financiamento"} />
        </Tiles>
        <Legend items={[["Comprar: imóvel − dívida + investimentos", "var(--s1)"], ["Alugar e investir", "var(--s2)"]]} />
        <ChartBox label="Patrimônio comprando e alugando" deps={[JSON.stringify(c)]} config={canvas => lineChartConfig(canvas, [
            { label: "Comprar", color: css("--s1"), data: s.pontos.map(p => ({ x: tx(p.m), y: p.buy })) },
            { label: "Alugar", color: css("--s2"), data: s.pontos.map(p => ({ x: tx(p.m), y: p.rentAndInvest })) },
          ], { fmtY: v => "R$ " + big(v), fmtTip: v => money(v), height: 230, fill: false })} />
        <Table>
          <thead><tr><th>Prazo</th><th>Imóvel</th><th>Dívida</th><th>Patrimônio comprando</th><th>Patrimônio alugando</th></tr></thead>
          <tbody>{milestones.map(a => { const x = s.pontos[Math.round(a * 12)]; return x && (
            <tr key={a}><td>{a} ano{a > 1 ? "s" : ""}</td><td>{money(x.propertyValue)}</td><td>{money(x.outstandingBalance)}</td><td><b>{money(x.buy)}</b></td><td><b>{money(x.rentAndInvest)}</b></td></tr>
          ); })}</tbody>
        </Table>
        <div className="status">Estimativa com taxas constantes. Não entram a correção do saldo devedor (TR ou IPCA), FGTS, amortização antecipada, nem corretagem e IR na venda do imóvel. Investimentos já líquidos de IR.
          {" "}A decisão também depende de prazo, localização e do quanto você quer ter a casa própria.</div>
      </>}
    </div>
  );
}
