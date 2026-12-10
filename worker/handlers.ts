// Manipuladores do Worker, compartilhados pelos três pontos de entrada:
//   worker/index.ts       → desenvolvimento, testes e e2e (site + API + crons no mesmo Worker)
//   worker/pages-entry.ts → produção: site + API no projeto Pages "team7ds" (https://team7ds.pages.dev) — só `fetch`
//   worker/cron-entry.ts  → produção: Worker "team7ds-cron" — só `scheduled` (o Pages não tem Cron Triggers)
// Os módulos de entrada só podem exportar o manipulador padrão (o workerd recusa outras exportações); por isso a lógica fica aqui.
import { createApp } from "./app";
import type { Bindings } from "./env";
import { CRON_CLEANUP, CRON_OUTBOX } from "./crons";
import { cleanup } from "./jobs/cleanup";
import { processOutbox } from "./jobs/outbox";
import { processPush } from "./jobs/push";
import { reconcile } from "./jobs/reconcile";

const app = createApp();

export const handleFetch = (request: Request, env: Cloudflare.Env, ctx: ExecutionContext) =>
  app.fetch(request, env, ctx);

// Três gatilhos (o plano gratuito permite 5). Cada INVOCAÇÃO tem o seu próprio limite de 50 chamadas (subrequests, D1 incluído),
// por isso a recuperação e o envio à planilha rodam em invocações separadas, defasadas em 1 minuto:
//   */5 * * * *                      → reconcile (pares fila↔vaga, fila de espera, avisos, tarefas Discord órfãs)
//   1,6,11,…,56 * * * *              → envio à planilha (outbox) e das notificações push
//   0 6 * * *                        → limpeza diária (03:00 de Brasília)
// Os textos ficam em worker/crons.ts e precisam ser IGUAIS aos de wrangler.jsonc (conferido por teste).
export async function handleScheduled(controller: ScheduledController, env: Cloudflare.Env, ctx: ExecutionContext) {
  const e = env as unknown as Bindings;
  if (controller.cron === CRON_CLEANUP) {
    ctx.waitUntil(cleanup(e));
    return;
  }
  if (controller.cron === CRON_OUTBOX) {
    // planilha e push no mesmo gatilho; uma falha não derruba a outra
    ctx.waitUntil(
      (async () => {
        await processOutbox(e).catch(() => undefined);
        try {
          await processPush(e);
        } catch (err) {
          console.error(JSON.stringify({ job: "push", internalError: err instanceof Error ? err.name : "Error" }));
        }
      })(),
    );
    return;
  }
  ctx.waitUntil(
    (async () => {
      try {
        await reconcile(e);
      } catch (err) {
        // Só o tipo do erro (a mensagem pode ter trechos de SQL).
        console.error(JSON.stringify({ job: "reconcile", internalError: err instanceof Error ? err.name : "Error" }));
      }
    })(),
  );
}
