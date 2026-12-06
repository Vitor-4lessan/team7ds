import { useState } from "react";
import { Link } from "react-router";
import { ChoiceGroup } from "@/components/common/ChoiceGroup";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { PageHeader } from "@/components/common/PageHeader";
import { Badge } from "@/components/common/StatusBadge";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { useBanRequests, useReviewBan } from "@/features/mod/hooks";
import { formatDateTime } from "@/lib/format";
import { usePageTitle } from "@/lib/page";
import type { BanRequestView } from "@shared/api-types";

const STATUS: Record<BanRequestView["status"], { text: string; tone: "warn" | "ok" | "neutral" | "danger" }> = {
  PENDING: { text: "Aguardando decisão", tone: "warn" },
  APPROVED: { text: "Banimento aprovado", tone: "danger" },
  REJECTED: { text: "Recusado", tone: "neutral" },
  CANCELLED: { text: "Cancelado", tone: "neutral" },
};

export default function BanRequestsPage() {
  usePageTitle("Banimentos");
  const [status, setStatus] = useState<"PENDING" | "ALL">("PENDING");
  const q = useBanRequests(status);
  const review = useReviewBan();
  const [target, setTarget] = useState<{ r: BanRequestView; decision: "APPROVE" | "REJECT" } | null>(null);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Banimentos"
        description="Subadministradores pedem; só o Fundador (ou um Administrador autorizado) decide. Banir é do clã: a pessoa continua no servidor público, sem cargos internos."
      />
      <ChoiceGroup
        id="ban-status"
        label="Mostrar"
        options={[
          { value: "PENDING" as const, label: "Pendentes" },
          { value: "ALL" as const, label: "Todos" },
        ]}
        value={status}
        onChange={setStatus}
      />
      {q.isPending ? (
        <LoadingState rows={3} />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : (q.data ?? []).length === 0 ? (
        <EmptyState title="Nenhum pedido." />
      ) : (
        <ul className="m-0 list-none space-y-4 p-0">
          {(q.data ?? []).map((r) => (
            <li key={r.id} className="t7-card space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold">
                  <Link to={`/gestao/inscricoes/${r.target.id}`}>
                    {r.target.nick} · {r.target.code}
                  </Link>
                </h2>
                <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].text}</Badge>
              </div>
              <p className="t7-help">
                Pedido por {r.requestedBy ? `${r.requestedBy.nick} (${r.requestedBy.code})` : "pessoa removida"}
                {r.division ? ` · ${r.division.name}` : ""} · {formatDateTime(r.createdAt)}
              </p>
              <p className="whitespace-pre-wrap">{r.reason}</p>
              {r.reviewedAt ? (
                <p className="t7-help">
                  Decidido por {r.reviewedBy?.nick ?? "—"} em {formatDateTime(r.reviewedAt)}
                  {r.reviewNote ? ` · ${r.reviewNote}` : ""}
                </p>
              ) : null}
              {r.canReview ? (
                <div className="flex flex-wrap gap-3">
                  <Button variant="destructive" size="sm" onClick={() => setTarget({ r, decision: "APPROVE" })}>
                    Aprovar banimento
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => setTarget({ r, decision: "REJECT" })}>
                    Recusar pedido
                  </Button>
                </div>
              ) : r.status === "PENDING" ? (
                <p className="t7-help">Você não pode decidir este pedido.</p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={target !== null}
        onOpenChange={(o) => !o && setTarget(null)}
        title={target?.decision === "APPROVE" ? "Aprovar o banimento?" : "Recusar o pedido?"}
        summary={
          target?.decision === "APPROVE" ? (
            <>
              {target.r.target.nick} será banido(a) do clã: sai da divisão, perde permissões, a sessão é encerrada e os
              cargos internos do Discord são removidos (👥 permanece). Não há desfazer pelo site.
            </>
          ) : (
            <>O pedido será encerrado e a situação de {target?.r.target.nick} não muda.</>
          )
        }
        confirmLabel={target?.decision === "APPROVE" ? "Aprovar banimento" : "Recusar pedido"}
        variant={target?.decision === "APPROVE" ? "destructive" : "outline"}
        withNote
        onConfirm={(note) =>
          review.mutateAsync({ id: target!.r.id, decision: target!.decision, ...(note ? { note } : {}) })
        }
      />
    </div>
  );
}
