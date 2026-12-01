import { useStoredState } from "./useStoredState";

// Booleano guardado no localStorage ("1"/"0")
export function useStoredFlag(key: string, fallback: "1" | "0"): [boolean, (v: boolean) => void] {
  const [value, setValue] = useStoredState(key, fallback);
  return [value === "1", next => setValue(next ? "1" : "0")];
}
