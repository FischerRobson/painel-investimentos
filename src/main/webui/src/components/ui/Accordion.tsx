import type { ReactNode } from "react";

type AccordionProps = { open: boolean; onOpenChange: (open: boolean) => void; summary: ReactNode; children: ReactNode };

export function Accordion({ open, onOpenChange, summary, children }: AccordionProps) {
  return (
    <details className="acc" open={open} onToggle={e => onOpenChange(e.currentTarget.open)}>
      {summary}
      {children}
    </details>
  );
}
