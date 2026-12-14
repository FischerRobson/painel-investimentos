import { useState } from "react";
import { store } from "./store";

export function useStoredState(key: string, initial: string): [string, (value: string) => void] {
  const [value, setValue] = useState(() => store.get(key, initial));
  return [value, next => { setValue(next); store.set(key, next); }];
}
