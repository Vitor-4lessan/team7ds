import type { CSSProperties } from "react";
import { cn } from "@/lib/cn";

/** Quatro cantos de enquadramento. Com `lock`, só aparecem (deslizando) no hover/foco do cartão `.t7-lock`. */
export function CornerBrackets({
  size = 10,
  lock = false,
  className,
}: {
  size?: number;
  lock?: boolean;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn("t7-corners", lock && "is-lock", className)}
      style={{ "--cb": `${size}px` } as CSSProperties}
    >
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}
