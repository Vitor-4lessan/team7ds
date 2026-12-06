import { useEffect, useRef } from "react";
import { FlowField } from "@/lib/fx/flowField";
import { useFinePointer, useReducedMotion } from "@/lib/media";

/**
 * Canvas 2D fixo atrás do conteúdo. Em movimento reduzido desenha um único quadro estático; no toque não há
 * interação; nas áreas da equipe fica no nível baixo e com metade da opacidade. Sem canvas 2D (jsdom), não faz nada.
 */
export default function BackgroundFx({ staff = false }: { staff?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion();
  const fine = useFinePointer();

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let field: FlowField | null = null;
    try {
      field = FlowField.create(canvas, { reducedMotion: reduced, interactive: fine && !reduced, staff });
    } catch {
      field = null;
    }
    return () => field?.destroy();
  }, [reduced, fine, staff]);

  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      tabIndex={-1}
      className="t7-fx-layer"
      style={{ zIndex: 0, opacity: staff ? 0.5 : 1 }}
    />
  );
}
