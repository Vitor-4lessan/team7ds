import { Hono } from "hono";
import { discordRetrySchema } from "../../../shared/schemas";
import type { AppEnv } from "../../env";
import { getSheetStatus } from "../../integrations/sheet-status";
import { processOutbox, resyncSheet, retrySheet } from "../../integrations/sheets";
import { OK, readBody, readId } from "../../lib/http";
import { permit, requireAuth } from "../../middleware/permit";
import { unlinkAsFounder } from "../discord/link";
import { retryJobs } from "../discord/outbox";
import { discordStatus } from "../discord/status";

// Integrações: status e nova tentativa por permissão (Fundador sempre). Nunca mostra endereço, segredo nem conteúdo.
export const sheetRoutes = new Hono<AppEnv>();

sheetRoutes.get("/manage/integrations/sheet", permit("staff", { admin: ["viewSheetStatus"] }), async (c) =>
  c.json(await getSheetStatus(c.env)),
);

sheetRoutes.post("/manage/integrations/sheet/retry", permit("staff", { admin: ["retrySheetSync"] }), async (c) => {
  await retrySheet(c.env);
  // Envia na hora, sem segurar a resposta além do necessário.
  c.executionCtx.waitUntil(
    processOutbox(c.env)
      .then(() => undefined)
      .catch(() => undefined),
  );
  return c.json(await getSheetStatus(c.env));
});

// Reconstrói a planilha (depois da migração das abas): reenvia todos os cadastros e divisões.
sheetRoutes.post("/manage/integrations/sheet/resync", permit("staff", { admin: ["manageIntegrations"] }), async (c) => {
  const out = await resyncSheet(c.env);
  c.executionCtx.waitUntil(
    processOutbox(c.env)
      .then(() => undefined)
      .catch(() => undefined),
  );
  return c.json(out);
});

sheetRoutes.get("/manage/integrations/discord", permit("staff", { admin: ["viewDiscordStatus"] }), async (c) =>
  c.json(await discordStatus(c.env.DB)),
);

sheetRoutes.post("/manage/integrations/discord/retry", permit("staff", { admin: ["retryDiscordJobs"] }), async (c) => {
  const body = await readBody(c, discordRetrySchema);
  const retried = await retryJobs(c.env.DB, body.jobId);
  return c.json({ retried, status: await discordStatus(c.env.DB) });
});

sheetRoutes.post("/founder/players/:id/discord/unlink", permit("founder"), async (c) => {
  await unlinkAsFounder(c.env.DB, requireAuth(c), readId(c));
  return c.json(OK);
});
