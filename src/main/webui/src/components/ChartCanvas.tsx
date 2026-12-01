import { useEffect, useRef, useState } from "react";
import { Chart, type ChartConfiguration } from "chart.js";

type Config = ChartConfiguration<"line"> | ChartConfiguration<"bar"> | ChartConfiguration<"doughnut"> | ChartConfiguration<"radar">;

export function ChartCanvas({ config, deps, rotulo: label, aoCriar: handleCreate, onMouseLeave }: {
  config: (canvas: HTMLCanvasElement) => Config | null;
  deps: unknown[];
  rotulo?: string;
  aoCriar?: (ch: Chart | null) => void; // o gráfico criado (null ao destruir), para a página mexer nele (ex.: destacar uma fatia)
  onMouseLeave?: () => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const theme = useTheme();
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const cfg = config(canvas);
    if (!cfg) return;
    const ch = new Chart(canvas, cfg as ChartConfiguration);
    handleCreate?.(ch);
    return () => { handleCreate?.(null); ch.destroy(); };
    // recria só quando os dados (deps) ou o tema mudam; config é uma função nova a cada render
  }, [...deps, theme]);
  return <canvas ref={ref} aria-label={label} onMouseLeave={onMouseLeave} />;
}

function useTheme(): string {
  const [theme, setTheme] = useState(() => dark() ? "escuro" : "claro");
  useEffect(() => {
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const fn = () => setTheme(mq.matches ? "escuro" : "claro");
    mq.addEventListener("change", fn);
    return () => mq.removeEventListener("change", fn);
  }, []);
  return theme;
}
const dark = () => typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;
