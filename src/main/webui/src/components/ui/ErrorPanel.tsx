import type { ReactNode } from "react";

export function ErrorPanel({ children }: { children: ReactNode }) {
  return <div className="panel err">{children}</div>;
}
