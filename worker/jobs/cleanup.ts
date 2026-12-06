import { CONFIG } from "../config";
import { runBatch } from "../db/raw";
import { sqlf } from "../db/sqlf";
import type { Bindings } from "../env";
import { now } from "../lib/time";

/** Limpeza diária: sessões vencidas e contadores de login (24 h); itens SENT do outbox (7 dias). Histórico fica para sempre. */
export async function cleanup(env: Bindings): Promise<void> {
  const t = now();
  await runBatch(env.DB, [
    sqlf`DELETE FROM sessions WHERE last_seen_at < ${t - CONFIG.session.player.idleMs - CONFIG.cleanup.sessionRetentionMs}
                              OR created_at < ${t - CONFIG.session.player.absoluteMs - CONFIG.cleanup.sessionRetentionMs}`,
    sqlf`DELETE FROM throttle WHERE window_start < ${t - CONFIG.cleanup.throttleRetentionMs} AND locked_until < ${t}`,
    sqlf`DELETE FROM outbox WHERE status = 'SENT' AND sent_at < ${t - CONFIG.outbox.sentRetentionMs}`,
    // fila do Discord: só encerrados antigos (DEAD fica até alguém tratar; falha recente não some)
    sqlf`DELETE FROM discord_outbox WHERE status = 'SENT' AND sent_at < ${t - CONFIG.outbox.sentRetentionMs}`,
    sqlf`DELETE FROM discord_outbox WHERE status = 'DEAD' AND updated_at < ${t - 30 * 86_400_000}`,
    // códigos de vínculo vencidos/usados (30 min depois já não servem para nada)
    sqlf`DELETE FROM discord_link_codes WHERE expires_at < ${t - 3_600_000}`,
    // avisos resolvidos há mais de 90 dias (o histórico de eventos permanece)
    sqlf`DELETE FROM notifications WHERE id IN (SELECT n.id FROM notifications n WHERE n.created_at < ${t - 90 * 86_400_000}
           AND NOT EXISTS (SELECT 1 FROM notification_recipients r WHERE r.notification_id = n.id AND r.resolved_at IS NULL))`,
  ]);
}
