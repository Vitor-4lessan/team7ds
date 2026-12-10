import { useEffect } from "react";

/** `<title>` próprio de cada rota: "7DS E-SPORTS — Página". */
export function usePageTitle(title: string): void {
  useEffect(() => {
    document.title = `7DS E-SPORTS — ${title}`;
  }, [title]);
}
