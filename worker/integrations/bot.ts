// API do bot do Discord. Autenticada por BOT_API_KEY (Bearer); chave ausente/errada = 403.
// O bot NUNCA decide regra de negócio: ele busca tarefas, executa no Discord e informa o resultado.
import { Hono } from "hono";
import {
  botEventSchema,
  botHeartbeatSchema,
  botJobCompleteSchema,
  botJobFailSchema,
  botJobsQuerySchema,
  botLinkCompleteSchema,
  welcomeReportSchema,
} from "../../shared/schemas";
import { guardStmt, queryFirst, runBatch } from "../db/raw";
import { sqlf } from "../db/sqlf";
import type { AppEnv } from "../env";
import { systemEvent } from "../lib/events";
import { OK, readBody, readId, readQuery } from "../lib/http";
import { now } from "../lib/time";
import { permit } from "../middleware/permit";
import { completeLink } from "../modules/discord/link";
import { botSettings, handleBotEvent } from "../modules/discord/events";
import { completeJob, failJob, leaseJobs } from "../modules/discord/outbox";

export const botRoutes = new Hono<AppEnv>();

botRoutes.get("/bot/config", permit("bot"), async (c) => c.json(await botSettings(c.env.DB)));

/** O site só mostra "Enviada" depois deste relatório. Evento só quando o resultado muda ou é FAILED. */
botRoutes.post("/bot/welcome-report", permit("bot"), async (c) => {
  const body = await readBody(c, welcomeReportSchema);
  const prev = await queryFirst<{ welcome_last_result: string | null }>(
    c.env.DB,
    sqlf`SELECT welcome_last_result FROM settings WHERE id = 1`,
  );
  const t = now();
  const stmts = [
    guardStmt(
      sqlf`(SELECT welcome_last_result IS ${prev?.welcome_last_result ?? null} FROM settings WHERE id = 1) = 1`,
    ),
    sqlf`UPDATE settings SET welcome_last_result = ${body.result}, welcome_last_at = ${t} WHERE id = 1`,
  ];
  if (body.result === "FAILED" || prev?.welcome_last_result !== body.result)
    stmts.push(systemEvent({ type: "WELCOME_RESULT", at: t, detail: { result: body.result } }));
  await runBatch(c.env.DB, stmts);
  return c.json(OK);
});

// ----- tarefas (polling com lease) ----------------------------------------------------------------------------------
botRoutes.get("/bot/discord/jobs", permit("bot"), async (c) => {
  const q = readQuery(c, botJobsQuerySchema);
  return c.json({ jobs: await leaseJobs(c.env.DB, q.botId, q.limit) });
});

botRoutes.post("/bot/discord/jobs/:id/complete", permit("bot"), async (c) => {
  const body = await readBody(c, botJobCompleteSchema);
  await completeJob(c.env.DB, readId(c), body.leaseToken);
  return c.json(OK);
});

botRoutes.post("/bot/discord/jobs/:id/fail", permit("bot"), async (c) => {
  const body = await readBody(c, botJobFailSchema);
  return c.json({ outcome: await failJob(c.env.DB, readId(c), body.leaseToken, body.errorCode) });
});

// ----- vínculo ------------------------------------------------------------------------------------------------------
botRoutes.post("/bot/discord/link/complete", permit("bot"), async (c) => {
  const body = await readBody(c, botLinkCompleteSchema);
  return c.json({ ok: true, ...(await completeLink(c.env, body.code, body.discordUserId)) });
});

// ----- heartbeat ----------------------------------------------------------------------------------------------------
botRoutes.post("/bot/discord/heartbeat", permit("bot"), async (c) => {
  const b = await readBody(c, botHeartbeatSchema);
  const t = now();
  await runBatch(c.env.DB, [
    sqlf`UPDATE bot_heartbeat SET started_at = ${b.startedAt}, last_seen_at = ${t}, version = ${b.version}, state = ${b.state},
           guild_id = ${b.guildId}, last_error_code = ${b.errorCode ?? null} WHERE id = 1`,
  ]);
  return c.json(OK);
});

// ----- eventos observados no Discord --------------------------------------------------------------------------------
botRoutes.post("/bot/discord/events", permit("bot"), async (c) => {
  await handleBotEvent(c.env.DB, await readBody(c, botEventSchema));
  return c.json(OK);
});
