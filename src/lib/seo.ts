import { useEffect } from "react";
import { useLocation } from "react-router";
import { DEFAULT_DESCRIPTION, INDEXABLE, SITE_URL } from "@/content/site";

function meta(attr: "name" | "property", key: string): HTMLMetaElement {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  return el;
}

/** Caminho sem barra final ("/contato/" → "/contato"), sem query nem âncora. */
export const normalizePath = (p: string) => (p.length > 1 ? p.replace(/\/+$/, "") || "/" : p);

/**
 * Ajusta o que o buscador lê no <head> da rota atual: página pública → `index, follow`, descrição própria e endereço canônico
 * (sempre sem query); qualquer outra → `noindex, nofollow`. O Google executa o JavaScript do site e usa estes valores.
 */
export function applySeo(pathname: string): void {
  const path = normalizePath(pathname);
  const description = INDEXABLE[path];
  const indexable = description !== undefined;
  const url = `${SITE_URL}${path === "/" ? "/" : path}`;

  meta("name", "robots").content = indexable ? "index, follow" : "noindex, nofollow";
  const text = description ?? DEFAULT_DESCRIPTION;
  meta("name", "description").content = text;
  meta("property", "og:description").content = text;
  meta("name", "twitter:description").content = text;

  let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (indexable) {
    if (!canonical) {
      canonical = document.createElement("link");
      canonical.rel = "canonical";
      document.head.appendChild(canonical);
    }
    canonical.href = url;
    meta("property", "og:url").content = url;
  } else {
    canonical?.remove();
  }
}

/** Liga `applySeo` a cada mudança de rota. Usado uma vez, no AppFrame. */
export function useSeo(): void {
  const { pathname } = useLocation();
  useEffect(() => applySeo(pathname), [pathname]);
}
