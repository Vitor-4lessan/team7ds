// Fila de tarefas do Discord (tabela discord_outbox): separada da outbox da planilha.
// A API NUNCA espera o Discord: grava a tarefa no mesmo lote da ação e o bot a consome por polling, com lease.
import {
  DISCORD_JOB_KINDS,
  LIMITS,
  PERMANENT_DISCORD_ERRORS,
  type DiscordErrorCode,
  type DiscordJobKind,
} from "../../../shared/constants";
import { CONFIG } from "../../config";
import { guardStmt, queryAll, queryFirst, runBatch } from "../../db/raw";
import { type Frag, inList, sqlf } from "../../db/sqlf";
import { randomToken } from "../../lib/crypto";
import { backoffMs } from "../../lib/backoff";
import { ApiError } from "../../lib/http-error";
import { now } from "../../lib/time";
import { computeDesiredRoles, type DesiredRoles, type RoleFacts } from "./roles";
import { notifyStmts } from "../notifications/service";
import { playerCode } from "../../../shared/code";

const SYNC_ON = sqlf`(SELECT discord_sync_enabled FROM settings WHERE id = 1) = 1`;

/** Reconciliação de cargos de UMA pessoa vinculada. Dedupe: no máximo uma pendente; se já há uma em andamento, uma "seguinte". */
export function enqueueReconcile(playerId: number, at: number, opts: { unlink?: boolean } = {}): Frag[] {
  const payload = JSON.stringify(opts.unlink ? { unlink: true } : {});
  return [
    sqlf`INSERT OR IGNORE INTO discord_outbox
           (kind, player_id, payload, dedupe_key, next_try_at, not_before_at, created_at, updated_at)
         SELECT 'RECONCILE_MEMBER', p.id, ${payload},
                'rec:' || p.id || CASE WHEN EXISTS (SELECT 1 FROM discord_outbox o WHERE o.dedupe_key = 'rec:' || p.id AND o.status = 'PROCESSING')
                                       THEN ':next' ELSE '' END,
                ${at}, ${at}, ${at}, ${at}
         FROM players p WHERE p.id = ${playerId} AND p.discord_user_id IS NOT NULL
           AND (${SYNC_ON} OR ${opts.unlink ? 1 : 0} = 1)`,
    sqlf`UPDATE players SET discord_sync_status = ${opts.unlink ? "UNLINK_PENDING" : "PENDING"}
         WHERE id = ${playerId} AND discord_user_id IS NOT NULL AND discord_sync_status <> 'UNLINK_PENDING'`,
  ];
}

/** Divisão nova no site: o bot cria categoria, 2 canais e 2 cargos. Só com a automação do Discord ligada. */
export function enqueueDivisionCreate(divisionId: number, name: string, at: number): Frag {
  const payload = JSON.stringify({ divisionId, name: name.slice(0, 80) });
  return sqlf`INSERT OR IGNORE INTO discord_outbox
                (kind, payload, dedupe_key, next_try_at, not_before_at, created_at, updated_at)
              SELECT 'DIVISION_CREATE', ${payload}, ${`divcreate:${divisionId}`}, ${at}, ${at}, ${at}, ${at}
              WHERE ${SYNC_ON}`;
}

/** Divisão apagada no site: o bot apaga o que criou (só se a estrutura foi criada por ele; guarda os IDs no próprio payload). */
export function enqueueDivisionDelete(divisionId: number, at: number): Frag {
  return sqlf`INSERT OR IGNORE INTO discord_outbox
                (kind, payload, dedupe_key, next_try_at, not_before_at, created_at, updated_at)
              SELECT 'DIVISION_DELETE',
                     json_object('divisionId', division_id, 'categoryId', category_id, 'chatChannelId', chat_channel_id,
                                 'voiceChannelId', voice_channel_id, 'memberRoleId', member_role_id, 'subadminRoleId', subadmin_role_id),
                     ${`divdelete:${divisionId}`}, ${at}, ${at}, ${at}, ${at}
              FROM discord_divisions WHERE division_id = ${divisionId} AND ${SYNC_ON}`;
}

/** IDs que o bot criou para as divisões (o bot carrega isto ao subir). */
export async function listDivisionStructures(d1: D1Database): Promise<
  Array<{
    divisionId: number;
    categoryId: string;
    chatChannelId: string;
    voiceChannelId: string;
    memberRoleId: string;
    subadminRoleId: string;
  }>
> {
  const rows = await queryAll<{
    division_id: number;
    category_id: string;
    chat_channel_id: string;
    voice_channel_id: string;
    member_role_id: string;
    subadmin_role_id: string;
  }>(d1, sqlf`SELECT * FROM discord_divisions ORDER BY division_id`);
  return rows.map((r) => ({
    divisionId: r.division_id,
    categoryId: r.category_id,
    chatChannelId: r.chat_channel_id,
    voiceChannelId: r.voice_channel_id,
    memberRoleId: r.member_role_id,
    subadminRoleId: r.subadmin_role_id,
  }));
}

/** Reprovado/ausente em avaliação pelo Discord: expulsão só com identidade vinculada E sem 👥 antes do recrutamento. */
export function enqueueRecruitmentRejection(playerId: number, attemptId: number, at: number): Frag[] {
  return [
    ...enqueueReconcile(playerId, at),
    sqlf`INSERT OR IGNORE INTO discord_outbox
           (kind, player_id, payload, dedupe_key, next_try_at, not_before_at, created_at, updated_at)
         SELECT 'KICK_RECRUITMENT_GUEST', p.id, ${JSON.stringify({ attemptId })}, ${`kick:${attemptId}`}, ${at}, ${at}, ${at}, ${at}
         FROM players p JOIN attempts a ON a.id = ${attemptId} AND a.player_id = p.id
         WHERE p.id = ${playerId} AND p.discord_user_id IS NOT NULL AND a.was_server_member_before = 0
           AND p.member_status = 'NOT_MEMBER' AND ${SYNC_ON}`,
    // identidade não resolvida (sem vínculo ou sem o estado anterior registrado): nunca age sozinho, avisa a equipe
    ...notifyStmts({
      type: "DISCORD_IDENTITY_PENDING",
      title: "Resultado sem Discord confirmado",
      summary:
        "Resultado registrado para uma pessoa sem vínculo Discord ou sem o estado anterior conhecido. Confira os cargos à mão.",
      targetPath: `/gestao/inscricoes/${playerId}`,
      dedupeKey: `IDPEND:${attemptId}`,
      at,
      subjectPlayerId: playerId,
      when: sqlf`NOT EXISTS (SELECT 1 FROM players p JOIN attempts a ON a.player_id = p.id
                             WHERE p.id = ${playerId} AND a.id = ${attemptId}
                               AND p.discord_user_id IS NOT NULL AND a.was_server_member_before IS NOT NULL)`,
    }),
  ];
}

export function registrationNotice(playerId: number, at: number): Frag {
  return sqlf`INSERT OR IGNORE INTO discord_outbox
                (kind, player_id, payload, dedupe_key, next_try_at, not_before_at, created_at, updated_at)
              SELECT 'REGISTRATION_NOTICE', ${playerId}, '{}', ${`reg:${playerId}`}, ${at}, ${at}, ${at}, ${at}
              WHERE (SELECT registration_notice_enabled FROM settings WHERE id = 1) = 1`;
}

// ---------------------------------------------------------------------------
// Lease (o bot busca em lote pequeno; cada tarefa só vai a um consumidor por vez)
// ---------------------------------------------------------------------------

export interface LeasedJob {
  id: number;
  kind: DiscordJobKind;
  leaseToken: string;
  attempt: number;
  payload: Record<string, unknown>;
  /** dados lidos NA HORA do envio (nunca guardados na fila) */
  data: Record<string, unknown>;
}

interface JobRow {
  id: number;
  kind: string;
  player_id: number | null;
  payload: string;
  tries: number;
}

async function disabledCancel(d1: D1Database, t: number): Promise<void> {
  // tarefas de um tipo desligado pelo Fundador são encerradas sem enviar
  await runBatch(d1, [
    sqlf`UPDATE discord_outbox SET status = 'SENT', sent_at = ${t}, updated_at = ${t}, last_error_code = 'DISABLED'
         WHERE status = 'PENDING' AND (
           (kind = 'SEND_MESSAGE' AND (
              (json_extract(payload, '$.template') = 'SERVER_WELCOME' AND (SELECT msg_server_welcome_enabled FROM settings WHERE id = 1) = 0)
           OR (json_extract(payload, '$.template') IN ('CLAN_WELCOME', 'CLAN_WELCOME_2') AND (SELECT msg_clan_welcome_enabled FROM settings WHERE id = 1) = 0)
           OR (json_extract(payload, '$.template') = 'DIVISION_WELCOME' AND (SELECT msg_division_welcome_enabled FROM settings WHERE id = 1) = 0)))
        OR (kind = 'ADMIN_ROLE_NOTICE' AND (SELECT msg_admin_notice_enabled FROM settings WHERE id = 1) = 0)
        OR (kind = 'SUBADMIN_ROLE_NOTICE' AND (SELECT msg_subadmin_notice_enabled FROM settings WHERE id = 1) = 0)
        OR (kind = 'REGISTRATION_NOTICE' AND (SELECT registration_notice_enabled FROM settings WHERE id = 1) = 0))`,
  ]);
}

export async function leaseJobs(
  d1: D1Database,
  botId: string,
  limit: number = LIMITS.botJobBatch,
): Promise<LeasedJob[]> {
  const t = now();
  const n = Math.min(Math.max(1, limit), LIMITS.botJobBatch);
  await disabledCancel(d1, t);
  // jobs cujo lease venceu várias vezes (bot morrendo no meio) não voltam para sempre: viram DEAD
  await runBatch(d1, [
    sqlf`UPDATE discord_outbox SET status = 'DEAD', updated_at = ${t}, last_error_code = COALESCE(last_error_code, 'UNKNOWN')
         WHERE status = 'PROCESSING' AND locked_until < ${t} AND tries >= ${CONFIG.outbox.maxTries}`,
  ]);
  const token = randomToken(18);
  const rows = await queryAll<JobRow>(
    d1,
    sqlf`UPDATE discord_outbox
         SET status = 'PROCESSING', lease_token = ${token}, locked_by = ${botId.slice(0, 40)},
             locked_until = ${t + LIMITS.botLeaseMs}, tries = tries + 1, updated_at = ${t}
         WHERE id IN (
           SELECT o.id FROM discord_outbox o
           WHERE ((o.status = 'PENDING' AND o.next_try_at <= ${t} AND o.not_before_at <= ${t})
               OR (o.status = 'PROCESSING' AND o.locked_until < ${t}))
             AND (o.kind NOT IN ('RECONCILE_MEMBER', 'KICK_RECRUITMENT_GUEST', 'DIVISION_CREATE', 'DIVISION_DELETE') OR ${SYNC_ON}
                  OR json_extract(o.payload, '$.unlink') = 1)
             AND (o.sequence_key IS NULL OR o.id = (SELECT min(y.id) FROM discord_outbox y
                                                    WHERE y.sequence_key = o.sequence_key AND y.status IN ('PENDING', 'PROCESSING')))
           ORDER BY o.id LIMIT ${n})
         RETURNING id, kind, player_id, payload, tries`,
  );
  const out: LeasedJob[] = [];
  for (const r of rows) {
    let payload: Record<string, unknown> = {};
    try {
      const v: unknown = JSON.parse(r.payload);
      if (v && typeof v === "object" && !Array.isArray(v)) payload = v as Record<string, unknown>;
    } catch {
      /* payload ilegível: tratado como vazio */
    }
    out.push({
      id: r.id,
      kind: r.kind as DiscordJobKind,
      leaseToken: token,
      attempt: r.tries,
      payload,
      data: await jobData(d1, r, payload),
    });
  }
  return out;
}

/** Dados do envio lidos agora, de forma autorizada: só o mínimo que cada tarefa precisa (sem contato, sem Snowflake de terceiros). */
async function jobData(d1: D1Database, r: JobRow, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (r.kind === "SEND_MESSAGE" || r.kind === "ADMIN_ROLE_NOTICE" || r.kind === "SUBADMIN_ROLE_NOTICE") {
    return {};
  }
  if (r.player_id === null) return {};
  if (r.kind === "REGISTRATION_NOTICE") {
    const p = await queryFirst<{
      id: number;
      name: string;
      nick: string;
      uid: string;
      comm_platform: string;
      created_at: number;
    }>(d1, sqlf`SELECT id, name, nick, uid, comm_platform, created_at FROM players WHERE id = ${r.player_id}`);
    if (!p) return {};
    return {
      code: playerCode(p.id),
      name: p.name,
      nick: p.nick,
      uid: p.uid,
      commPlatform: p.comm_platform,
      at: new Date(p.created_at).toISOString(),
    };
  }
  if (r.kind === "RECONCILE_MEMBER" || r.kind === "KICK_RECRUITMENT_GUEST") {
    const p = await queryFirst<{ discord_user_id: string | null }>(
      d1,
      sqlf`SELECT discord_user_id FROM players WHERE id = ${r.player_id}`,
    );
    if (!p?.discord_user_id) return { identity: "UNRESOLVED" };
    const base = { discordUserId: p.discord_user_id, code: playerCode(r.player_id) };
    if (r.kind === "KICK_RECRUITMENT_GUEST")
      return { ...base, identity: "CONFIRMED", attemptId: payload["attemptId"] ?? null };
    if (payload["unlink"] === true)
      return {
        ...base,
        identity: "CONFIRMED",
        desired: [],
        recruitment: "KEEP",
        restoreCommunity: false,
        unlink: true,
      };
    const desired = await desiredFor(d1, r.player_id);
    return { ...base, identity: "CONFIRMED", ...desired };
  }
  return {};
}

export async function desiredFor(d1: D1Database, playerId: number): Promise<DesiredRoles> {
  const p = await queryFirst<{ member_status: string; role: string; is_founder: number; division_id: number | null }>(
    d1,
    sqlf`SELECT member_status, role, is_founder, division_id FROM players WHERE id = ${playerId}`,
  );
  if (!p) return { desired: [], recruitment: "KEEP", restoreCommunity: false };
  const led = await queryAll<{ division_id: number }>(
    d1,
    sqlf`SELECT division_id FROM division_subadmins WHERE player_id = ${playerId} AND active = 1 ORDER BY division_id`,
  );
  const a = await queryFirst<{ state: string; platform: string | null; was: number | null; active: number }>(
    d1,
    sqlf`SELECT state, platform, was_server_member_before AS was,
                (state IN ('CHOOSE_PLATFORM','QUEUED','ASSIGNED')) AS active
         FROM attempts WHERE player_id = ${playerId} ORDER BY number DESC LIMIT 1`,
  );
  const facts: RoleFacts = {
    memberStatus: p.member_status,
    role: p.role,
    isFounder: p.is_founder === 1,
    divisionId: p.division_id,
    ledDivisionIds: led.map((l) => l.division_id),
    activeAttempt: a?.active === 1,
    lastAttemptState: a?.state ?? null,
    lastAttemptPlatform: a?.platform ?? null,
    wasServerMemberBefore: a?.was === null || a?.was === undefined ? null : a.was === 1,
  };
  return computeDesiredRoles(facts);
}

// ---------------------------------------------------------------------------
// Conclusão e falha (sempre com o token do lease: o ID isolado não basta)
// ---------------------------------------------------------------------------

export interface DivisionStructureResult {
  categoryId: string;
  chatChannelId: string;
  voiceChannelId: string;
  memberRoleId: string;
  subadminRoleId: string;
}

export async function completeJob(
  d1: D1Database,
  id: number,
  leaseToken: string,
  result?: DivisionStructureResult,
): Promise<void> {
  const job = await queryFirst<{ kind: string; player_id: number | null; payload: string }>(
    d1,
    sqlf`SELECT kind, player_id, payload FROM discord_outbox WHERE id = ${id} AND lease_token = ${leaseToken} AND status = 'PROCESSING'`,
  );
  if (!job)
    throw new ApiError("STATE_CHANGED", { message: "A tarefa não está mais com este consumidor (lease expirado)." });
  const t = now();
  const unlink = job.kind === "RECONCILE_MEMBER" && /"unlink"\s*:\s*true/.test(job.payload);
  const stmts: Frag[] = [
    guardStmt(
      sqlf`EXISTS (SELECT 1 FROM discord_outbox WHERE id = ${id} AND lease_token = ${leaseToken} AND status = 'PROCESSING')`,
    ),
    sqlf`UPDATE discord_outbox SET status = 'SENT', sent_at = ${t}, updated_at = ${t}, locked_until = 0, last_error_code = NULL
         WHERE id = ${id}`,
  ];
  if (job.kind === "RECONCILE_MEMBER" && job.player_id !== null) {
    if (unlink) {
      stmts.push(
        sqlf`UPDATE players SET discord_user_id = NULL, discord_sync_status = 'NOT_LINKED', discord_synced_at = NULL
             WHERE id = ${job.player_id} AND discord_sync_status = 'UNLINK_PENDING'`,
        sqlf`INSERT INTO events (at, type, scope, actor_id, player_id, subject_code, player_visible, detail)
             VALUES (${t}, 'DISCORD_UNLINKED', 'MEMBER', NULL, ${job.player_id}, ${playerCode(job.player_id)}, 1, NULL)`,
      );
    } else {
      // se outra reconciliação já está na fila, o estado continua PENDING
      stmts.push(
        sqlf`UPDATE players SET discord_sync_status = 'SYNCED', discord_synced_at = ${t}
             WHERE id = ${job.player_id} AND discord_user_id IS NOT NULL AND discord_sync_status <> 'UNLINK_PENDING'
               AND NOT EXISTS (SELECT 1 FROM discord_outbox o WHERE o.player_id = ${job.player_id}
                               AND o.kind = 'RECONCILE_MEMBER' AND o.status = 'PENDING')`,
        sqlf`UPDATE bot_heartbeat SET last_role_sync_at = ${t} WHERE id = 1`,
      );
    }
  }
  if (job.kind === "REGISTRATION_NOTICE")
    stmts.push(sqlf`UPDATE bot_heartbeat SET last_admin_notice_at = ${t} WHERE id = 1`);
  if (job.kind === "DIVISION_CREATE" || job.kind === "DIVISION_DELETE") {
    let divisionId = 0;
    try {
      divisionId = Number((JSON.parse(job.payload) as { divisionId?: unknown }).divisionId);
    } catch {
      /* payload ilegível: nada a gravar */
    }
    if (Number.isInteger(divisionId) && divisionId > 0) {
      if (job.kind === "DIVISION_CREATE" && result)
        stmts.push(
          sqlf`INSERT OR REPLACE INTO discord_divisions
                 (division_id, category_id, chat_channel_id, voice_channel_id, member_role_id, subadmin_role_id, created_at)
               VALUES (${divisionId}, ${result.categoryId}, ${result.chatChannelId}, ${result.voiceChannelId},
                       ${result.memberRoleId}, ${result.subadminRoleId}, ${t})`,
        );
      if (job.kind === "DIVISION_DELETE")
        stmts.push(sqlf`DELETE FROM discord_divisions WHERE division_id = ${divisionId}`);
    }
  }
  await runBatch(d1, stmts);
}

export async function failJob(
  d1: D1Database,
  id: number,
  leaseToken: string,
  code: DiscordErrorCode,
): Promise<"RETRY" | "DEAD"> {
  const job = await queryFirst<{ kind: string; player_id: number | null; tries: number }>(
    d1,
    sqlf`SELECT kind, player_id, tries FROM discord_outbox WHERE id = ${id} AND lease_token = ${leaseToken} AND status = 'PROCESSING'`,
  );
  if (!job)
    throw new ApiError("STATE_CHANGED", { message: "A tarefa não está mais com este consumidor (lease expirado)." });
  const t = now();
  const dead = PERMANENT_DISCORD_ERRORS.includes(code) || job.tries >= CONFIG.outbox.maxTries;
  const stmts: Frag[] = [
    guardStmt(
      sqlf`EXISTS (SELECT 1 FROM discord_outbox WHERE id = ${id} AND lease_token = ${leaseToken} AND status = 'PROCESSING')`,
    ),
  ];
  if (dead) {
    stmts.push(
      sqlf`UPDATE discord_outbox SET status = 'DEAD', updated_at = ${t}, locked_until = 0, last_error_code = ${code} WHERE id = ${id}`,
      sqlf`INSERT INTO events (at, type, scope, actor_id, player_id, subject_code, player_visible, detail)
           VALUES (${t}, 'DISCORD_JOB_DEAD', 'SYSTEM', NULL, NULL, NULL, 0, ${JSON.stringify({ kind: job.kind, code })})`,
      ...notifyStmts({
        type: "DISCORD_JOB_FAILED",
        title: "Tarefa do Discord falhou",
        summary: `A tarefa ${job.kind} parou com o erro ${code}. Confira cargos, canais e a hierarquia do bot.`,
        targetPath: "/gestao/integracoes",
        dedupeKey: `DJOB:${id}`,
        at: t,
      }),
    );
    if (job.player_id !== null && job.kind === "RECONCILE_MEMBER")
      stmts.push(
        sqlf`UPDATE players SET discord_sync_status = 'FAILED' WHERE id = ${job.player_id} AND discord_sync_status <> 'UNLINK_PENDING'`,
      );
  } else {
    // erros de limite de taxa e de rede voltam para a fila com espera crescente
    stmts.push(
      sqlf`UPDATE discord_outbox SET status = 'PENDING', lease_token = NULL, locked_until = 0, updated_at = ${t},
             last_error_code = ${code}, next_try_at = ${t + backoffMs(job.tries)} WHERE id = ${id}`,
    );
  }
  await runBatch(d1, stmts);
  return dead ? "DEAD" : "RETRY";
}

/** Nova tentativa manual (Fundador/Admin autorizado): tarefas FAILED/DEAD voltam à fila. */
export async function retryJobs(d1: D1Database, only?: number): Promise<number> {
  const t = now();
  const r = await runBatch(d1, [
    sqlf`UPDATE discord_outbox SET status = 'PENDING', tries = 0, next_try_at = ${t}, locked_until = 0, lease_token = NULL, updated_at = ${t}
         WHERE status IN ('FAILED', 'DEAD') ${only ? sqlf`AND id = ${only}` : sqlf``}
           AND NOT EXISTS (SELECT 1 FROM discord_outbox o WHERE o.dedupe_key = discord_outbox.dedupe_key AND o.status IN ('PENDING','PROCESSING'))`,
    sqlf`UPDATE players SET discord_sync_status = 'PENDING' WHERE discord_sync_status = 'FAILED' AND discord_user_id IS NOT NULL`,
  ]);
  return r[0]?.meta?.changes ?? 0;
}

/** Mensagem automática com atraso mínimo (não depende de timer em memória) e serialização por destinatário. */
export function enqueueMessage(opts: {
  kind: Extract<DiscordJobKind, "SEND_MESSAGE" | "ADMIN_ROLE_NOTICE" | "SUBADMIN_ROLE_NOTICE">;
  template: string;
  discordUserId: string;
  divisionId: number | null;
  at: number;
  delayMs: number;
}): Frag {
  const payload = JSON.stringify({
    template: opts.template,
    discordUserId: opts.discordUserId,
    ...(opts.divisionId ? { divisionId: opts.divisionId } : {}),
  });
  const bucket = Math.floor(opts.at / 60_000);
  return sqlf`INSERT OR IGNORE INTO discord_outbox
                (kind, player_id, payload, dedupe_key, next_try_at, not_before_at, sequence_key, created_at, updated_at)
              VALUES (${opts.kind}, (SELECT id FROM players WHERE discord_user_id = ${opts.discordUserId}), ${payload},
                      ${`msg:${opts.template}:${opts.divisionId ?? 0}:${opts.discordUserId}:${bucket}`},
                      ${opts.at}, ${opts.at + opts.delayMs}, ${`u:${opts.discordUserId}`}, ${opts.at}, ${opts.at})`;
}

export const jobKinds = DISCORD_JOB_KINDS;
export { inList };
