import { useStoredState } from "./useStoredState";

// Booleano guardado no localStorage ("1"/"0")
export function useStoredFlag(chave: string, padrao: "1" | "0"): [boolean, (v: boolean) => void] {
  const [value, setValue] = useStoredState(chave, padrao);
  return [value === "1", next => setValue(next ? "1" : "0")];
}
