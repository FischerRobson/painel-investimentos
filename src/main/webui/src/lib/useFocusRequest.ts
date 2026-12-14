import { useEffect, useRef } from "react";

// Scrolls to the element and focuses the field when `n` changes (n = 0: nothing)
export function useFocusRequest<T extends HTMLElement>(n: number, field?: (el: T) => HTMLElement | null) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!n || !ref.current) return;
    const target = field ? field(ref.current) : ref.current;
    target?.scrollIntoView?.({ behavior: "smooth", block: "center" });
    target?.focus?.();
  }, [n]);
  return ref;
}
