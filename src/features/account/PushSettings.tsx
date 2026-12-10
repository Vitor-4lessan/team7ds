import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Alert } from "@/components/common/Alert";
import { Badge } from "@/components/common/StatusBadge";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/errors";
import { currentSubscription, isIos, isStandalone, pushSupported, subscribeDevice } from "@/lib/push";

const KEY = ["push", "config"] as const;

/**
 * Avisos como notificação do navegador (Windows, Android e iPhone com o site instalado). Depende da permissão da pessoa.
 * O texto da notificação é genérico ("Você tem um aviso novo"): os detalhes só aparecem no site, depois do login.
 */
export function PushSettings() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const supported = pushSupported();
  const iosNeedsInstall = isIos() && !isStandalone();

  const config = useQuery({
    queryKey: KEY,
    enabled: supported,
    queryFn: async () => {
      const sub = await currentSubscription();
      return api.pushConfig(sub?.endpoint ?? null);
    },
  });

  // O servidor ainda não tem as chaves: o recurso fica fora da tela (nada quebra).
  if (config.data && !config.data.enabled) return null;

  async function enable() {
    if (!config.data?.publicKey) return;
    setBusy(true);
    setError(null);
    try {
      const sub = await subscribeDevice(config.data.publicKey);
      const keys = sub.keys;
      if (!sub.endpoint || !keys?.["p256dh"] || !keys["auth"]) throw new Error("INVALID_SUBSCRIPTION");
      await api.pushSubscribe({ endpoint: sub.endpoint, keys: { p256dh: keys["p256dh"], auth: keys["auth"] } });
      await qc.invalidateQueries({ queryKey: KEY });
    } catch (e) {
      setError(
        e instanceof Error && e.message === "PERMISSION_DENIED"
          ? "A permissão foi negada. Libere as notificações deste site nas configurações do navegador e tente de novo."
          : errorMessage(e),
      );
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    setError(null);
    try {
      const sub = await currentSubscription();
      if (sub) {
        await api.pushUnsubscribe(sub.endpoint);
        await sub.unsubscribe();
      }
      await qc.invalidateQueries({ queryKey: KEY });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const subscribed = config.data?.subscribed === true;
  const denied = supported && typeof Notification !== "undefined" && Notification.permission === "denied";

  return (
    <section aria-labelledby="notificacoes" className="t7-card">
      <p className="t7-kicker mb-2">// 05</p>
      <h2 id="notificacoes" className="t7-h3 mb-4">
        Notificações no aparelho
      </h2>
      <p className="mb-4 text-text-2">
        Receba um aviso no Windows ou no celular quando houver algo para você ver ou decidir. A notificação só diz que
        há um aviso novo; os detalhes aparecem aqui no site, depois do login.
      </p>
      {!supported || iosNeedsInstall ? (
        <Alert
          tone="info"
          title={iosNeedsInstall ? "No iPhone, instale o site primeiro" : "Este navegador não oferece notificações"}
        >
          {iosNeedsInstall ? (
            <p>
              No Safari, toque em Compartilhar e em &quot;Adicionar à Tela de Início&quot;. Abra o 7DS pelo ícone novo e
              ative os avisos aqui. Precisa do iOS 16.4 ou mais novo.
            </p>
          ) : (
            <p>Use um navegador atual (Chrome, Edge, Firefox ou Safari) para ativar os avisos.</p>
          )}
        </Alert>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <Badge tone={subscribed ? "ok" : "neutral"}>
              {subscribed ? "Ativadas neste aparelho" : "Desativadas neste aparelho"}
            </Badge>
            {subscribed ? (
              <Button variant="outline" loading={busy} loadingText="Desativando…" onClick={() => void disable()}>
                Desativar
              </Button>
            ) : (
              <Button
                loading={busy}
                loadingText="Ativando…"
                disabled={!config.data || denied}
                onClick={() => void enable()}
              >
                Ativar notificações
              </Button>
            )}
          </div>
          {denied ? (
            <p className="t7-help">
              As notificações deste site estão bloqueadas no navegador. Libere-as nas configurações do site.
            </p>
          ) : null}
          <p className="t7-help">Vale para este navegador/aparelho. Em outro aparelho, ative de novo.</p>
        </div>
      )}
      {error ? (
        <Alert tone="danger" className="mt-3">
          {error}
        </Alert>
      ) : null}
    </section>
  );
}
