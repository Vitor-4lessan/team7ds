import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import { ErrorState, ForbiddenState, LoadingState } from "@/components/common/states";
import { PageHeader } from "@/components/common/PageHeader";
import { Container } from "@/components/layout/Container";
import { useMe } from "@/features/account/hooks";
import { canOpen } from "@/lib/permissions";

/** Carregando a página inteira: um `h1` provisório (leitor de tela) e esqueletos. */
export function PageLoading() {
  return (
    <Container className="py-12">
      <h1 className="sr-only" tabIndex={-1} data-focus-target="">
        Carregando…
      </h1>
      <LoadingState rows={4} label="Carregando a página…" />
    </Container>
  );
}

/** Rota que exige sessão: sem ela, vai a `/login?from=…`. O `401` de `GET /api/me` é só "visitante". */
export function RequireSession({ children }: { children: ReactNode }) {
  const { me, isPending, isError, refetch, error } = useMe();
  const loc = useLocation();
  if (isPending) return <PageLoading />;
  if (isError) {
    return (
      <Container className="py-12">
        <h1 className="sr-only" tabIndex={-1} data-focus-target="">
          Erro ao carregar
        </h1>
        <ErrorState error={error} onRetry={() => void refetch()} />
      </Container>
    );
  }
  if (!me) return <Navigate to={`/login?from=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  return <>{children}</>;
}

/**
 * Sem direito: mostra o aviso no lugar do conteúdo, sem pedir nenhum dado. `screen` é o id da tela no menu:
 * a rota usa a MESMA regra do menu (src/lib/permissions.ts), então item oculto = rota bloqueada. O servidor decide de verdade.
 */
export function RequireScreen({ screen, children }: { screen: string; children: ReactNode }) {
  const { me } = useMe();
  if (!canOpen(me, screen))
    return (
      <div>
        <PageHeader title="Acesso restrito" />
        <ForbiddenState />
      </div>
    );
  return <>{children}</>;
}

/** Sessão + direito de abrir a tela. */
export function Guard({ screen, children }: { screen: string; children: ReactNode }) {
  return (
    <RequireSession>
      <RequireScreen screen={screen}>{children}</RequireScreen>
    </RequireSession>
  );
}

/** Com sessão, `/login` e `/recrutamento` levam ao painel. Se `GET /api/me` falhar, trata como visitante. */
export function RedirectIfSession({ children }: { children: ReactNode }) {
  const { me, isPending } = useMe();
  if (isPending) return <PageLoading />;
  if (me) return <Navigate to="/painel" replace />;
  return <>{children}</>;
}
