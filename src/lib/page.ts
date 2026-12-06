import { useEffect } from "react";

/** `<title>` próprio de cada rota: "Página — 7DS E-SPORTS". */
export function usePageTitle(title: string): void {
  useEffect(() => {
    document.title = `${title} — 7DS E-SPORTS`;
  }, [title]);
}
