import { cn } from "@/lib/cn";

export type RecruitmentView = "loading" | "open" | "closed" | "unavailable";

const COPY: Record<RecruitmentView, { text: string; tone: string }> = {
  loading: { text: "Verificando…", tone: "tone-neutral" },
  open: { text: "Inscrições abertas", tone: "tone-ok" },
  closed: { text: "Inscrições fechadas", tone: "tone-danger" },
  unavailable: { text: "Status indisponível", tone: "tone-warn" },
};

/** Situação do recrutamento: ponto pulsante + texto (nunca só cor). */
export function RecruitmentPill({ state, className }: { state: RecruitmentView; className?: string }) {
  const { text, tone } = COPY[state];
  return (
    <span className={cn("t7-pill", tone, className)}>
      <span aria-hidden="true" className={cn("t7-dot", state === "open" && "t7-pulse")} />
      {text}
    </span>
  );
}
