import { signCls, signedMoney } from "../../lib/format";

export function SignedMoney({ value }: { value: number | null }) {
  return <span className={value == null ? "muted" : signCls(value)}>{signedMoney(value)}</span>;
}
