import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router";
import type { EvaluationPlatformBoard, EvaluationQueueItem, EvaluationSlotView } from "@shared/api-types";
import { Alert } from "@/components/common/Alert";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { DataTable, type Column } from "@/components/common/DataTable";
import { PageHeader } from "@/components/common/PageHeader";
import { Badge, StatusBadge } from "@/components/common/StatusBadge";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { useMe } from "@/features/account/hooks";
import { useReleaseSlot, useStaffEvaluation } from "@/features/staff/hooks";
import { formatDateTime } from "@/lib/format";
import { EVAL_PLATFORM } from "@/lib/labels";
import { can } from "@/lib/permissions";
import { usePageTitle } from "@/lib/page";

const QUEUE_COLUMNS: Column<EvaluationQueueItem>[] = [
  { key: "pos", header: "Posição", cell: (r) => <span className="t7-mono">{r.position}</span> },
  { key: "code", header: "Código", primary: true, cell: (r) => <span className="t7-mono">{r.code}</span> },
  { key: "nick", header: "Nick", cell: (r) => r.nick },
  { key: "since", header: "Desde", cell: (r) => formatDateTime(r.since) },
];

function SlotRow({
  s,
  canRelease,
  onRelease,
}: {
  s: EvaluationSlotView;
  canRelease: boolean;
  onRelease: (s: EvaluationSlotView) => void;
}) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 border border-border p-3">
      <div className="min-w-0">
        <p className="font-semibold">{s.name}</p>
        {s.occupant ? (
          <p className="t7-mono text-xs text-text-2">
            {s.occupant.code} · {s.occupant.nick}
            {s.occupant.joinedMarked ? <span className="ml-2 text-ok">Já entrei ✓</span> : null}
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {s.enabled && s.state === "AVAILABLE" && !s.hasInvite ? (
          <Badge tone="warn">Sem link de convite</Badge>
        ) : (
          <StatusBadge axis="slot" code={s.enabled ? s.state : "DISABLED"} />
        )}
        {canRelease && s.state === "WAITING_RELEASE" ? (
          <Button variant="outline" size="sm" onClick={() => onRelease(s)}>
            Confirmar liberação
          </Button>
        ) : null}
      </div>
    </li>
  );
}

/** Explica por que a fila não anda: plataforma pausada, ou vagas "Disponível" que ainda não têm link de convite. */
function QueueNotice({ board, canConfigure }: { board: EvaluationPlatformBoard; canConfigure: boolean }) {
  const waiting = board.queue.length;
  if (waiting === 0) return null;
  const who = waiting === 1 ? "1 pessoa está" : `${waiting} pessoas estão`;
  if (!board.enabled)
    return (
      <Alert tone="warn" title="Encaminhamento pausado">
        {who} na fila, mas esta plataforma está pausada: ninguém recebe vaga até ela ser religada
        {canConfigure ? " em Configurações (Fundador)." : ". Avise o Fundador."}
      </Alert>
    );
  const free = board.slots.filter((s) => s.enabled && s.state === "AVAILABLE");
  if (free.length > 0 && !free.some((s) => s.hasInvite))
    return (
      <Alert tone="warn" title="As vagas livres estão sem link de convite">
        {who} na fila, mas uma vaga só é entregue quando tem link de convite.{" "}
        {canConfigure ? (
          <>
            Cadastre o link em{" "}
            <Link to="/gestao/configuracoes" className="underline underline-offset-4">
              Configurações › Vagas
            </Link>
            .
          </>
        ) : (
          "Avise o Fundador para cadastrar o link."
        )}
      </Alert>
    );
  return null;
}

function Board({
  kind,
  board,
  canRelease,
  canConfigure,
  onRelease,
}: {
  kind: "WHATSAPP" | "DISCORD";
  board: EvaluationPlatformBoard;
  canRelease: boolean;
  canConfigure: boolean;
  onRelease: (s: EvaluationSlotView) => void;
}) {
  return (
    <section aria-labelledby={`b-${kind}`} className="t7-card space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={`b-${kind}`} className="t7-h2">
          {EVAL_PLATFORM[kind]}
        </h2>
        <Badge tone={board.enabled ? "ok" : "warn"}>{board.enabled ? "Encaminhando" : "Pausado"}</Badge>
      </div>
      <QueueNotice board={board} canConfigure={canConfigure} />
      <div>
        <h3 className="t7-kicker mb-3">// FILA</h3>
        <DataTable
          caption={`Fila de ${EVAL_PLATFORM[kind]}`}
          columns={QUEUE_COLUMNS}
          rows={board.queue}
          getKey={(r) => r.attemptId}
          rowHref={(r) => `/gestao/inscricoes/${r.playerId}`}
          empty={<EmptyState title="Fila vazia." />}
        />
      </div>
      <div>
        <h3 id={kind === "WHATSAPP" ? "vagas" : undefined} className="t7-kicker mb-3">
          // VAGAS
        </h3>
        <ul className="m-0 list-none space-y-2 p-0">
          {board.slots.map((s) => (
            <SlotRow key={s.id} s={s} canRelease={canRelease} onRelease={onRelease} />
          ))}
        </ul>
      </div>
    </section>
  );
}

export default function EvaluationsPage() {
  usePageTitle("Avaliações");
  const { me } = useMe();
  const q = useStaffEvaluation();
  const release = useReleaseSlot();
  const [slot, setSlot] = useState<EvaluationSlotView | null>(null);
  const { hash } = useLocation();

  useEffect(() => {
    if (q.data && hash === "#vagas") document.getElementById("vagas")?.scrollIntoView({ block: "start" });
  }, [q.data, hash]);

  return (
    <div>
      <PageHeader
        title="Avaliações"
        description="Filas e vagas do teste, por plataforma. Os resultados são registrados no detalhe de cada inscrição."
      />
      {q.isPending ? (
        <LoadingState rows={3} rowClassName="h-40" />
      ) : q.isError || !q.data ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
          {(["WHATSAPP", "DISCORD"] as const).map((k) => (
            <Board
              key={k}
              kind={k}
              board={q.data[k]}
              canRelease={can(me, "manageRecruitmentSlots")}
              canConfigure={can(me, "founder")}
              onRelease={setSlot}
            />
          ))}
        </div>
      )}
      <ConfirmDialog
        open={slot !== null}
        onOpenChange={(o) => !o && setSlot(null)}
        title={`Confirmar a liberação de ${slot?.name ?? "a vaga"}?`}
        summary="A vaga voltará a ficar disponível e o próximo da fila será chamado."
        confirmLabel="Confirmar liberação"
        onConfirm={() => (slot ? release.mutateAsync(slot.id) : Promise.resolve())}
      />
    </div>
  );
}
