import type { CSSProperties, ReactNode } from "react";

type SegmentedProps<T> = {
  label: string;
  options: readonly (readonly [T, ReactNode])[];
  value: NoInfer<T>;
  onChange: (value: T) => void;
  className?: string;
  style?: CSSProperties;
};

export function Segmented<T extends string | number>({ label, options, value, onChange, className, style }: SegmentedProps<T>) {
  return (
    <div className={className ? "seg " + className : "seg"} role="group" aria-label={label} style={style}>
      {options.map(([option, text]) => (
        <button key={option} type="button" className={option === value ? "on" : undefined} aria-pressed={option === value}
          onClick={() => onChange(option)}>{text}</button>
      ))}
    </div>
  );
}
