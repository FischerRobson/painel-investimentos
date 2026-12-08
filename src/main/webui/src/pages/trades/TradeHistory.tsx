import { useState } from "react";
import { isoBR } from "../../lib/marketData";
import { brl, money, quantity } from "../../lib/format";
import { TRADE_CLASS_NAME, TYPE_NAME, reversedList, tradeAmount, type Trade } from "../../engine";
import { IconButton } from "../../components/ui/IconButton";
import { Table } from "../../components/ui/Table";
import { YearSelect } from "../../components/ui/YearSelect";

// When the server received the trade (dd/mm/yyyy hh:mm); old trades do not have it
const registeredBR = (iso?: string) => iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—";

type TradeHistoryProps = { trades: Trade[]; assetName: (o: Trade) => string; onReverse: (o: Trade) => void };

export function TradeHistory({ trades, assetName, onReverse }: TradeHistoryProps) {
  const [listYear, setListYear] = useState<number | "todos">("todos");
  if (!trades.length) return null;
  const reversedIds = reversedList(trades);
  const reversalOf = new Map(trades.filter(o => o.tipo === "estorno").map(o => [o.estorna!, o]));
  const byId = new Map(trades.map(o => [o.id, o]));
  const list = [...trades].filter(o => listYear === "todos" || o.data.startsWith(String(listYear)))
    .sort((a, b) => b.data.localeCompare(a.data) || (b.registrado ?? "").localeCompare(a.registrado ?? "") || a.ativo.localeCompare(b.ativo));
  const years = [...new Set(trades.map(o => +o.data.slice(0, 4)))].sort((a, b) => b - a);

  return (
    <div className="panel">
      <div className="w-head">
        <h2>Histórico de operações</h2>
        <YearSelect label="Ano das operações" years={years} value={listYear} onChange={v => setListYear(v === "todos" ? "todos" : +v)}>
          <option value="todos">todos</option>
        </YearSelect>
      </div>
      <div className="hint">Tudo o que mudou a carteira: ações, FIIs, cripto, renda fixa e moedas. Operação não se edita nem se apaga; o estorno desfaz e as duas ficam aqui.</div>
      <Table>
        <thead><tr><th>Data</th><th>Tipo</th><th>Ativo</th><th>Quantidade</th><th>Preço</th><th>Taxas</th><th>Valor (R$)</th><th>Valor presente</th><th>Lançada em</th><th></th></tr></thead>
        <tbody>{list.map(o => {
          if (o.tipo === "estorno") {
            const target = o.estorna ? byId.get(o.estorna) : undefined;
            return (
              <tr key={o.id} className="estorno">
                <td>{isoBR(o.data)}</td><td>Estorno</td>
                <td><span className="tk">{assetName(o)}</span> <span className="muted">{TRADE_CLASS_NAME[o.classe]}</span></td>
                <td colSpan={5} className="muted">{target ? `desfaz ${TYPE_NAME[target.tipo].toLowerCase()} de ${isoBR(target.data)}` : "desfaz uma operação"}{o.obs ? ` · ${o.obs}` : ""}</td>
                <td className="muted">{registeredBR(o.registrado)}</td><td></td>
              </tr>
            );
          }
          const eventItem = o.tipo === "desdobramento" || o.tipo === "grupamento";
          const reversed = reversedIds.has(o.id), est = reversalOf.get(o.id);
          const label = o.inicial ? "Saldo inicial" : TYPE_NAME[o.tipo];
          return (
            <tr key={o.id} className={reversed ? "estornada" : undefined}>
              <td>{isoBR(o.data)}</td>
              <td>{label}{reversed && <> <span className="muted">(estornada{est ? ` em ${isoBR(est.data)}` : ""})</span></>}</td>
              <td><span className="tk">{assetName(o)}</span> <span className="muted">{TRADE_CLASS_NAME[o.classe]}</span></td>
              <td>{eventItem ? `fator ${brl(o.fator ?? 0, (o.fator ?? 0) % 1 ? 2 : 0)}` : o.classe === "rf" ? <span className="muted">principal {money(o.qtd)}</span> : quantity(o.qtd ?? 0)}</td>
              <td>{eventItem || o.classe === "rf" ? "—" : o.classe === "moeda" ? (o.qtd ? "R$ " + brl(tradeAmount(o) / o.qtd, 4) : "—") : o.cambio ? `${brl(o.preco ?? 0)} × ${brl(o.cambio, 4)}` : money(o.preco)}</td>
              <td>{o.taxas ? money(o.taxas) : "—"}</td>
              <td>{eventItem ? "—" : money(tradeAmount(o))}</td>
              <td>{o.valorPresente != null ? money(o.valorPresente) : <span className="muted">—</span>}</td>
              <td className="muted">{registeredBR(o.registrado)}</td>
              <td>{!reversed && <IconButton title="Estornar" aria-label={`Estornar operação de ${assetName(o)} de ${isoBR(o.data)}`} onClick={() => onReverse(o)}>↺</IconButton>}</td>
            </tr>
          );
        })}</tbody>
      </Table>
    </div>
  );
}
