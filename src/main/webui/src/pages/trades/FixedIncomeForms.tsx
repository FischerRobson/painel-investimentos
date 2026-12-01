import { useState } from "react";
import { isoBR } from "../../lib/dados";
import { money } from "../../lib/formato";
import { fixedIncomeCalc, type IndexType, type Trade, type BcbRates, type FixedIncomeHolding } from "../../motor";
import { Input, Select } from "../../components/Fields";
import { newId } from "../../lib/newId";
import { todayIso } from "../../lib/todayIso";

const FIXED_INCOME_TYPES = ["CDB", "LCI", "LCA", "CRI", "CRA", "Tesouro Selic", "Tesouro Prefixado", "Tesouro IPCA+", "Debênture", "Poupança/Outro"];
const TAX_EXEMPT_TYPES = ["LCI", "LCA", "CRI", "CRA"];

export type FixedIncomeFields = { nome: string; tipo: string; idx: IndexType; taxa: string; aplicado: string; data: string; venc: string; isento: boolean; instituicao: string; liquidez: boolean };
const EMPTY: FixedIncomeFields = { nome: "", tipo: FIXED_INCOME_TYPES[0], idx: "cdi", taxa: "", aplicado: "", data: "", venc: "", isento: false, instituicao: "", liquidez: false };

// Campos de uma aplicação já lançada (para lançar de novo, corrigida, depois do estorno)
export const fromInvestment = (o: Trade): Partial<FixedIncomeFields> => o.titulo ? {
  nome: o.titulo.nome, tipo: o.titulo.tipo, idx: o.titulo.idx, taxa: String(o.titulo.taxa), aplicado: String(o.qtd ?? ""), data: o.data,
  venc: o.titulo.venc ?? "", isento: !!o.titulo.isento, instituicao: o.titulo.instituicao ?? "", liquidez: !!o.titulo.liquidezDiaria,
} : {};

export function InvestmentForm({ inicial: initial, onSalvar: onSave, botoes: buttons }: { inicial?: Partial<FixedIncomeFields>; onSalvar: (o: Trade) => void; botoes?: React.ReactNode }) {
  const [f, setF] = useState<FixedIncomeFields>(() => ({ ...EMPTY, data: todayIso(), ...initial }));
  const changes = (p: Partial<FixedIncomeFields>) => setF(x => ({ ...x, ...p }));

  // O tipo sugere a isenção e o indexador (Tesouro Selic = 100% do CDI)
  const changeType = (kind: string) => {
    const p: Partial<FixedIncomeFields> = { tipo: kind, isento: TAX_EXEMPT_TYPES.includes(kind), liquidez: kind === "Tesouro Selic" };
    if (kind === "Tesouro Selic") { p.idx = "cdi"; p.taxa = "100"; }
    if (kind === "Tesouro Prefixado") p.idx = "pre";
    if (kind === "Tesouro IPCA+") p.idx = "ipca";
    changes(p);
  };
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const invested = Number(f.aplicado);
    if (!(invested > 0)) return;
    onSave({
      id: newId(), data: f.data, tipo: "aplicacao", classe: "rf", ativo: newId(), qtd: invested, valor: invested, valorPresente: 0,
      titulo: {
        nome: f.nome.trim(), tipo: f.tipo, idx: f.idx, taxa: Number(f.taxa), venc: f.venc || null, isento: f.isento,
        instituicao: f.instituicao.trim() || null, liquidezDiaria: f.liquidez,
      },
    });
    setF({ ...EMPTY, data: f.data });
  };

  return <>
    <form className="w-add rf-form" onSubmit={save} aria-label="Aplicação em renda fixa">
      <label>Nome<Input name="nome" placeholder="Ex.: CDB Banco Inter" required value={f.nome} onChange={e => changes({ nome: e.target.value })} /></label>
      <label>Tipo do título<Select name="tipo" value={f.tipo} onChange={e => changeType(e.target.value)}>{FIXED_INCOME_TYPES.map(t => <option key={t}>{t}</option>)}</Select></label>
      <label>Rentabilidade<span className="pair">
        <Select name="idx" value={f.idx} onChange={e => changes({ idx: e.target.value as IndexType })} aria-label="Indexador">
          <option value="cdi">% do CDI</option><option value="pre">Prefixado % a.a.</option><option value="ipca">IPCA + % a.a.</option>
        </Select>
        <Input name="taxa" type="number" step="any" min="0" placeholder="Ex.: 110" required value={f.taxa} onChange={e => changes({ taxa: e.target.value })} aria-label="Taxa" />
      </span></label>
      <label>Valor aplicado (R$) — quanto saiu da sua conta<Input name="aplicado" type="number" step="0.01" min="0.01" required value={f.aplicado} onChange={e => changes({ aplicado: e.target.value })} /></label>
      <label>Data da aplicação<Input name="data" type="date" max={todayIso()} required value={f.data} onChange={e => changes({ data: e.target.value })} /></label>
      <label>Vencimento<Input name="venc" type="date" value={f.venc} onChange={e => changes({ venc: e.target.value })} /></label>
      <label>Banco ou corretora (para o limite do FGC)<Input name="instituicao" placeholder="Ex.: Banco Inter" value={f.instituicao} onChange={e => changes({ instituicao: e.target.value })} /></label>
      <label className="chk"><Input name="isento" type="checkbox" checked={f.isento} onChange={e => changes({ isento: e.target.checked })} /> Isento de IR</label>
      <label className="chk"><Input name="liquidez" type="checkbox" checked={f.liquidez} onChange={e => changes({ liquidez: e.target.checked })} /> Liquidez diária (conta na reserva de emergência)</label>
      <span className="pair"><button className="primary" type="submit">Aplicar</button>{buttons}</span>
    </form>
    <div className="status" style={{ marginTop: 6 }}>Cada aplicação é um título novo. Valor estimado "na curva" com o CDI e o IPCA do Banco Central, descontando o IR (tabela regressiva). Não considera IOF (só vale para menos de 30 dias) nem a marcação a mercado do Tesouro.</div>
  </>;
}

// Resgate de um título da carteira. O valor presente (o título líquido na curva, no dia) vem calculado e pode ser trocado
// pelo do extrato; no parcial, sai do principal a mesma fração que o valor recebido é do valor presente.
export function RedemptionForm({ titulos: bonds, rates, inicial: initial, onSalvar: onSave, botoes: buttons }: {
  titulos: FixedIncomeHolding[]; rates: BcbRates | null; inicial?: { ativo?: string; data?: string };
  onSalvar: (o: Trade) => void; botoes?: React.ReactNode;
}) {
  const [id, setId] = useState(() => bonds.some(t => t.id === initial?.ativo) ? initial!.ativo! : bonds[0]?.id ?? "");
  const [data, setDate] = useState(initial?.data ?? todayIso());
  const [total, setTotal] = useState(true);
  const [present, setPresent] = useState(""), [amount, setAmount] = useState("");
  const title = bonds.find(t => t.id === id) ?? bonds[0]; // o escolhido pode ter saído (resgate total)
  if (!title) return <div className="hint">Nenhum título de renda fixa na carteira para resgatar.</div>;

  const estimated = rates && data >= title.data ? +fixedIncomeCalc(title, rates, data).liquido.toFixed(2) : null;
  const vp = present !== "" ? Number(present) : estimated ?? 0;
  const received = amount !== "" ? Number(amount) : total ? vp : 0;
  const swapTitle = (newItem: string) => { setId(newItem); setPresent(""); setAmount(""); };

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!(received > 0) || data < title.data) return;
    const fraction = total || !(vp > 0) ? 1 : Math.min(1, received / vp);
    const qty = fraction >= 0.999 ? title.aplicado : Math.round(title.aplicado * fraction * 100) / 100;
    onSave({ id: newId(), data, tipo: "resgate", classe: "rf", ativo: title.id, qtd: qty, valor: received, valorPresente: vp });
  };

  return <>
    <form className="w-add rf-form" onSubmit={save} aria-label="Resgate de renda fixa">
      <label style={{ gridColumn: "1 / -1" }}>Título<Select name="titulo" value={title.id} onChange={e => swapTitle(e.target.value)}>
        {bonds.map(t => <option key={t.id} value={t.id}>{t.nome} — aplicado {money(t.aplicado)} em {isoBR(t.data)}</option>)}</Select></label>
      <label>Data do resgate<Input name="data" type="date" min={title.data} max={todayIso()} required value={data} onChange={e => setDate(e.target.value)} /></label>
      <label className="chk"><Input name="total" type="checkbox" checked={total} onChange={e => setTotal(e.target.checked)} /> Resgate total (o título sai da carteira)</label>
      <label>Valor presente (R$) — o título líquido no dia, antes do resgate
        <Input name="valorPresente" type="number" step="0.01" min="0" required placeholder="do extrato"
          value={present !== "" ? present : estimated != null ? String(estimated) : ""} onChange={e => setPresent(e.target.value)} /></label>
      <label>Valor recebido (R$) — o que entrou na conta
        <Input name="valor" type="number" step="0.01" min="0.01" required={!total} placeholder={total && vp ? String(vp) : ""}
          value={amount} onChange={e => setAmount(e.target.value)} /></label>
      <span className="pair"><button className="primary" type="submit">Resgatar</button>{buttons}</span>
    </form>
    <div className="status" style={{ marginTop: 6 }}>O valor presente vem da curva (CDI e IPCA do Banco Central); se o extrato mostrar outro, use o do extrato.</div>
  </>;
}
