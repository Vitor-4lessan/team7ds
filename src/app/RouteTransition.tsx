import { useEffect, useRef, type ReactNode } from "react";
import { useLocation } from "react-router";
import { matchesReducedMotion } from "@/lib/media";

const AUTH = ["/recrutamento", "/login"];

/**
 * Entrada de página lenta e fluida (0,75 s) com a biblioteca Motion, carregada só depois do primeiro conteúdo: a página
 * sobe suave, de leve desfocada, e se firma. Entre Cadastrar e Entrar (`/recrutamento` ↔ `/login`) o cartão desliza de
 * lado, para a direita ao ir a Entrar e para a esquerda ao voltar (0,55 s). Não há animação de saída (atrasaria a
 * navegação). Com "Reduzir animações" ligado no menu de tema, nada anima.
 */
export function RouteTransition({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();
  const first = useRef(true);
  const previous = useRef(pathname);

  useEffect(() => {
    const from = previous.current;
    previous.current = pathname;
    if (first.current) {
      first.current = false;
      return;
    }
    const el = ref.current;
    if (!el || matchesReducedMotion()) return;
    const sideways = AUTH.includes(from) && AUTH.includes(pathname) && from !== pathname;
    const dx = pathname === "/login" ? 56 : -56;
    let cancelled = false;
    void import("motion").then(({ animate }) => {
      if (cancelled) return;
      void animate(
        el,
        sideways
          ? {
              opacity: [0, 1],
              transform: [`translateX(${dx}px)`, "translateX(0px)"],
              filter: ["blur(4px)", "blur(0px)"],
            }
          : {
              opacity: [0, 1],
              transform: ["translateY(32px) scale(0.985)", "translateY(0px) scale(1)"],
              filter: ["blur(6px)", "blur(0px)"],
            },
        { duration: sideways ? 0.55 : 0.75, ease: [0.16, 1, 0.3, 1] },
      ).then(() => {
        // Sem `transform`/`filter` residuais: eles criariam um bloco de contenção que atrapalha menus e diálogos fixos.
        el.style.removeProperty("transform");
        el.style.removeProperty("filter");
      });
    });
    return () => {
      cancelled = true;
    };
  }, [pathname]);

  return <div ref={ref}>{children}</div>;
}
