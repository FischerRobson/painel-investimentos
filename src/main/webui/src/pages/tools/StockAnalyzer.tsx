import { Fragment, useState } from "react";
import { usePreference } from "../../lib/usePreference";
import { apiFetch } from "../../lib/api";
import { big, brl, money } from "../../lib/formato";
import {
  analyzeStock, analyzeFii, classifySector, compareSector, SECTOR_INDICATORS, magicNumber, bazinPrice, grahamPrice,
  type CriterionFormat, type Fundamentals,
} from "../../motor";
import { Input } from "../../components/Fields";
import { ErrorPanel } from "../../components/ui/ErrorPanel";
import { Table } from "../../components/ui/Table";

type ApiItem = { ticker: string; name?: string; sector?: string; industry?: string; price?: number; fund?: (Fundamentals & { kind?: string }) | null; error?: string };
type Analysis = ReturnType<typeof analyzeStock> | ReturnType<typeof analyzeFii>;
type Result = { ticker: string; nome?: string; setor?: string; industria?: string; preco?: number; fund?: Fundamentals | null; erro: string | null; analise: Analysis | null };

const formatCriterion = (v: number | null, f: CriterionFormat) => v == null ? "—" : f === "%" ? brl(v * 100, 1) + "%" : f === "R$" ? "R$ " + big(v) : brl(v, f === "n" ? 0 : 2);
const scoreColor = (n: number | null | undefined) => n == null ? "" : n >= 70 ? "up" : n >= 50 ? "" : "down";

async function runAnalysis(tickers: string): Promise<Result[]> {
  const r = await apiFetch(`/api/data?symbols=${encodeURIComponent(tickers)}&range=1mo`);
  if (!r.ok) throw new Error("Não foi possível consultar os ativos agora.");
  const data: { items: ApiItem[] } = await r.json();
  return data.items.map(it => {
    const f = it.fund;
    const analysis = f ? (f.kind === "fii" ? analyzeFii(f, { nome: it.name }) : analyzeStock(f)) : null;
    return { ticker: it.ticker, nome: it.name, setor: it.sector, industria: it.industry, preco: it.price, fund: f,
      erro: it.error || (f ? null : "sem indicadores no Fundamentus"), analise: analysis };
  }).sort((a, b) => (b.analise?.nota ?? -1) - (a.analise?.nota ?? -1));
}

export function StockAnalyzer() {
  const [analyzerConfig, setAnalyzerConfig] = usePreference<{ tickers?: string }>("analisador", {});
  const [tickers, setTickers] = useState(analyzerConfig.tickers || "PETR4, ITUB4, HGLG11, MXRF11");
  const [res, setRes] = useState<Result[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = tickers.trim();
    if (!t) return;
    setAnalyzerConfig({ tickers: t });
    setLoading(true); setError(null); setRes(null);
    try { setRes(await runAnalysis(t)); }
    catch (x) { setError((x as Error).message || "Falha ao consultar os ativos."); }
    finally { setLoading(false); }
  };

  return <>
    <div className="panel">
      <h2>Analisador de ações e FIIs</h2>
      <div className="hint">Pontuação de 0 a 100 pelos indicadores do Fundamentus, com pesos fixos por critério. Ações: P/L, P/VP, EV/EBITDA, ROE, ROIC, margem, dívida, crescimento e dividend yield. FIIs: DY, P/VP, FFO, liquidez e, nos de tijolo, vacância, cap rate e número de imóveis.
        {" "}Nos FIIs, P/VP e dividend yield têm faixa ideal: muito baixo ou muito alto vira alerta, como ensina o AUVP.
        {" "}<b>É uma leitura dos números, não recomendação de compra ou venda.</b></div>
      <form className="w-add proj-form" onSubmit={send}>
        <label style={{ gridColumn: "1 / -1" }}>Tickers (separados por vírgula, até 30)
          <Input type="text" value={tickers} placeholder="PETR4, ITUB4, HGLG11" onChange={e => setTickers(e.target.value)} /></label>
        <div className="quick"><button type="submit" disabled={loading}>Analisar</button></div>
      </form>
      <div className="status">Dados do Fundamentus: o site usa 0 quando não tem o número, então esse critério fica de fora da nota e a cobertura cai.</div>
    </div>
    {loading ? <div className="status">Consultando os indicadores…</div>
      : error ? <ErrorPanel>{error}</ErrorPanel>
      : res && <AnalysisResults results={res} />}
  </>;
}

function AnalysisResults({ results: res }: { results: Result[] }) {
  // Comparação dentro do setor (AUVP, Módulo 4.1): só faz sentido entre concorrentes
  const stocks = res.filter(x => x.analise?.kind === "acao");
  // "Energia" no Yahoo junta petróleo e elétricas, que não são concorrentes: nesse caso o grupo é a indústria
  const groupOf = (x: Result) => {
    if (!x.setor || !/^energia$/i.test(x.setor.trim()) || !x.industria) return x.setor;
    return /petr|g[aá]s|combust/i.test(x.industria) ? "Energia · petróleo e gás" : /el[eé]tric/i.test(x.industria) ? "Energia · energia elétrica" : `Energia · ${x.industria}`;
  };
  const groups = compareSector(stocks.map(x => ({ ticker: x.ticker, setor: groupOf(x), fund: x.fund })));
  const formatIndicator = (v: unknown, f: string) => v == null || v === 0 ? "—" : f === "%" ? brl(Number(v) * 100, 1) + "%" : brl(Number(v), 2);

  return <>
    <Table>
      <thead><tr><th>Ativo</th><th>Tipo</th><th>Nota</th><th>Faixa</th><th>Cobertura</th></tr></thead>
      <tbody>{res.map(x => {
        const a = x.analise;
        return (
          <tr key={x.ticker}><td><b>{x.ticker}</b><div className="muted">{x.nome || ""}</div></td>
            <td>{a ? <>{a.tipo}{a.kind === "fii" && a.segmento && <div className="muted">{a.segmento}</div>}</> : "—"}</td>
            <td><b className={scoreColor(a?.nota)}>{a?.nota ?? "—"}</b></td>
            <td>{a ? a.faixa : x.erro || "sem dados"}</td>
            <td>{a ? Math.round(a.cobertura * 100) + "%" : "—"}</td></tr>
        );
      })}</tbody>
    </Table>
    {groups.length ? groups.map(g => (
      <div key={g.setor} className="panel"><h3>Comparação no setor: {g.setor}</h3>
        <div className="hint">O AUVP compara sempre dentro do mesmo setor. Em destaque, o melhor valor de cada indicador entre as empresas que você analisou.</div>
        <Table>
          <thead><tr><th>Ativo</th>{SECTOR_INDICATORS.map(i => <th key={i.id}>{i.nome}</th>)}</tr></thead>
          <tbody>{g.tickers.map(t => {
            const f = res.find(x => x.ticker === t)!.fund!;
            return <tr key={t}><td><b>{t}</b></td>{SECTOR_INDICATORS.map(i => {
              const best = g.melhores[i.id]?.includes(t);
              return <td key={i.id} className={best ? "up" : ""}>{best ? <b>{formatIndicator(f[i.campo], i.fmt)}</b> : formatIndicator(f[i.campo], i.fmt)}</td>;
            })}</tr>;
          })}</tbody>
        </Table>
      </div>
    )) : stocks.length ? <div className="status">Para comparar no setor, como o AUVP recomenda, inclua concorrentes do mesmo setor (por exemplo, BBAS3, ITUB4 e BBDC4).</div> : null}
    {res.map(x => <AnalysisCard key={x.ticker} analyzed={x} single={res.length === 1} />)}
  </>;
}

function AnalysisCard({ analyzed: x, single }: { analyzed: Result; single: boolean }) {
  const a = x.analise;
  if (!a) return <div className="panel"><b>{x.ticker}</b><div className="hint">{x.erro || "Sem dados para pontuar."}</div></div>;
  // Referências do AUVP (Módulos 4.1 e 4.2): não entram na nota, porque dependem da tese de cada investidor
  const rel = (m: number) => `${brl(Math.abs(m) * 100, 0)}% ${m >= 0 ? "acima" : "abaixo"} do preço atual`;
  const extras: { cls?: string; conteudo: React.ReactNode }[] = [];
  const price = x.preco ?? 0, fund = x.fund ?? {};
  if (a.kind === "acao") {
    const set = classifySector(x.setor, x.industria);
    if (set.texto) extras.push({ cls: set.tipo === "perene" ? "up" : set.tipo === "ciclico" ? "down" : "", conteudo: set.texto });
    const g = grahamPrice(price, fund.pl ?? 0, fund.pvp ?? 0);
    if (g) extras.push({ conteudo: <>Preço justo de Graham, √(22,5 × LPA × VPA): <b>R$ {brl(g.justo)}</b>, {rel(g.margem)}.</> });
    const b = bazinPrice(price, fund.dy ?? 0);
    if (b) extras.push({ conteudo: <>Preço-teto de Bazin (dividendo mínimo de 6%): <b>R$ {brl(b.teto)}</b>, {rel(b.margem)}.</> });
  } else {
    const m = magicNumber(fund.dy ?? 0, price);
    if (m) extras.push({ conteudo: <>Número mágico: <b>{m.cotas} cotas</b> (cerca de {money(m.investimento)}) para que os dividendos de um mês comprem uma cota nova.</> });
  }
  const segment = a.kind === "fii" ? a.segmento : null;
  return (
    <details className="panel ana-card" open={single}>
      <summary><b>{x.ticker}</b> · {x.nome || ""} <span className="muted">{x.preco != null ? "R$ " + brl(x.preco) : ""}</span>
        <span className="ana-nota">{a.nota ?? "—"}</span></summary>
      <div className="ana-bar"><span style={{ width: (a.nota ?? 0) + "%" }} /></div>
      <div className="hint">{a.tipo}{segment ? " · " + segment : ""}{x.setor && a.kind === "acao" ? " · " + x.setor : ""} · cobertura {Math.round(a.cobertura * 100)}%{a.cobertura < 0.6 ? " (poucos dados para uma nota firme)" : ""}</div>
      {extras.length > 0 && <ul className="ana-extras">{extras.map((e, i) => <li key={i} className={e.cls || undefined}>{e.conteudo}</li>)}</ul>}
      {a.alertas.length > 0 && <ul className="ana-alertas">{a.alertas.map((t, i) => <li key={i}>{t}</li>)}</ul>}
      <Table>
        <thead><tr><th>Critério</th><th>Valor</th><th>Nota</th><th>Peso</th></tr></thead>
        <tbody>{a.criterios.map(c => <Fragment key={c.id}><tr><td>{c.nome}</td><td>{formatCriterion(c.valor, c.fmt)}</td><td>{c.nota ?? "sem dado"}</td><td>{c.peso}</td></tr></Fragment>)}</tbody>
      </Table>
    </details>
  );
}
