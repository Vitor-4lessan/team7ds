import type { DiscordLinkCode, MeResponse } from "@shared/api-types";
import { deriveKey } from "@shared/kdf";
import { useState } from "react";
import { Alert } from "@/components/common/Alert";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { PasswordField } from "@/components/common/PasswordField";
import { Badge } from "@/components/common/StatusBadge";
import { Button } from "@/components/ui/button";
import { useCreateLinkCode, useUnlinkDiscord } from "@/features/mod/hooks";
import { errorMessage } from "@/lib/errors";
import { formatDateTime } from "@/lib/format";
import { DISCORD_SYNC_LABEL } from "@/lib/permissionLabels";

/**
 * Vínculo com o Discord. O código nasce AQUI (conta autenticada) e é digitado no Discord com `/vincular`: o ID do Discord
 * vem da interação assinada pelo próprio Discord, nunca de um campo deste site. O código vale 10 minutos e é de uso único.
 */
export function DiscordLink({ me }: { me: Pick<MeResponse, "uid" | "discord"> }) {
  const create = useCreateLinkCode();
  const unlink = useUnlinkDiscord();
  const [code, setCode] = useState<DiscordLinkCode | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [password, setPassword] = useState("");
  const [pwError, setPwError] = useState<string | null>(null);
  const { linked, syncStatus } = me.discord;

  return (
    <section aria-labelledby="discord" className="t7-card">
      <p className="t7-kicker mb-2">// 03</p>
      <h2 id="discord" className="t7-h3 mb-4">
        Discord
      </h2>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Badge tone={syncStatus === "SYNCED" ? "ok" : syncStatus === "FAILED" ? "danger" : linked ? "warn" : "neutral"}>
          {DISCORD_SYNC_LABEL[syncStatus]}
        </Badge>
        {me.discord.linkedAt ? (
          <span className="t7-help">Vinculado em {formatDateTime(me.discord.linkedAt)}</span>
        ) : null}
      </div>
      {linked ? (
        <div className="space-y-3">
          <p className="text-text-2">
            Seu Discord está vinculado. Seus cargos no servidor seguem a sua situação no clã automaticamente.
          </p>
          {syncStatus === "UNLINK_PENDING" ? (
            <p className="t7-help">
              Desvinculação em andamento: os cargos serão removidos e depois o vínculo é desfeito.
            </p>
          ) : (
            <Button variant="outline" onClick={() => setConfirming(true)}>
              Desvincular
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-text-2">
            Vincule para que o bot ajuste seus cargos (clã, divisão) sozinho. Nada é feito por nome: só por este código.
          </p>
          {code ? (
            <Alert tone="ok" title="Seu código (aparece só agora)">
              <p className="t7-mono text-2xl tracking-widest" aria-live="polite">
                {code.code}
              </p>
              <p className="mt-2 text-sm">
                No servidor do clã, digite <span className="t7-mono">/vincular codigo:{code.code}</span>. Vale até{" "}
                {formatDateTime(code.expiresAt)} e só funciona uma vez.
              </p>
            </Alert>
          ) : null}
          <Button
            variant="outline"
            loading={create.isPending}
            loadingText="Gerando…"
            onClick={() => create.mutate(undefined, { onSuccess: setCode })}
          >
            {code ? "Gerar outro código" : "Gerar código de vínculo"}
          </Button>
          {create.error ? <Alert tone="danger">{errorMessage(create.error)}</Alert> : null}
        </div>
      )}
      <ConfirmDialog
        open={confirming}
        onOpenChange={(o) => {
          setConfirming(o);
          if (!o) {
            setPassword("");
            setPwError(null);
          }
        }}
        title="Desvincular o Discord?"
        summary={
          <div className="space-y-3">
            <p>O bot remove seus cargos internos do servidor e depois desfaz o vínculo. Confirme com a sua senha.</p>
            <PasswordField
              id="unlink-senha"
              label="Senha"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              error={pwError ?? undefined}
              autoComplete="current-password"
            />
          </div>
        }
        confirmLabel="Desvincular"
        variant="destructive"
        onConfirm={async () => {
          if (password.length === 0) {
            setPwError("Digite a sua senha.");
            throw new Error("senha ausente");
          }
          setPwError(null);
          const key = await deriveKey(password, me.uid);
          await unlink.mutateAsync(key);
        }}
      />
    </section>
  );
}
