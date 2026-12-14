import type { ComponentProps, CSSProperties } from "react";
import { ChartCanvas } from "../ChartCanvas";

export function ChartBox({ style, ...chart }: ComponentProps<typeof ChartCanvas> & { style?: CSSProperties }) {
  return (
    <div className="proj-box" style={style}>
      <ChartCanvas {...chart} />
    </div>
  );
}
