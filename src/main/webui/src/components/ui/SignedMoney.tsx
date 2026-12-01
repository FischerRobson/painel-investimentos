import { signCls, signedMoney } from "../../lib/formato";

export function SignedMoney({ value }: { value: number | null }) {
  return <span className={value == null ? "muted" : signCls(value)}>{signedMoney(value)}</span>;
}
