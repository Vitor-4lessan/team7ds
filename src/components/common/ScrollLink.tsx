import { ArrowDown } from "lucide-react";
import type { VariantProps } from "class-variance-authority";
import { buttonVariants } from "@/components/ui/button";
import { scrollToId } from "@/lib/smoothScroll";

/**
 * Botão que desce devagar, com animação, até uma seção da própria página (sem trocar de rota nem de endereço).
 * É um link `#id` de verdade: sem JavaScript, o navegador faz o salto normal.
 */
export function ScrollLink({
  to,
  variant = "outline",
  arrow = true,
  children,
}: {
  to: string;
  variant?: VariantProps<typeof buttonVariants>["variant"];
  arrow?: boolean;
  children: React.ReactNode;
}) {
  return (
    <a
      href={`#${to}`}
      className={buttonVariants({ variant })}
      onClick={(e) => {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        if (scrollToId(to)) e.preventDefault();
      }}
    >
      {children}
      {arrow ? <ArrowDown aria-hidden="true" className="size-4" /> : null}
    </a>
  );
}
