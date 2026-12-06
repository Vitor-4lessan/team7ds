import type { DiscordIntegrationStatus, DiscordJobView } from "../../../shared/api-types";
import { playerCode } from "../../../shared/code";
import { queryAll, queryFirst } from "../../db/raw";
import { sqlf } from "../../db/sqlf";
import { iso, isoOrNull, now } from "../../lib/time";

/** Sem batimento do bot por este tempo = "offline" (o bot envia a cada 30 s). */
export const BOT_OFFLINE_AFTER_MS = 90_000;

/** Estado da integração para a equipe autorizada: sem IDs do Discord, sem tokens, sem texto bruto de erro. */
export async function discordStatus(d1: D1Database): Promise<DiscordIntegrationStatus> {
  const hb = await queryFirst<{
    started_at: number | null;
    last_seen_at: number | null;
    version: string | null;
    state: string | null;
    last_role_sync_at: number | null;
    last_admin_notice_at: number | null;
    last_error_code: string | null;
  }>(
    d1,
    sqlf`SELECT started_at, last_seen_at, version, state, last_role_sync_at, last_admin_notice_at, last_error_code FROM bot_heartbeat WHERE id = 1`,
  );
  const counts = await queryAll<{ status: string; n: number }>(
    d1,
    sqlf`SELECT status, count(*) AS n FROM discord_outbox WHERE status <> 'SENT' GROUP BY status`,
  );
  const by = (s: string) => counts.find((c) => c.status === s)?.n ?? 0;
  const recent = await queryAll<{
    id: number;
    kind: string;
    status: string;
    tries: number;
    last_error_code: string | null;
    player_id: number | null;
    created_at: number;
    sent_at: number | null;
  }>(
    d1,
    sqlf`SELECT id, kind, status, tries, last_error_code, player_id, created_at, sent_at FROM discord_outbox ORDER BY id DESC LIMIT 20`,
  );
  const seen = hb?.last_seen_at ?? null;
  return {
    botOnline: seen !== null && now() - seen < BOT_OFFLINE_AFTER_MS,
    lastSeenAt: isoOrNull(seen),
    startedAt: isoOrNull(hb?.started_at ?? null),
    version: hb?.version ?? null,
    state: (hb?.state ?? null) as DiscordIntegrationStatus["state"],
    lastRoleSyncAt: isoOrNull(hb?.last_role_sync_at ?? null),
    lastAdminNoticeAt: isoOrNull(hb?.last_admin_notice_at ?? null),
    lastErrorCode: hb?.last_error_code ?? null,
    counts: { pending: by("PENDING"), processing: by("PROCESSING"), failed: by("FAILED"), dead: by("DEAD") },
    recent: recent.map<DiscordJobView>((r) => ({
      id: r.id,
      kind: r.kind as DiscordJobView["kind"],
      status: r.status as DiscordJobView["status"],
      tries: r.tries,
      lastErrorCode: r.last_error_code,
      player: r.player_id !== null ? { code: playerCode(r.player_id) } : null,
      createdAt: iso(r.created_at),
      sentAt: isoOrNull(r.sent_at),
    })),
  };
}
