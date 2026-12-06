import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** Legenda HUD em mono. Decorativa por padrão (`aria-hidden`); passe `decorative={false}` quando for informação. */
export function HudCaption({
  children,
  decorative = true,
  className,
}: {
  children: ReactNode;
  decorative?: boolean;
  className?: string;
}) {
  return (
    <p className={cn("t7-hud", className)} aria-hidden={decorative || undefined}>
      {children}
    </p>
  );
}
