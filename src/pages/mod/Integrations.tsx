import { useState } from "react";
import { snowflakeSchema } from "@shared/schemas";
import { LIMITS } from "@shared/constants";
import type { ModSettings } from "@shared/api-types";
import { FormField } from "@/components/common/FormField";
import { PageHeader } from "@/components/common/PageHeader";
import { Badge, StatusBadge } from "@/components/common/StatusBadge";
import { SwitchField } from "@/components/common/SwitchField";
import { ErrorState, LoadingState } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { SaveBar } from "@/features/mod/SaveBar";
import {
  useDiscordStatus,
  useModSettings,
  useModSheet,
  usePatchSettings,
  useResyncSheet,
  useRetryDiscord,
  useRetrySheet,
} from "@/features/mod/hooks";
import { useMe } from "@/features/account/hooks";
import { can } from "@/lib/permissions";
import { ApiError } from "@/lib/errors";
import { formatDateTime } from "@/lib/format";
import { welcomeCode } from "@/lib/labels";
import { usePageTitle } from "@/lib/page";

function Welcome({ s }: { s: ModSettings }) {
  const patch = usePatchSettings();
  const [enabled, setEnabled] = useState(s.welcomeEnabled);
  const [channel, setChannel] = useState(s.welcomeChannelId ?? "");
  const [text, setText] = useState(s.welcomeText ?? "");
  const body = {
    ...(enabled !== s.welcomeEnabled ? { welcomeEnabled: enabled } : {}),
    ...(channel.trim() !== (s.welcomeChannelId ?? "")
      ? { welcomeChannelId: channel.trim() === "" ? null : channel.trim() }
      : {}),
    ...(text !== (s.welcomeText ?? "") ? { welcomeText: text.trim() === "" ? null : text } : {}),
  };
  const channelErr =
    channel.trim() && channel.trim() !== (s.welcomeChannelId ?? "")
      ? snowflakeSchema.safeParse(channel).success
        ? undefined
        : "ID de canal inválido (use só números, de 17 a 20 dígitos)."
      : undefined;
  const server = (k: string) => (patch.error instanceof ApiError ? patch.error.fields?.[k] : undefined);
  const hasFieldError = patch.error instanceof ApiError && !!patch.error.fields;
  return (
    <section aria-labelledby="i-boas-vindas" className="t7-card">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 id="i-boas-vindas" className="t7-kicker">
          // 02 BOAS-VINDAS DO DISCORD
        </h2>
        <StatusBadge axis="welcome" code={welcomeCode(s.welcomeEnabled, s.welcomeLastResult)} />
      </div>
      <p className="mb-4 text-sm text-text-2">Último resultado em: {formatDateTime(s.welcomeLastAt)}</p>
      <div className="space-y-4">
        <SwitchField label="Enviar boas-vindas automaticamente" checked={enabled} onCheckedChange={setEnabled} />
        <FormField
          id="w-canal"
          label="ID do canal"
          mono
          inputMode="numeric"
          value={channel}
          onChange={(e) => setChannel(e.target.value)}
          help="De 17 a 20 dígitos."
          error={channelErr ?? server("welcomeChannelId")}
        />
        <div>
          <label htmlFor="w-texto" className="t7-label mb-2 block">
            Texto da mensagem
          </label>
          <div className="t7-field">
            <textarea
              id="w-texto"
              className="t7-input"
              maxLength={LIMITS.welcomeTextMax}
              value={text}
              onChange={(e) => setText(e.target.value)}
              aria-describedby="w-texto-ajuda"
            />
          </div>
          <p id="w-texto-ajuda" className="t7-help mt-2">
            {text.length}/{LIMITS.welcomeTextMax} · use {"{usuario}"} para mencionar a pessoa.
          </p>
          {server("welcomeText") ? <p className="t7-error mt-2">{server("welcomeText")}</p> : null}
        </div>
        <div className="border border-border bg-surface-2 p-3">
          <p className="t7-label mb-1">Prévia</p>
          <p className="whitespace-pre-wrap">{text.replaceAll("{usuario}", "@NovoMembro") || "—"}</p>
          <p className="t7-help mt-2">Prévia na tela: não envia nada ao Discord.</p>
        </div>
      </div>
      <SaveBar
        dirty={Object.keys(body).length > 0 && !channelErr}
        pending={patch.isPending}
        error={hasFieldError ? null : patch.error}
        onSave={() => patch.mutate(body)}
      />
    </section>
  );
}

const KIND_LABEL: Record<string, string> = {
  RECONCILE_MEMBER: "Sincronizar cargos",
  SEND_MESSAGE: "Mensagem automática",
  KICK_RECRUITMENT_GUEST: "Remover convidado reprovado",
  REGISTRATION_NOTICE: "Aviso de cadastro",
  ADMIN_ROLE_NOTICE: "Aviso de novo Administrador",
  SUBADMIN_ROLE_NOTICE: "Aviso de novo Subadmin",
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
  const settings = useModSettings(); // só o Fundador consegue ler (a rota exige); para os demais fica oculto
  const founder = can(me, "founder");
  const s = settings.data;
  return (
    <div className="space-y-6">
      <PageHeader title="Integrações" description="Planilha do Google, bot do Discord e boas-vindas." />
      {can(me, "viewSheetStatus") ? <SheetSection /> : null}
      {can(me, "viewDiscordStatus") ? <DiscordSection /> : null}
      {founder ? (
        settings.isPending ? (
          <LoadingState rows={3} rowClassName="h-24" />
        ) : settings.isError || !s ? (
          <ErrorState error={settings.error} onRetry={() => void settings.refetch()} />
        ) : (
          <Welcome key={JSON.stringify([s.welcomeEnabled, s.welcomeChannelId, s.welcomeText])} s={s} />
        )
      ) : null}
    </div>
  );
}
