import type { ReactNode } from "react";

type PanelHeaderProps = {
  title?: ReactNode;
  description?: ReactNode;
  /** Rendered under the description, on the title side. */
  below?: ReactNode;
  /** Controls on the right (month navigator, year select, buttons). */
  children?: ReactNode;
};

export function PanelHeader({ title, description, below, children }: PanelHeaderProps) {
  const hint = description !== undefined && <div className="hint" style={{ margin: 0 }}>{description}</div>;
  return (
    <div className="w-head">
      {title !== undefined ? <div><h2>{title}</h2>{hint}{below}</div> : hint}
      {children}
    </div>
  );
}
