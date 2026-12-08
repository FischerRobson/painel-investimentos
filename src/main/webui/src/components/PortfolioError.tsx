import { ErrorPanel } from "./ui/ErrorPanel";

export function PortfolioError({ message: msg }: { message: string }) {
  return <ErrorPanel>Não consegui carregar seus dados do servidor ({msg}). Recarregue a página em instantes.</ErrorPanel>;
}
