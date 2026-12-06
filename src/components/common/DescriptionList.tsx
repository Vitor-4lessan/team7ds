import { Lock } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** Pares rótulo/valor (`<dl>`), em 2 colunas a partir de 480 px. */
export function DescriptionList({
  items,
  className,
}: {
  items: Array<{ label: string; value: ReactNode; mono?: boolean }>;
  className?: string;
}) {
  return (
    <dl className={cn("grid gap-x-8 gap-y-4 sm:grid-cols-2", className)}>
      {items.map((it) => (
        <div key={it.label} className="min-w-0">
          <dt className="t7-kicker">{it.label}</dt>
          <dd className={cn("mt-1 break-words", it.mono && "t7-mono")}>{it.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Campo que o cargo não pode ver: cadeado + "Oculto" (nunca vazio nem sumido). */
export function Hidden() {
  return (
    <span className="inline-flex items-center gap-1.5 text-text-3">
      <Lock aria-hidden="true" className="size-4" />
      Oculto
    </span>
  );
}
