import { Crosshair } from "./Crosshair";
import { CornerBrackets } from "./CornerBrackets";

/**
 * Regra do clã em cartão compacto (número, título e texto integral do README), para as 10 regras caberem numa tela:
 * 2 colunas no celular, 5 no desktop. No hover: trava de alvo (cantos e mira girando).
 */
export function RuleCard({ n, title, text }: { n: number; title: string; text: string }) {
  return (
    <article className="t7-card t7-card-compact t7-lock h-full">
      <CornerBrackets lock />
      <div className="mb-1 flex items-start justify-between gap-2">
        <h3 className="t7-h3 flex items-start gap-1.5 text-[0.8125rem] leading-tight sm:text-base">
          <Crosshair size={14} className="mt-0.5 hidden shrink-0 text-red sm:block" />
          {title}
        </h3>
        <span
          aria-hidden="true"
          className="t7-mono hidden shrink-0 text-[0.6875rem] tracking-[0.12em] text-text-3 sm:inline"
        >
          {String(n).padStart(2, "0")}
        </span>
      </div>
      <p className="text-xs leading-snug text-text-2 sm:text-[0.8125rem]">{text}</p>
    </article>
  );
}
