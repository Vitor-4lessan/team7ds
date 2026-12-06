import { Ban, CircleAlert, Inbox, RefreshCw, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/cn";
import { ApiError, errorMessage } from "@/lib/errors";

/** Esqueleto no formato do conteúdo (sem pular o layout). Anunciado como "Carregando…" para leitores de tela. */
export function LoadingState({
  rows = 3,
  label = "Carregando…",
  className,
  rowClassName = "h-16",
}: {
  rows?: number;
  label?: string;
  className?: string;
  rowClassName?: string;
}) {
  return (
    <div role="status" aria-busy="true" className={cn("space-y-3", className)}>
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className={rowClassName} />
      ))}
    </div>
  );
}

function StateBox({
  icon: Icon,
  title,
  children,
  action,
  className,
}: {
  icon: LucideIcon;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("t7-card flex flex-col items-center gap-3 py-10 text-center", className)}>
      <Icon aria-hidden="true" className="size-8 text-text-3" />
      <h2 className="t7-h3">{title}</h2>
      {children ? <div className="max-w-[60ch] text-sm text-text-2">{children}</div> : null}
      {action}
    </div>
  );
}

export function EmptyState({
  title = "Nada por aqui ainda.",
  children,
  action,
  className,
}: {
  title?: string;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <StateBox icon={Inbox} title={title} action={action} className={className}>
      {children}
    </StateBox>
  );
}

const SPECIFIC = new Set(["FORBIDDEN", "NOT_FOUND", "RATE_LIMITED", "ACCOUNT_BLOCKED", "UNAUTHENTICATED"]);

/** Falha ao carregar: mensagem específica quando o servidor explicou; senão, texto genérico, e "Tentar de novo". */
export function ErrorState({
  error,
  onRetry,
  title = "Não foi possível carregar.",
  className,
}: {
  error?: unknown;
  onRetry?: () => void;
  title?: string;
  className?: string;
}) {
  const specific = error instanceof ApiError && SPECIFIC.has(error.code);
  return (
    <div role="alert" className={cn("t7-card flex flex-col items-center gap-3 py-10 text-center", className)}>
      <CircleAlert aria-hidden="true" className="size-8 text-danger" />
      <h2 className="t7-h3">{title}</h2>
      <p className="max-w-[60ch] text-sm text-text-2">
        {specific ? errorMessage(error) : "Confira sua conexão e tente de novo."}
      </p>
      {onRetry ? (
        <Button variant="outline" onClick={onRetry}>
          <RefreshCw aria-hidden="true" className="size-4" />
          Tentar de novo
        </Button>
      ) : null}
    </div>
  );
}

export function ForbiddenState({ className }: { className?: string }) {
  return (
    <StateBox icon={Ban} title="Você não tem permissão para isso." className={className}>
      Esta área é restrita. Se você precisa dela, procure a equipe do clã.
    </StateBox>
  );
}
