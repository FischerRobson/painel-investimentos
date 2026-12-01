import { useCallback, useState } from "react";
import { store } from "./store";
import { portfolioStore, usePortfolio } from "./carteira";

type Change<T> = Partial<T> | ((current: T) => T);
const apply = <T extends object>(current: T, m: Change<T>): T => typeof m === "function" ? m(current) : { ...current, ...m };

export function usePreference<T extends object>(key: string, fallback: T): [T, (m: Change<T>) => void] {
  const [amount, setAmount] = useState<T>(() => ({ ...fallback, ...store.json<Partial<T>>(key, {}) }));
  const change = useCallback((m: Change<T>) => {
    setAmount(current => {
      const newItem = apply(current, m);
      store.set(key, JSON.stringify(newItem));
      return newItem;
    });
  }, [key]);
  return [amount, change];
}

// null enquanto a carteira não carregou
export function usePortfolioPreference<T extends object>(key: string, fallback: T): [T | null, (m: Change<T>) => void] {
  const { doc } = usePortfolio();
  const amount = doc ? { ...fallback, ...((doc.preferencias?.[key] ?? {}) as Partial<T>) } : null;
  const change = useCallback((m: Change<T>) => {
    portfolioStore.atualizar(d => {
      const current = { ...fallback, ...((d.preferencias?.[key] ?? {}) as Partial<T>) };
      return { ...d, preferencias: { ...(d.preferencias ?? {}), [key]: apply(current, m) } };
    });
    // padrao é um literal fixo de cada ferramenta: a dependência fica só na chave
  }, [key]);
  return [amount, change];
}
