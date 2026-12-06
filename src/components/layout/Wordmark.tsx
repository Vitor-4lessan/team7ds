import { GlitchText } from "@/components/fx/GlitchText";
import { cn } from "@/lib/cn";

export type WordmarkSize = "hero" | "header" | "footer";

/**
 * Logotipo só de tipografia e bordas: 7DS em Oxanium 800 com contorno claro entre colchetes duplos desenhados com CSS,
 * e "E-SPORTS" em vermelho. `aria-label` no conjunto; os pedaços são decorativos. `glitch` liga o efeito controlado.
 */
export function Wordmark({ size = "header", glitch = false }: { size?: WordmarkSize; glitch?: boolean }) {
  const mark = (
    <span role="img" aria-label="7DS E-SPORTS" className={cn("t7-wm", `t7-wm-${size}`)}>
      <span className="t7-wm-row" aria-hidden="true">
        <span className="t7-wm-br" />
        <span className="t7-wm-letters">7DS</span>
        <span className="t7-wm-br is-r" />
      </span>
      {size !== "header" ? (
        <span className="t7-wm-sub" aria-hidden="true">
          E-SPORTS
        </span>
      ) : null}
    </span>
  );
  return glitch ? (
    <GlitchText durationMs={size === "hero" ? 300 : 120} onLoad={size === "hero"}>
      {mark}
    </GlitchText>
  ) : (
    mark
  );
}
