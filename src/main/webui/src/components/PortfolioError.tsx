import { ErrorPanel } from "./ui/ErrorPanel";

export function PortfolioError({ msg }: { msg: string }) {
  return <ErrorPanel>Não consegui carregar seus dados do servidor ({msg}). Recarregue a página em instantes.</ErrorPanel>;
}
