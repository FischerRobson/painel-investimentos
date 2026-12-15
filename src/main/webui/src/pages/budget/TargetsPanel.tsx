import { useState } from "react";
import type { ChartConfiguration } from "chart.js";
import { big, brl, money } from "../../lib/format";
import { css, tooltipOpts } from "../../lib/charts";
import { monthTitle, type AreaValue, type Notice, type Reference } from "../../lib/budget";
import { ChartCanvas } from "../../components/ChartCanvas";
import { Input } from "../../components/Fields";

export function SpendingAlerts({ warnings }: { warnings: Notice[] }) {
  if (!warnings.length) return null;
  return (
    <div className="panel">
      <h2>Avisos do mês</h2>
      <div className="b-avisos" role="status">{warnings.map(a => <div key={a.area} className={"b-aviso " + a.level}>{a.text}</div>)}</div>
    </div>
  );
}

type TargetsPanelProps = {
  areas: AreaValue[];
  reference: Reference;
  month: string;
  onSaveIncome: (v: number) => void;
  onEditIncome: () => void;
  contributionsDetail: React.ReactNode;
};

export function TargetsPanel({ areas, reference: ref, month, onSaveIncome, onEditIncome, contributionsDetail }: TargetsPanelProps) {
  return (
    <div className="panel">
      <h2>Meta × realizado</h2>
      <div className="hint">{ref.income ? "Cada ponta da estrela é uma área. A linha tracejada é a meta (100%); a área azul é o realizado. Pontas vermelhas passaram da meta." : "As metas são uma porcentagem da renda. Informe a sua renda para ver os valores em reais e o gráfico."}</div>
      <ReferenceNotice reference={ref} month={month} onSave={onSaveIncome} onEdit={onEditIncome} />
      <div className={"b-meta" + (ref.income ? "" : " solo")}>
        {ref.income > 0 && <div>
          <div className="legend"><span><i className="dash" />Meta</span><span><i style={{ background: "var(--s1)" }} />Realizado</span></div>
          <div className="b-radar">
            <ChartCanvas label={"Meta e realizado por área: " + areas.map(v => `${v.area.name} ${money(v.spent)} de ${money(v.goal)}`).join("; ")}
              deps={[JSON.stringify(areas.map(v => [v.goal, v.spent]))]} config={() => radarChartConfig(areas)} />
          </div>
        </div>}
        <div className="b-areas">{areas.map(v => <AreaBar key={v.area.id} areaValue={v} reference={ref} detail={v.area.automatic ? contributionsDetail : null} />)}</div>
      </div>
    </div>
  );
}

function ReferenceNotice({ reference: ref, month, onSave, onEdit }: { reference: Reference; month: string; onSave: (v: number) => void; onEdit: () => void }) {
  const [income, setIncome] = useState("");
  const m = <strong>{monthTitle(month)}</strong>;
  if (ref.source === "setting") return (
    <div className="b-ref">Nenhuma entrada em {m}. As metas usam a sua renda de referência de <strong>{money(ref.income)}</strong>. <button type="button" className="link" onClick={onEdit}>Alterar</button></div>
  );
  if (ref.source === "history") return (
    <div className="b-ref">Nenhuma entrada em {m}. As metas usam a renda de <strong>{monthTitle(ref.month!)}</strong> ({money(ref.income)}). <button type="button" className="link" onClick={onEdit}>Definir uma renda fixa de referência</button></div>
  );
  if (ref.source) return null;
  return (
    <form className="b-ref b-ref-form" onSubmit={e => { e.preventDefault(); const v = Math.round(Number(income) * 100) / 100; if (v > 0) onSave(v); }}>
      <div><strong>Qual é a sua renda mensal líquida?</strong> Ela vira a base das metas em reais nos meses sem entradas lançadas, e fica salva. Você pode mudar depois em Metas por área.</div>
      <div className="b-ref-row"><Input name="income" type="number" min="1" step="0.01" required placeholder="Ex.: 8500" aria-label="Renda mensal líquida (R$)" value={income} onChange={e => setIncome(e.target.value)} /><button className="primary" type="submit">Usar como referência</button></div>
    </form>
  );
}

function AreaBar({ areaValue: { area, target, goal, spent }, reference: ref, detail }: { areaValue: AreaValue; reference: Reference; detail: React.ReactNode }) {
  const head = <span className="b-area-name"><i style={{ background: `var(${area.color})` }} />{area.name}</span>;
  if (!ref.income) return (
    <div className="b-area">
      <div className="b-area-head">{head}<span className="b-area-val">{money(spent)}</span></div>
      <div className="uso-bar"><span className="none" style={{ width: 0 }} /></div>
      <div className="b-area-foot"><span>Meta {brl(target, 0)}% da renda</span><span>informe a renda acima</span></div>
      {detail}
    </div>
  );
  const fill = goal > 0 ? Math.min(100, spent / goal * 100) : 0;
  const share = `${brl(spent / ref.income * 100, 1)}% da renda`;
  let status: React.ReactNode, over = false;
  if (area.automatic) status = spent >= goal ? <span className="up">Meta atingida</span> : <span>Faltam {money(goal - spent)}</span>;
  else {
    over = spent > goal;
    status = over ? <span className="down">{money(spent - goal)} acima da meta</span> : <span className="up">Sobram {money(goal - spent)}</span>;
  }
  return (
    <div className="b-area">
      <div className="b-area-head">{head}<span className="b-area-val">{money(spent)} <span className="muted">de {money(goal)}</span></span></div>
      <div className="uso-bar" role="meter" aria-label={area.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fill)}>
        <span className={over ? "over" : undefined} style={{ width: `${fill}%`, ...(over ? {} : { background: `var(${area.color})` }) }} /></div>
      <div className="b-area-foot"><span>{area.automatic ? "Aportado no mês" : share} · meta {brl(target, 0)}%</span>{status}</div>
      {detail}
    </div>
  );
}

// Radar: target = 100% in each area; actual as % of the target (capped at 200%)
function radarChartConfig(values: AreaValue[]): ChartConfiguration<"radar"> {
  const CAP = 200;
  const pctOf = (v: AreaValue) => v.goal > 0 ? v.spent / v.goal * 100 : 0;
  const shown = values.map(v => Math.min(CAP, pctOf(v)));
  const max = Math.min(CAP, Math.max(150, Math.ceil(Math.max(...shown) / 50) * 50));
  const isOver = (v: AreaValue) => !v.area.automatic && v.spent > v.goal;
  const real = css("--s1"), goal = css("--s4"), bad = css("--bad"), surface = css("--surface");
  return {
    type: "radar",
    data: {
      labels: values.map(v => v.area.name),
      datasets: [
        { label: "Meta", data: values.map(() => 100), borderColor: goal, borderWidth: 2, borderDash: [6, 4], fill: false, pointRadius: 0, pointHitRadius: 0 },
        {
          label: "Realizado", data: shown, borderColor: real, backgroundColor: real + "2e", borderWidth: 2, fill: true,
          pointRadius: 5, pointHoverRadius: 7, pointHitRadius: 16, pointBorderColor: surface, pointBorderWidth: 2,
          pointBackgroundColor: values.map(v => isOver(v) ? bad : real),
        },
      ],
    },
    options: {
      maintainAspectRatio: false, animation: false, layout: { padding: 4 },
      plugins: {
        legend: { display: false },
        tooltip: {
          ...tooltipOpts(), filter: i => i.datasetIndex === 1, callbacks: {
            title: items => values[items[0].dataIndex].area.name,
            label: i => {
              const v = values[i.dataIndex];
              return [`Meta: ${money(v.goal)} (${brl(v.target, 0)}% da renda)`,
                `${v.area.automatic ? "Aportado no mês" : "Realizado"}: ${money(v.spent)} (${brl(pctOf(v), 0)}% da meta)`];
            },
          },
        },
      },
      scales: {
        r: {
          min: 0, max, beginAtZero: true, ticks: { display: false, stepSize: 50 },
          grid: { color: css("--grid") }, angleLines: { color: css("--grid") },
          pointLabels: {
            color: css("--text-2"), font: { size: 11 }, padding: 6,
            callback: (label: string, i: number) => [label === "Liberdade financeira" ? "Liberdade fin." : label, `R$ ${big(values[i].spent)} / ${big(values[i].goal)}`],
          },
        },
      },
    },
  };
}
