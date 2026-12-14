import type { ReactNode } from "react";

type MonthNavigatorProps = { label: string; onPrevious: () => void; onNext: () => void; nextDisabled?: boolean; children?: ReactNode };

export function MonthNavigator({ label, onPrevious, onNext, nextDisabled, children }: MonthNavigatorProps) {
  return (
    <div className="b-month">
      <button type="button" aria-label="Mês anterior" onClick={onPrevious}>‹</button>
      <strong>{label}</strong>
      <button type="button" aria-label="Próximo mês" disabled={nextDisabled} onClick={onNext}>›</button>
      {children}
    </div>
  );
}
