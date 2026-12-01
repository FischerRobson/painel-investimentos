import type { CSSProperties, ReactNode } from "react";

export function Tiles({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return <div className="tiles" style={style}>{children}</div>;
}

type TileProps = {
  label: ReactNode;
  value: ReactNode;
  detail?: ReactNode;
  tone?: string;
  valueStyle?: CSSProperties;
  children?: ReactNode;
};

export function Tile({ label, value, detail, tone, valueStyle, children }: TileProps) {
  return (
    <div className="tile">
      <div className="k">{label}</div>
      <div className={tone ? "v " + tone : "v"} style={valueStyle}>{value}</div>
      {detail !== undefined && <div className="s">{detail}</div>}
      {children}
    </div>
  );
}
