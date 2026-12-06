import type { NotificationTab } from "@shared/constants";
import { useState } from "react";
import { Link } from "react-router";
import { ChoiceGroup } from "@/components/common/ChoiceGroup";
import { PageHeader } from "@/components/common/PageHeader";
import { Badge } from "@/components/common/StatusBadge";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/states";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { useNotifications, useReadNotification, useResolveNotification } from "@/features/mod/hooks";
import { formatDateTime } from "@/lib/format";
import { usePageTitle } from "@/lib/page";
import type { NotificationItem } from "@shared/api-types";

const TABS: Array<{ value: NotificationTab; label: string }> = [
  { value: "PENDING", label: "Pendentes" },
  { value: "READ", label: "Lidas" },
  { value: "RESOLVED", label: "Resolvidas" },
];

/** Só caminhos internos (o servidor também recusa qualquer outro formato). */
const safePath = (p: string) => (p.startsWith("/") && !p.startsWith("//") ? p : "/gestao");

function Item({ n, onResolve }: { n: NotificationItem; onResolve: (n: NotificationItem) => void }) {
  const read = useReadNotification();
  return (
    <li className="t7-card space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">{n.title}</h2>
        <Badge tone={n.resolvedAt ? "ok" : n.readAt ? "neutral" : "warn"}>
          {n.resolvedAt ? "Resolvida" : n.readAt ? "Lida" : "Pendente"}
        </Badge>
      </div>
      <p className="text-text-2">{n.summary}</p>
      {n.resolutionNote ? <p className="t7-help">Nota: {n.resolutionNote}</p> : null}
      <p className="t7-mono text-xs text-text-2">{formatDateTime(n.createdAt)}</p>
      <div className="flex flex-wrap gap-3">
        <Link
          to={safePath(n.targetPath)}
          className="t7-btn t7-btn-outline t7-btn-sm no-underline"
          onClick={() => !n.readAt && read.mutate(n.id)}
        >
          Abrir
        </Link>
        {!n.readAt && !n.resolvedAt ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => read.mutate(n.id)}
            loading={read.isPending}
            loadingText="Marcando…"
          >
            Marcar como lida
          </Button>
        ) : null}
        {n.canResolve ? (
          <Button size="sm" variant="outline" onClick={() => onResolve(n)}>
            Resolver
          </Button>
        ) : null}
      </div>
    </li>
  );
}

export default function NotificationsPage() {
  usePageTitle("Notificações");
  const [tab, setTab] = useState<NotificationTab>("PENDING");
  const q = useNotifications(tab);
  const resolve = useResolveNotification();
  const [target, setTarget] = useState<NotificationItem | null>(null);
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Notificações"
        description="Avisos que pedem ação. Resolver um aviso não apaga nada do histórico."
      />
      <ChoiceGroup id="aba" label="Mostrar" options={TABS} value={tab} onChange={setTab} />
      {q.isPending ? (
        <LoadingState rows={3} />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState title={tab === "PENDING" ? "Nenhuma pendência." : "Nada nesta aba."} />
      ) : (
        <ul className="m-0 list-none space-y-4 p-0">
          {items.map((n) => (
            <Item key={n.id} n={n} onResolve={setTarget} />
          ))}
        </ul>
      )}
      {q.hasNextPage ? (
        <Button
          variant="outline"
          onClick={() => void q.fetchNextPage()}
          loading={q.isFetchingNextPage}
          loadingText="Carregando…"
        >
          Carregar mais
        </Button>
      ) : null}
      <ConfirmDialog
        open={target !== null}
        onOpenChange={(o) => !o && setTarget(null)}
        title="Resolver este aviso?"
        summary={
          target ? <>“{target.title}” sairá das pendências de todos que o receberam. O histórico permanece.</> : null
        }
        confirmLabel="Marcar como resolvido"
        withNote
        onConfirm={(note) => resolve.mutateAsync({ id: target!.id, ...(note ? { note } : {}) })}
      />
    </div>
  );
}
