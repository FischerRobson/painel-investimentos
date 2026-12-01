import { useEffect } from "react";
import { tituloDaPagina } from "../rotas";

export function usePageTitle(titulo: string): void {
  useEffect(() => { document.title = tituloDaPagina(titulo); }, [titulo]);
}
