import { CircleCheck, CircleDashed, CircleX, Clock, Info, Target, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { statusEntry, type Axis, type Tone } from "@/lib/labels";

const TONE_ICON: Record<Tone, LucideIcon> = {
  neutral: CircleDashed,
  info: Info,
  ok: CircleCheck,
  warn: Clock,
  danger: CircleX,
  brand: Target,
};

/** Etiqueta de estado: ícone + texto + borda. A cor é só reforço; código desconhecido vira "Estado desconhecido". */
export function StatusBadge({
  axis,
  code,
  className,
}: {
  axis: Axis;
  code: string | null | undefined;
  className?: string;
}) {
  const { text, tone } = statusEntry(axis, code);
  return (
    <Badge tone={tone} className={className}>
      {text}
    </Badge>
  );
}

export function Badge({
  tone = "neutral",
  children,
  className,
}: {
  tone?: Tone;
  children: ReactNode;
  className?: string;
}) {
  const Icon = TONE_ICON[tone];
  return (
    <span className={cn("t7-badge", `tone-${tone}`, className)}>
      <Icon aria-hidden="true" className="size-3.5 flex-none" />
      {children}
    </span>
  );
}
