import { useEffect } from "react";
import { pageTitle } from "../routes";

export function usePageTitle(title: string): void {
  useEffect(() => { document.title = pageTitle(title); }, [title]);
}
