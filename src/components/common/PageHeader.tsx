import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** Cabeçalho de página: o `h1` (um por página) recebe o foco ao trocar de rota. */
export function PageHeader({
  kicker,
  title,
  description,
  actions,
  className,
}: {
  kicker?: string;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("mb-6 flex flex-wrap items-end justify-between gap-4", className)}>
      <div className="min-w-0">
        {kicker ? <p className="t7-kicker mb-2">{kicker}</p> : null}
        <h1 className="t7-h1 t7-bar" tabIndex={-1} data-focus-target="">
          {title}
        </h1>
        {description ? <div className="mt-3 max-w-[68ch] text-text-2">{description}</div> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-3">{actions}</div> : null}
    </header>
  );
}
