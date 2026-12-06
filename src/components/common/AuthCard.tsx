import type { ReactNode } from "react";
import { NavLink } from "react-router";
import { CornerBrackets } from "@/components/hud/CornerBrackets";
import { cn } from "@/lib/cn";

const tab = ({ isActive }: { isActive: boolean }) =>
  cn(
    "t7-mono -mb-px inline-flex min-h-11 items-center border-b-2 px-1 text-sm tracking-[0.08em] uppercase no-underline",
    isActive ? "border-red text-red" : "border-transparent text-text-2 hover:text-text",
  );

/** Cartão de entrada: o seletor Cadastrar/Entrar são dois links de rota (não abas) e a página atual leva `aria-current`. */
export function AuthCard({
  registerOpen,
  title,
  description,
  children,
}: {
  registerOpen: boolean;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="t7-card container-form relative p-6 md:p-8" aria-labelledby="auth-titulo">
      <CornerBrackets size={16} />
      <nav aria-label="Cadastrar ou entrar" className="mb-6 flex gap-6 border-b border-border">
        {registerOpen ? (
          <NavLink to="/recrutamento" className={tab}>
            Cadastrar
          </NavLink>
        ) : null}
        <NavLink to="/login" className={tab}>
          Entrar
        </NavLink>
      </nav>
      <h1 id="auth-titulo" className="t7-h1 t7-bar text-[1.75rem]" tabIndex={-1} data-focus-target="">
        {title}
      </h1>
      {description ? <p className="mt-3 text-sm text-text-2">{description}</p> : null}
      <div className="mt-6">{children}</div>
    </section>
  );
}
