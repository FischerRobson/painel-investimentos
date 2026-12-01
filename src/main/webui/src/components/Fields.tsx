import { useEffect, useRef, useState, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";

const cls = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ") || undefined;
// Tipos que não levam a caixa de texto (checkbox, rádio, arquivo e slider têm o visual próprio)
const NO_CASH = new Set(["checkbox", "radio", "file", "range", "hidden"]);

export function Input({ className, type, ...remainder }: InputHTMLAttributes<HTMLInputElement> & { ref?: React.Ref<HTMLInputElement> }) {
  return <input {...remainder} type={type} className={cls(!NO_CASH.has(type ?? "text") && "campo", className)} />;
}

export function Select({ className, ...remainder }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...remainder} className={cls("campo", className)} />;
}

export function TextArea({ className, ...remainder }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...remainder} className={cls("campo", className)} />;
}

export function Field({ rotulo: label, dica: hint, inline, className, children, style }:
  { rotulo: ReactNode; dica?: ReactNode; inline?: boolean; className?: string; children: ReactNode; style?: React.CSSProperties }) {
  return (
    <label className={cls("campo-l", inline && "inline", className)} style={style}>
      <span className="campo-r">{label}</span>
      {children}
      {hint && <small className="campo-d">{hint}</small>}
    </label>
  );
}

export function Checkbox({ rotulo: label, className, style, ...remainder }: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { rotulo: ReactNode }) {
  return <label className={cls("marcar", className)} style={style}><input type="checkbox" {...remainder} />{label}</label>;
}

type BaseInput = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "defaultValue" | "onChange" | "type">;

const blurNoEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
  if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); }
};

// Texto que o usuário está digitando; acompanha o valor de fora enquanto o campo não tem foco
function useDraft(amount: string) {
  const [draft, setDraft] = useState(amount);
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setDraft(amount); }, [amount]);
  return { rascunho: draft, setRascunho: setDraft, focado: focused };
}

// O valor vale ao sair do campo ou com Enter; vazio vira null (a ferramenta volta ao padrão). Com aoDigitar, vale a cada tecla.
export type NumberProps = BaseInput & { valor: number | null | undefined; onValor: (v: number | null) => void; aoDigitar?: boolean };

export function NumberInput({ valor: amount, onValor: onValue, aoDigitar: handleType = false, className, ...remainder }: NumberProps) {
  const text = amount == null || !isFinite(amount) ? "" : String(amount);
  const { rascunho: draft, setRascunho: setDraft, focado: focused } = useDraft(text);
  const apply = (t: string) => {
    const v = t === "" ? null : Number(t);
    onValue(v != null && isFinite(v) ? v : null);
  };
  return (
    <input {...remainder} className={cls("campo", className)} type="number" value={draft}
      onFocus={() => { focused.current = true; }}
      onChange={e => { setDraft(e.target.value); if (handleType) apply(e.target.value); }}
      onBlur={e => { focused.current = false; if (!handleType) apply(e.target.value); else setDraft(text); }}
      onKeyDown={blurNoEnter} />
  );
}

export function NumberField({ rotulo: label, ...remainder }: NumberProps & { rotulo: ReactNode }) {
  return <label>{label}<NumberInput {...remainder} /></label>;
}

export type TextProps = BaseInput & { valor: string; onValor: (v: string) => void; type?: "text" | "date" };

// Texto ou data: vale ao sair do campo (data: ao escolher no calendário também)
export function TextInput({ valor: amount, onValor: onValue, type = "text", className, ...remainder }: TextProps) {
  const { rascunho: draft, setRascunho: setDraft, focado: focused } = useDraft(amount);
  return (
    <input {...remainder} className={cls("campo", className)} type={type} value={draft}
      onFocus={() => { focused.current = true; }}
      onChange={e => { setDraft(e.target.value); if (type === "date" && e.target.value) onValue(e.target.value); }}
      onBlur={e => { focused.current = false; if (e.target.value !== amount) onValue(e.target.value); }}
      onKeyDown={blurNoEnter} />
  );
}

export function TextField({ rotulo: label, ...remainder }: TextProps & { rotulo: ReactNode }) {
  return <label>{label}<TextInput {...remainder} /></label>;
}

// Legenda dos gráficos: [nome, cor, tracejada?]
export function Legend({ itens: items }: { itens: [string, string, boolean?][] }) {
  return (
    <div className="legend">
      {items.map(([n, c, dash]) => (
        <span key={n}><i style={{ background: dash ? `repeating-linear-gradient(90deg, ${c} 0 4px, transparent 4px 7px)` : c }} />{n}</span>
      ))}
    </div>
  );
}
