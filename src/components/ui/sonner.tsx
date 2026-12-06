import type { CSSProperties } from "react";
import { Toaster as Sonner } from "sonner";

/** Avisos rápidos (só para sucesso e confirmações): 5 s, pausa ao passar o mouse, botão de fechar. */
export function Toaster() {
  return (
    <Sonner
      position="bottom-right"
      duration={5000}
      closeButton
      style={
        {
          "--normal-bg": "var(--surface)",
          "--normal-text": "var(--text)",
          "--normal-border": "color-mix(in srgb, var(--red) 55%, transparent)",
          "--border-radius": "2px",
          zIndex: 60,
        } as CSSProperties
      }
    />
  );
}
