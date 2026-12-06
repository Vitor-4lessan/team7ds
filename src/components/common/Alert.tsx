import { CircleCheck, CircleX, Info, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import type { Tone } from "@/lib/labels";

const ICON = { info: Info, ok: CircleCheck, warn: TriangleAlert, danger: CircleX, neutral: Info, brand: Info } as const;

/** Aviso em linha: ícone + título + texto, com borda e ícone por tom (nunca só cor). `role="alert"` só para erro. */
export function Alert({
  tone = "info",
  title,
  children,
  className,
  id,
  role,
  tabIndex,
}: {
  tone?: Tone;
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
  id?: string;
  role?: "alert" | "status";
  tabIndex?: number;
}) {
  const Icon = ICON[tone];
  return (
    <div
      id={id}
      role={role ?? (tone === "danger" ? "alert" : undefined)}
      tabIndex={tabIndex}
      data-focus-target={tabIndex === -1 ? "" : undefined}
      className={cn("t7-alert", `tone-${tone}`, className)}
    >
      <Icon aria-hidden="true" className="size-5" />
      <div className="min-w-0">
        {title ? <p className="font-semibold text-text">{title}</p> : null}
        {children ? <div className={cn("text-sm", title ? "mt-1 text-text-2" : "text-text")}>{children}</div> : null}
      </div>
    </div>
  );
}
