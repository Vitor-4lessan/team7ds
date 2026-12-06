import type { NotificationTab, NotificationType } from "../../../shared/constants";
import { NOTIFICATION_TYPES } from "../../../shared/constants";
import type { NotificationItem, NotificationPage } from "../../../shared/api-types";
import { guardStmt, queryAll, queryFirst, runBatch } from "../../db/raw";
import { Frag, sqlf } from "../../db/sqlf";
import type { AuthContext } from "../../env";
import { ApiError } from "../../lib/http-error";
import { hasAdmin, hasSubadminIn, type Principal } from "../../lib/permissions";
import { iso, isoOrNull, now } from "../../lib/time";
import {
  NOTIFICATION_RULES,
  RESOLVE_ADMIN_PERMISSION,
  RESOLVE_SUBADMIN_PERMISSION,
  safeTargetPath,
  VIEW_ADMIN_PERMISSION,
} from "./rules";

export interface NotifySpec {
  type: NotificationType;
  title: string;
  summary: string;
  /** Caminho interno do site (ex.: /gestao/inscricoes/12). */
  targetPath: string;
  /** Chave de deduplicação: mesma chave = no máximo uma notificação (e uma linha por pessoa). */
  dedupeKey: string | Frag;
  at: number;
  subjectPlayerId?: number | Frag | null;
  divisionId?: number | null;
  eventId?: number | null;
  expiresAt?: number | null;
  /** Condição extra (SQL) para criar o aviso; ausente = sempre. */
  when?: Frag;
}

/** Predicado SQL (alias `p` = players) das pessoas que devem receber, com a permissão EFETIVA no momento da gravação. */
export function recipientPredicate(type: NotificationType, divisionId: number | null): Frag {
  const rule = NOTIFICATION_RULES[type];
  const parts: Frag[] = [sqlf`p.is_founder = 1`];
  if (rule.admin) {
    parts.push(
      sqlf`(p.role = 'ADMIN' AND p.is_founder = 0 AND COALESCE(
              (SELECT CASE o.effect WHEN 'ALLOW' THEN 1 ELSE 0 END FROM admin_permission_overrides o
                WHERE o.player_id = p.id AND o.permission_code = ${rule.admin}),
              (SELECT d.enabled FROM admin_permission_defaults d WHERE d.permission_code = ${rule.admin}), 0) = 1)`,
    );
  }
  if (rule.subadmin && divisionId !== null) {
    parts.push(
      sqlf`EXISTS (SELECT 1 FROM division_subadmins ds
                   JOIN division_subadmin_permission_grants g ON g.division_subadmin_id = ds.id
                   WHERE ds.player_id = p.id AND ds.division_id = ${divisionId} AND ds.active = 1
                     AND g.permission_code = ${rule.subadmin} AND g.enabled = 1)`,
    );
  }
  const any = parts.reduce((a, b) => sqlf`${a} OR ${b}`);
  return sqlf`p.member_status = 'ACTIVE' AND (${any})`;
}

/**
 * Duas instruções para o MESMO lote da ação de negócio: a notificação (única por dedupe_key) e a linha de cada
 * destinatário. Os destinatários saem do banco no momento da gravação (nunca de uma lista do navegador) e cada
 * pessoa recebe uma única linha, mesmo que tenha o direito por mais de um caminho.
 */
export function notifyStmts(s: NotifySpec): Frag[] {
  const scope = s.divisionId ? "DIVISION" : s.subjectPlayerId ? "PLAYER" : "GLOBAL";
  return [
    sqlf`INSERT OR IGNORE INTO notifications
           (event_id, type, title, summary, scope, subject_player_id, division_id, target_path, dedupe_key, created_at, expires_at)
         SELECT ${s.eventId ?? null}, ${s.type}, ${s.title.slice(0, 120)}, ${s.summary.slice(0, 300)}, ${scope},
                ${s.subjectPlayerId ?? null}, ${s.divisionId ?? null}, ${safeTargetPath(s.targetPath)}, ${s.dedupeKey},
                ${s.at}, ${s.expiresAt ?? null}
         WHERE ${s.when ?? sqlf`1 = 1`}`,
    sqlf`INSERT OR IGNORE INTO notification_recipients (notification_id, recipient_player_id, created_at)
         SELECT n.id, p.id, ${s.at} FROM notifications n, players p
         WHERE n.dedupe_key = ${s.dedupeKey}
           AND NOT EXISTS (SELECT 1 FROM notification_recipients r WHERE r.notification_id = n.id)
           AND ${recipientPredicate(s.type, s.divisionId ?? null)}`,
  ];
}

// ---------------------------------------------------------------------------
// Leitura e ações do destinatário
// ---------------------------------------------------------------------------

const principalOf = (a: AuthContext): Principal => ({
  isFounder: a.isFounder,
  adminPermissions: a.adminPermissions,
  subadmin: a.subadmin,
});

/** Quem pode abrir a central: Fundador, Administrador com viewNotifications, ou Subadmin com o grant resolveDivisionNotifications. */
export function canViewNotifications(a: AuthContext): boolean {
  return (
    a.isFounder ||
    a.adminPermissions.includes(VIEW_ADMIN_PERMISSION) ||
    a.subadmin.some((s) => s.permissions.includes(RESOLVE_SUBADMIN_PERMISSION))
  );
}

function canResolve(a: AuthContext, divisionId: number | null): boolean {
  const p = principalOf(a);
  if (hasAdmin(p, RESOLVE_ADMIN_PERMISSION)) return true;
  return divisionId !== null && hasSubadminIn(p, divisionId, RESOLVE_SUBADMIN_PERMISSION);
}

interface Row {
  id: number;
  type: string;
  title: string;
  summary: string;
  division_id: number | null;
  target_path: string;
  created_at: number;
  read_at: number | null;
  resolved_at: number | null;
  resolution_note: string | null;
}

const toItem = (a: AuthContext, r: Row): NotificationItem => ({
  id: r.id,
  type: (NOTIFICATION_TYPES as readonly string[]).includes(r.type)
    ? (r.type as NotificationType)
    : "DISCORD_JOB_FAILED",
  title: r.title,
  summary: r.summary,
  targetPath: r.target_path,
  createdAt: iso(r.created_at),
  readAt: isoOrNull(r.read_at),
  resolvedAt: isoOrNull(r.resolved_at),
  resolutionNote: r.resolution_note,
  canResolve: r.resolved_at === null && canResolve(a, r.division_id),
});

export async function listNotifications(
  d1: D1Database,
  a: AuthContext,
  q: { tab: NotificationTab; before?: number; limit: number },
): Promise<NotificationPage> {
  if (!canViewNotifications(a)) throw new ApiError("FORBIDDEN");
  const tabCond =
    q.tab === "PENDING"
      ? sqlf`r.resolved_at IS NULL AND r.read_at IS NULL`
      : q.tab === "READ"
        ? sqlf`r.resolved_at IS NULL AND r.read_at IS NOT NULL`
        : sqlf`r.resolved_at IS NOT NULL`;
  const rows = await queryAll<Row>(
    d1,
    sqlf`SELECT n.id, n.type, n.title, n.summary, n.division_id, n.target_path, n.created_at,
                r.read_at, r.resolved_at, r.resolution_note
         FROM notification_recipients r JOIN notifications n ON n.id = r.notification_id
         WHERE r.recipient_player_id = ${a.player.id} AND ${tabCond}
           AND (n.expires_at IS NULL OR n.expires_at > ${now()})
           ${q.before ? sqlf`AND n.id < ${q.before}` : sqlf``}
         ORDER BY n.id DESC LIMIT ${q.limit + 1}`,
  );
  const more = rows.length > q.limit;
  const items = rows.slice(0, q.limit).map((r) => toItem(a, r));
  return { items, nextCursor: more ? (items[items.length - 1]?.id ?? null) : null, unread: await unreadCount(d1, a) };
}

export async function unreadCount(d1: D1Database, a: AuthContext): Promise<number> {
  if (!canViewNotifications(a)) return 0;
  const r = await queryFirst<{ n: number }>(
    d1,
    sqlf`SELECT count(*) AS n FROM notification_recipients r JOIN notifications n ON n.id = r.notification_id
         WHERE r.recipient_player_id = ${a.player.id} AND r.resolved_at IS NULL AND r.read_at IS NULL
           AND (n.expires_at IS NULL OR n.expires_at > ${now()})`,
  );
  return r?.n ?? 0;
}

async function mine(d1: D1Database, a: AuthContext, id: number) {
  const r = await queryFirst<{ division_id: number | null; read_at: number | null; resolved_at: number | null }>(
    d1,
    sqlf`SELECT n.division_id, r.read_at, r.resolved_at FROM notification_recipients r
         JOIN notifications n ON n.id = r.notification_id
         WHERE r.notification_id = ${id} AND r.recipient_player_id = ${a.player.id}`,
  );
  if (!r) throw new ApiError("NOT_FOUND"); // não revela a existência de avisos de outras pessoas
  return r;
}

export async function markRead(d1: D1Database, a: AuthContext, id: number): Promise<void> {
  if (!canViewNotifications(a)) throw new ApiError("FORBIDDEN");
  await mine(d1, a, id);
  await runBatch(d1, [
    sqlf`UPDATE notification_recipients SET read_at = COALESCE(read_at, ${now()})
         WHERE notification_id = ${id} AND recipient_player_id = ${a.player.id}`,
  ]);
}

export async function resolveNotification(d1: D1Database, a: AuthContext, id: number, note?: string): Promise<void> {
  if (!canViewNotifications(a)) throw new ApiError("FORBIDDEN");
  const r = await mine(d1, a, id);
  if (!canResolve(a, r.division_id)) throw new ApiError("FORBIDDEN");
  if (r.resolved_at !== null) throw new ApiError("STATE_CHANGED");
  const t = now();
  await runBatch(d1, [
    guardStmt(sqlf`(SELECT resolved_at FROM notification_recipients WHERE notification_id = ${id}
                    AND recipient_player_id = ${a.player.id}) IS NULL`),
    sqlf`UPDATE notification_recipients SET resolved_at = ${t}, read_at = COALESCE(read_at, ${t}), resolution_note = ${note ?? null}
         WHERE notification_id = ${id} AND recipient_player_id = ${a.player.id}`,
  ]);
}

/**
 * Resolve o aviso para TODOS os destinatários quando a causa some (ex.: o pedido de banimento foi decidido).
 * Não apaga nada: só marca como resolvido, e o evento original permanece intacto.
 */
export function autoResolveStmts(dedupeKeyLike: string, at: number, note: string): Frag[] {
  return [
    sqlf`UPDATE notification_recipients SET resolved_at = ${at}, read_at = COALESCE(read_at, ${at}), resolution_note = ${note}
         WHERE resolved_at IS NULL AND notification_id IN (SELECT id FROM notifications WHERE dedupe_key LIKE ${dedupeKeyLike})`,
  ];
}
