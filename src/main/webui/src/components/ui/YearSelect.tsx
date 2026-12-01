import type { ReactNode } from "react";
import { Field, Select } from "../Fields";

type YearSelectProps = {
  caption?: string;
  label: string;
  years: number[];
  value: number | string;
  onChange: (value: string) => void;
  children?: ReactNode;
};

export function YearSelect({ caption = "Ano", label, years, value, onChange, children }: YearSelectProps) {
  return (
    <Field inline rotulo={caption}>
      <Select value={value} onChange={e => onChange(e.target.value)} aria-label={label}>
        {children}
        {years.map(year => <option key={year}>{year}</option>)}
      </Select>
    </Field>
  );
}
