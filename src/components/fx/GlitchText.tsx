import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { useReducedMotion } from "@/lib/media";

const MIN_GAP_MS = 4000;

/**
 * Glitch controlado: duas cópias `aria-hidden` (vermelha e ciano) deslocam ±2 px em fatias, uma vez ao carregar
 * (`onLoad`) e ao passar o mouse/focar (no máximo 1 vez a cada 4 s). O texto real nunca se move. Desligado em movimento reduzido.
 * Nunca usar em formulário, tabela, aviso ou erro.
 */
export function GlitchText({
  children,
  durationMs = 120,
  onLoad = false,
  className,
}: {
  children: ReactNode;
  durationMs?: number;
  onLoad?: boolean;
  className?: string;
}) {
  const reduced = useReducedMotion();
  const [active, setActive] = useState(false);
  const lastRef = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const fire = useCallback(() => {
    const now = Date.now();
    if (reduced || now - lastRef.current < MIN_GAP_MS) return;
    lastRef.current = now;
    setActive(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setActive(false), durationMs + 40);
  }, [reduced, durationMs]);

  useEffect(() => {
    if (onLoad) fire();
    return () => clearTimeout(timer.current);
  }, [onLoad, fire]);

  return (
    <span
      className={cn("t7-glitch", active && "is-glitching", className)}
      style={{ "--glitch-dur": `${durationMs}ms` } as CSSProperties}
      onMouseEnter={fire}
      onFocus={fire}
    >
      {children}
      <span aria-hidden="true" className="t7-glitch-copy is-a">
        {children}
      </span>
      <span aria-hidden="true" className="t7-glitch-copy is-b">
        {children}
      </span>
    </span>
  );
}
