// Eventos observados pelo bot no Discord. Fica fora da rota para ser testável sem o framework HTTP.
import { queryFirst, runBatch } from "../../db/raw";
import { sqlf } from "../../db/sqlf";
import { now } from "../../lib/time";
import { enqueueMessage } from "./outbox";
import { messageTemplateForRole } from "./roles";

export type BotEventInput =
  | { type: "ROLE_GAINED"; discordUserId: string; roleKey: string }
  | { type: "RECRUITMENT_STARTED"; discordUserId: string; hadCommunityRole: boolean }
  | { type: "MEMBER_LEFT"; discordUserId: string };

/** Atraso mínimo entre ganhar o cargo e receber a mensagem (Discord termina de propagar o cargo; nunca depende de timer em memória). */
export const MESSAGE_DELAY_MS = 10_000;

export async function handleBotEvent(d1: D1Database, e: BotEventInput): Promise<void> {
  const t = now();
  if (e.type === "ROLE_GAINED") {
    // O bot só reporta GANHOS reais de cargo (diferença antes/depois): quem já tinha o cargo não gera saudação.
    const m = messageTemplateForRole(e.roleKey);
    if (!m) return;
    const kind =
      m.template === "ADMIN_ROLE_NOTICE"
        ? "ADMIN_ROLE_NOTICE"
        : m.template === "SUBADMIN_ROLE_NOTICE"
          ? "SUBADMIN_ROLE_NOTICE"
          : "SEND_MESSAGE";
    await runBatch(d1, [
      enqueueMessage({
        kind,
        template: m.template,
        discordUserId: e.discordUserId,
        divisionId: m.divisionId,
        at: t,
        delayMs: MESSAGE_DELAY_MS,
      }),
    ]);
    return;
  }
  if (e.type === "RECRUITMENT_STARTED") {
    // registra se a pessoa JÁ era do servidor (👥) antes do recrutamento: decide, no fim, entre restaurar e expulsar
    await runBatch(d1, [
      sqlf`UPDATE attempts SET was_server_member_before = ${e.hadCommunityRole ? 1 : 0}
           WHERE was_server_member_before IS NULL AND state IN ('QUEUED','ASSIGNED')
             AND player_id = (SELECT id FROM players WHERE discord_user_id = ${e.discordUserId})`,
    ]);
    return;
  }
  // MEMBER_LEFT: nenhuma ação de negócio; o vínculo permanece até o jogador (ou o Fundador) desfazê-lo.
}

export async function botSettings(d1: D1Database) {
  const s = await queryFirst<{
    welcome_enabled: number;
    welcome_channel_id: string | null;
    welcome_text: string | null;
    discord_sync_enabled: number;
    tech_log_enabled: number;
  }>(
    d1,
    sqlf`SELECT welcome_enabled, welcome_channel_id, welcome_text, discord_sync_enabled, tech_log_enabled FROM settings WHERE id = 1`,
  );
  return {
    enabled: s?.welcome_enabled === 1 && Boolean(s.welcome_channel_id) && Boolean(s.welcome_text),
    channelId: s?.welcome_channel_id ?? null,
    text: s?.welcome_text ?? null,
    syncEnabled: s?.discord_sync_enabled === 1,
    techLogEnabled: s?.tech_log_enabled === 1,
  };
}
