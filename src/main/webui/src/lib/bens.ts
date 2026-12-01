import { useEffect, useRef, useState } from "react";
import { apiFetch } from "./api";
import { portfolioStore, usePortfolio, type Belonging } from "./carteira";

export type FipePrice = {
  brand: string; model: string; modelYear: number | string; fuel: string; codeFipe: string; month: string; price: number;
  history: { month: string; price: number }[];
};

export const belongingName = (b: Belonging) => b.apelido || b.info?.model || "Veículo";

export async function fipeGet<T>(kind: string, params: Record<string, string>): Promise<T> {
  const j = await (await apiFetch(`/api/fipe/${kind}?${new URLSearchParams(params)}`)).json();
  if (j.error) throw new Error(j.error);
  return j.data;
}

export function withPrice(b: Belonging, d: FipePrice): Belonging {
  const hist = { ...(b.hist || {}) };
  for (const h of d.history || []) if (h.price) hist[h.month] = h.price;
  return { ...b, hist, info: { brand: d.brand, model: d.model, modelYear: d.modelYear, fuel: d.fuel, codeFipe: d.codeFipe }, last: { month: d.month, price: d.price } };
}

// Preço FIPE do mês de cada bem salvo, uma vez por página aberta; se mudou algo,
// grava na carteira. Sem resposta da FIPE, vale o último preço salvo no bem.
export function useBelongingPrices() {
  const portfolio = usePortfolio();
  const [prices, setPrices] = useState<Record<string, FipePrice>>({});
  const [error, setError] = useState<string | null>(null);
  const didUpdate = useRef(false);

  useEffect(() => {
    if (!portfolio.doc || didUpdate.current) return;
    didUpdate.current = true;
    const list = portfolio.doc.bens ?? [];
    if (!list.length) return;
    void (async () => {
      const newItems: Record<string, FipePrice> = {};
      await Promise.all(list.map(async b => {
        try { newItems[b.id] = await fipeGet<FipePrice>("price", { type: b.type, brand: b.brand, model: b.model, year: b.year }); }
        catch (e) { setError("FIPE: " + (e as Error).message + ". Usando o último valor salvo."); }
      }));
      setPrices(p => ({ ...p, ...newItems }));
      const doc = portfolioStore.get().doc;
      if (!doc?.bens) return;
      const updated = doc.bens.map(b => newItems[b.id] ? withPrice(b, newItems[b.id]) : b);
      if (JSON.stringify(updated) !== JSON.stringify(doc.bens)) portfolioStore.atualizar(d => ({ ...d, bens: updated }));
    })();
  }, [portfolio.doc]);

  const amount = (b: Belonging): number | null => prices[b.id]?.price ?? b.last?.price ?? null;
  const keep = (id: string, p: FipePrice) => setPrices(current => ({ ...current, [id]: p }));
  return { valor: amount, erro: error, guardar: keep };
}
