// Importação de extrato (BTG: XLSX, XLS ou PDF) ou fatura do cartão (BTG ou Nubank, PDF): o servidor lê o arquivo
// (/api/budget/import/preview), o usuário revisa os itens e só então grava (/api/budget/import/commit).
import { useRef } from "react";
import { money } from "../../lib/formato";
import { isoBR } from "../../lib/dados";
import { useQuery } from "@tanstack/react-query";
import { apiFetch, getJson, errorText } from "../../lib/api";
import { monthWriter, shortMonth, monthTitle, type AreaId } from "../../lib/orcamento";
import { AreaSelect, PaymentMethodBadge } from "./Entries";
import { useFocusRequest } from "./BudgetPage";
import type { RuleDraft } from "./BudgetSettings";
import { Input } from "../../components/Fields";
import { IconButton } from "../../components/ui/IconButton";
import { Table } from "../../components/ui/Table";

const MAX_BYTES = 5 * 1024 * 1024;

export type ImportedItem = {
  type: "income" | "expense"; date: string; month: string; description: string; originalDescription?: string; amount: number;
  method?: string; area?: AreaId; category?: string; installment?: string; note?: string; selected: boolean;
  future: { duplicate?: boolean }[]; [other: string]: unknown;
};
type Preview = { source: string; billingMonth?: string; items: ImportedItem[] };
export type ImportState = { fileName: string; busy?: boolean; err?: string | null; preview?: Preview; items?: ImportedItem[]; includeFuture?: boolean };
type Result = { imported: number; skipped: number; months: string[] };

// Manda o arquivo para o servidor ler; true quando há uma prévia para revisar
async function read(file: File, set: (e: ImportState) => void): Promise<boolean> {
  if (file.size > MAX_BYTES) { set({ fileName: file.name, err: "O arquivo passa de 5 MB." }); return false; }
  set({ fileName: file.name, busy: true });
  try {
    const r = await apiFetch(`/api/budget/import/preview?name=${encodeURIComponent(file.name)}`, {
      method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: file,
    });
    if (!r.ok) throw new Error(await errorText(r));
    const preview = await r.json() as Preview;
    set({ fileName: file.name, preview, items: preview.items, includeFuture: true });
    return true;
  } catch (e) {
    set({ fileName: file.name, err: e instanceof Error ? e.message : String(e) });
    return false;
  }
}

export function ImportButton({ imp: importState, onArquivo: onFile }: { imp: ImportState | null; onArquivo: (f: File) => void }) {
  const file = useRef<HTMLInputElement>(null);
  const reading = importState?.busy && !importState.preview;
  return (
    <div className="b-import-pick">
      <button type="button" className="primary b-import-btn" disabled={!!(reading || importState?.preview)} onClick={() => file.current?.click()}
        title="Extrato do BTG (XLSX, XLS ou PDF) ou fatura do cartão BTG ou Nubank (PDF). Nada é salvo antes de você revisar.">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 15V4M7 9l5-5 5 5" /><path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4" /></svg>
        {reading ? `Lendo ${importState!.fileName}…` : "Importar extrato ou fatura"}
      </button>
      <Input type="file" hidden ref={file} aria-label="Arquivo do extrato ou fatura"
        accept=".pdf,.xls,.xlsx,application/pdf,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onFile(f); }} />
    </div>
  );
}

// "Última importação: 20/11/2026 às 10:15 · Fatura do cartão Nubank (fatura.pdf) · 18 lançamentos"
export type LastImportInfo = { at: string; source?: string; fileName?: string; imported: number; skipped: number; months: string[] };

export function useLastImport() {
  return useQuery({ queryKey: ["budget-import-last"], queryFn: () => getJson<{ last: LastImportInfo | null }>("/api/budget/import/last") });
}

export function LastImportLine() {
  const q = useLastImport();
  const u = q.data?.last;
  if (!q.data) return null;
  if (!u) return <div className="status" style={{ marginTop: 6 }}>Nenhuma importação feita ainda.</div>;
  const d = new Date(u.at);
  const when = `${d.toLocaleDateString("pt-BR")} às ${d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
  const what = [u.source, u.fileName && (u.source ? `(${u.fileName})` : u.fileName)].filter(Boolean).join(" ");
  const howMany = u.imported ? `${u.imported} ${u.imported === 1 ? "lançamento" : "lançamentos"}` : "nenhum lançamento novo";
  return <div className="status" style={{ marginTop: 6 }}>Última importação: <strong>{when}</strong>{what ? ` · ${what}` : ""} · {howMany}</div>;
}

export function ImportStatus({ imp: importState, importou: didImport }: { imp: ImportState | null; importou: string | null }) {
  if (!importState?.preview && importState?.err) return <div className="err" style={{ marginTop: 8 }}>Não deu para ler {importState.fileName}: {importState.err}</div>;
  return didImport ? <div className="up" style={{ marginTop: 8 }}>{didImport}</div> : null;
}

export function StatementImport({ imp: importState, setImp: setImportState, mes: _mes, foco: focus, onRegra: onRule, onConcluir: onDone }: {
  imp: ImportState; setImp: (e: ImportState | null) => void; mes: string; foco: number;
  onRegra: (d: Omit<RuleDraft, "id" | "apply">) => void; onConcluir: (r: Result) => Promise<void>;
}) {
  const ref = useFocusRequest<HTMLDivElement>(focus);
  const preview = importState.preview!, items = importState.items!;
  const chosen = items.filter(i => i.selected);
  const out = chosen.filter(i => i.type === "expense").reduce((t, i) => t + i.amount, 0);
  const inc = chosen.filter(i => i.type === "income").reduce((t, i) => t + i.amount, 0);
  const future = chosen.filter(i => i.type === "expense").reduce((t, i) => t + i.future.filter(f => !f.duplicate).length, 0);
  const changeItem = (idx: number, p: Partial<ImportedItem>) => setImportState({ ...importState, items: items.map((x, j) => j === idx ? { ...x, ...p } : x) });
  const sub = (i: ImportedItem) => [
    i.category, i.installment && `parcela ${i.installment}`, i.month !== i.date.slice(0, 7) && `entra em ${shortMonth(i.month)}`,
    i.originalDescription && `era: ${i.originalDescription}`,
  ].filter(Boolean).join(" · ");
  const sortedItems = items.map((i, idx) => ({ ...i, idx }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.description.localeCompare(b.description, "pt-BR"));

  const importFile = async () => {
    if (!chosen.length) return;
    setImportState({ ...importState, busy: true, err: null });
    try {
      await monthWriter.descarregar();
      const r = await apiFetch("/api/budget/import/commit", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: chosen, includeFutureInstallments: importState.includeFuture, source: preview.source, fileName: importState.fileName }),
      });
      if (!r.ok) throw new Error(await errorText(r));
      await onDone(await r.json());
    } catch (e) { setImportState({ ...importState, busy: false, err: e instanceof Error ? e.message : String(e) }); }
  };

  return (
    <div className="panel" ref={ref}>
      <div className="w-head">
        <div><h2>Revisar importação</h2><div className="hint" style={{ margin: 0 }}>{preview.source} · {importState.fileName}{preview.billingMonth ? ` · gastos entram em ${monthTitle(preview.billingMonth)}` : ""}</div></div>
      </div>
      <div className="b-import-bar">
        <span>{chosen.length} de {items.length} selecionados · saídas {money(out)}{inc ? ` · entradas ${money(inc)}` : ""}</span>
        <span className="pair">
          <button type="button" onClick={() => setImportState({ ...importState, items: items.map(i => ({ ...i, selected: true })) })}>Marcar todos</button>
          <button type="button" onClick={() => setImportState({ ...importState, items: items.map(i => ({ ...i, selected: false })) })}>Desmarcar todos</button>
        </span>
      </div>
      <div className="hint">Itens desmarcados não entram. Os já importados e os que costumam duplicar (pagamento da fatura, transferências entre suas contas) vêm desmarcados.</div>
      <Table className="b-table b-import-table">
        <thead><tr><th></th><th>Data</th><th>Descrição</th><th className="b-left">Área</th><th>Valor</th><th></th></tr></thead>
        <tbody>{sortedItems.map(i => (
          <tr key={i.idx} className={i.selected ? undefined : "off"}>
            <td className="b-check"><Input type="checkbox" checked={i.selected} aria-label={`Importar ${i.description}`} onChange={e => changeItem(i.idx, { selected: e.target.checked })} /></td>
            <td>{isoBR(i.date)}</td>
            <td className="b-desc">{i.description}<PaymentMethodBadge m={i.method} />{sub(i) && <span className="b-sub">{sub(i)}</span>}{i.note && <span className="b-sub warn">{i.note}</span>}</td>
            <td className="b-left">{i.type === "expense" ? <AreaSelect valor={i.area} onMudar={a => changeItem(i.idx, { area: a })} /> : <span className="muted">Entrada</span>}</td>
            <td className={i.type === "income" ? "up" : undefined}>{i.type === "income" ? "+" : ""}{money(i.amount)}</td>
            <td><IconButton title="Criar regra para esta descrição" onClick={() => onRule({ match: i.originalDescription || i.description, description: "", area: i.type === "expense" ? i.area ?? "" : "" })}>⇄</IconButton></td>
          </tr>
        ))}</tbody>
      </Table>
      <div className="b-import-foot">
        {future ? <label><Input type="checkbox" checked={!!importState.includeFuture} onChange={e => setImportState({ ...importState, includeFuture: e.target.checked })} />Lançar também as {future} parcelas futuras nos meses seguintes</label> : <span />}
        <span className="pair">
          <button type="button" disabled={importState.busy} onClick={() => setImportState(null)}>Cancelar</button>
          <button type="button" className="primary" disabled={importState.busy || !chosen.length} onClick={() => void importFile()}>
            {importState.busy ? "Importando…" : `Importar ${chosen.length} ${chosen.length === 1 ? "lançamento" : "lançamentos"}`}</button>
        </span>
      </div>
      {importState.err && <div className="err" style={{ marginTop: 8 }}>{importState.err}</div>}
    </div>
  );
}
StatementImport.ler = read;
