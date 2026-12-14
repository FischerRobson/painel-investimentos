import type { ButtonHTMLAttributes } from "react";

export function IconButton(props: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type" | "className">) {
  return <button {...props} type="button" className="x" />;
}
