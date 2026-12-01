import { useEffect } from "react";
import { tituloDaPagina } from "../rotas";

// <title> da página: "Carteira · Meus Investimentos"
export function usePageTitle(titulo: string): void {
  useEffect(() => { document.title = tituloDaPagina(titulo); }, [titulo]);
}
