import { PageHeader } from "@/components/common/PageHeader";
import { Badge, StatusBadge } from "@/components/common/StatusBadge";
import { ErrorState, LoadingState } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { useDiscordStatus, useModSheet, useResyncSheet, useRetryDiscord, useRetrySheet } from "@/features/mod/hooks";
import { useMe } from "@/features/account/hooks";
import { can } from "@/lib/permissions";
import { formatDateTime } from "@/lib/format";
import { usePageTitle } from "@/lib/page";

const KIND_LABEL: Record<string, string> = {
  RECONCILE_MEMBER: "Sincronizar cargos",
  SEND_MESSAGE: "Mensagem automática",
  KICK_RECRUITMENT_GUEST: "Remover convidado reprovado",
  REGISTRATION_NOTICE: "Aviso de cadastro",
  ADMIN_ROLE_NOTICE: "Aviso de novo Administrador",
  SUBADMIN_ROLE_NOTICE: "Aviso de novo Subadmin",
  DIVISION_CREATE: "Criar categoria, canais e cargos da divisão",
  DIVISION_DELETE: "Apagar categoria, canais e cargos da divisão",
};
const JOB_STATUS: Record<string, { text: string; tone: "ok" | "warn" | "danger" | "neutral" }> = {
  PENDING: { text: "Na fila", tone: "neutral" },
  PROCESSING: { text: "Em andamento", tone: "warn" },
  SENT: { text: "Concluída", tone: "ok" },
  FAILED: { text: "Falhou (vai repetir)", tone: "warn" },
  DEAD: { text: "Parou com erro", tone: "danger" },
};

function SheetSection() {
  const { me } = useMe();
  const sheet = useModSheet();
  const retry = useRetrySheet();
  const resync = useResyncSheet();
  return (
    <section aria-labelledby="i-planilha" className="t7-card">
      <h2 id="i-planilha" className="t7-kicker mb-4">
        // PLANILHA DO GOOGLE (Membros · Divisões · Histórico)
      </h2>
      {sheet.isPending ? (
        <LoadingState rows={2} />
      ) : sheet.isError || !sheet.data ? (
        <ErrorState error={sheet.error} onRetry={() => void sheet.refetch()} />
      ) : (
        <div className="space-y-4">
          <StatusBadge axis="sheet" code={sheet.data.status} />
          <dl className="grid gap-4 sm:grid-cols-3">
            <div>
              <dt className="t7-kicker">Último envio com sucesso</dt>
              <dd className="mt-1">{sheet.data.lastOkAt ? formatDateTime(sheet.data.lastOkAt) : "Nunca"}</dd>
            </div>
            <div>
              <dt className="t7-kicker">Pendências</dt>
              <dd className="t7-mono mt-1">{sheet.data.pending}</dd>
            </div>
            <div>
              <dt className="t7-kicker">Envios com falha</dt>
              <dd className="t7-mono mt-1">{sheet.data.failed}</dd>
            </div>
          </dl>
          {sheet.data.lastError && (sheet.data.pending > 0 || sheet.data.failed > 0) ? (
            <p className="t7-help">
              Último motivo informado: <span className="t7-mono">{sheet.data.lastError}</span>
            </p>
          ) : null}
          <div className="flex flex-wrap gap-3">
            {can(me, "retrySheetSync") ? (
              <Button
                variant="outline"
                loading={retry.isPending}
                loadingText="Tentando…"
                onClick={() => retry.mutate()}
              >
                Tentar novamente
              </Button>
            ) : null}
            {can(me, "manageIntegrations") ? (
              <Button
                variant="ghost"
                loading={resync.isPending}
                loadingText="Enfileirando…"
                onClick={() => resync.mutate()}
              >
                Reconstruir a planilha (reenviar tudo)
              </Button>
            ) : null}
          </div>
          {retry.error ? <p className="t7-error">Não foi possível tentar de novo agora.</p> : null}
        </div>
      )}
    </section>
  );
}

function DiscordSection() {
  const { me } = useMe();
  const q = useDiscordStatus();
  const retry = useRetryDiscord();
  const d = q.data;
  return (
    <section aria-labelledby="i-discord" className="t7-card">
      <h2 id="i-discord" className="t7-kicker mb-4">
        // BOT DO DISCORD
      </h2>
      {q.isPending ? (
        <LoadingState rows={2} />
      ) : q.isError || !d ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <Badge tone={d.botOnline ? (d.state === "DEGRADED" ? "warn" : "ok") : "danger"}>
              {d.botOnline ? (d.state === "DEGRADED" ? "Online, configuração incompleta" : "Online") : "Offline"}
            </Badge>
            {d.version ? <span className="t7-mono text-xs text-text-2">versão {d.version}</span> : null}
          </div>
          <dl className="grid gap-4 sm:grid-cols-3">
            <div>
              <dt className="t7-kicker">Último sinal do bot</dt>
              <dd className="mt-1">{d.lastSeenAt ? formatDateTime(d.lastSeenAt) : "Nunca"}</dd>
            </div>
            <div>
              <dt className="t7-kicker">Última sincronização de cargos</dt>
              <dd className="mt-1">{d.lastRoleSyncAt ? formatDateTime(d.lastRoleSyncAt) : "Nunca"}</dd>
            </div>
            <div>
              <dt className="t7-kicker">Último aviso à equipe</dt>
              <dd className="mt-1">{d.lastAdminNoticeAt ? formatDateTime(d.lastAdminNoticeAt) : "Nunca"}</dd>
            </div>
          </dl>
          <p className="t7-mono text-sm">
            Fila: {d.counts.pending} pendentes · {d.counts.processing} em andamento · {d.counts.failed} com falha ·{" "}
            {d.counts.dead} paradas
            {d.lastErrorCode ? ` · último erro: ${d.lastErrorCode}` : ""}
          </p>
          {d.recent.length > 0 ? (
            <ul className="m-0 list-none space-y-1 p-0 text-sm">
              {d.recent.map((j) => (
                <li key={j.id} className="flex flex-wrap items-center gap-2">
                  <Badge tone={JOB_STATUS[j.status]?.tone ?? "neutral"}>{JOB_STATUS[j.status]?.text ?? j.status}</Badge>
                  <span>{KIND_LABEL[j.kind] ?? j.kind}</span>
                  {j.player ? <span className="t7-mono text-xs">{j.player.code}</span> : null}
                  {j.lastErrorCode ? <span className="t7-mono text-xs text-danger">{j.lastErrorCode}</span> : null}
                  <span className="t7-help">{formatDateTime(j.createdAt)}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {can(me, "retryDiscordJobs") && d.counts.dead + d.counts.failed > 0 ? (
            <Button
              variant="outline"
              loading={retry.isPending}
              loadingText="Reenfileirando…"
              onClick={() => retry.mutate(undefined)}
            >
              Tentar de novo as tarefas com falha
            </Button>
          ) : null}
        </div>
      )}
    </section>
  );
}

export default function IntegrationsPage() {
  usePageTitle("Integrações");
  const { me } = useMe();
  return (
    <div className="space-y-6">
      <PageHeader title="Integrações" description="Planilha do Google e bot do Discord." />
      {can(me, "viewSheetStatus") ? <SheetSection /> : null}
      {can(me, "viewDiscordStatus") ? <DiscordSection /> : null}
    </div>
  );
}
