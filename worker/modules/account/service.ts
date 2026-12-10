import { eq } from "drizzle-orm";
import type { z } from "zod";
import type { MeEvaluation, MeResponse, Page, PlayerEventView } from "../../../shared/api-types";
import { playerCode } from "../../../shared/code";
import type { AddContactBody, applicationApiSchema } from "../../../shared/schemas";
import { whatsappDigits } from "../../../shared/schemas";
import { CONFIG } from "../../config";
import { getDb, schema } from "../../db/client";
import { guardStmt, queryAll, queryFirst, runBatch } from "../../db/raw";
import { sqlf } from "../../db/sqlf";
import type { AuthContext, Bindings } from "../../env";
import { hashKey, newSalt, randomToken, sessionHash, timingSafeEqual } from "../../lib/crypto";
import { eventFor, forPlayerId, parseDetail } from "../../lib/events";
import { ApiError } from "../../lib/http-error";
import { clearThrottle, lockedFor, reserveAttempts } from "../../lib/throttle";
import { rateLimited } from "../../lib/rate-limit";
import { iso, now } from "../../lib/time";
import { fillSlots } from "../evaluation/fill";
import { notifyStmts, unreadCount } from "../notifications/service";

type ApplicationBody = z.infer<typeof applicationApiSchema>;

// ---------------------------------------------------------------------------
// Cadastro = criação da conta
// ---------------------------------------------------------------------------

export async function createApplication(
  env: Bindings,
  body: ApplicationBody,
): Promise<{ code: string; token: string }> {
  const d1 = env.DB;
  const settings = await queryFirst<{ recruitment_open: number }>(
    d1,
    sqlf`SELECT recruitment_open FROM settings WHERE id = 1`,
  );
  if (settings?.recruitment_open !== 1) throw new ApiError("RECRUITMENT_CLOSED");

  const needsDiscord = body.commPlatform === "DISCORD" || body.commPlatform === "BOTH";
  const needsWhatsapp = body.commPlatform === "WHATSAPP" || body.commPlatform === "BOTH";
  const salt = newSalt();
  const authHash = await hashKey(env.PEPPER, salt, body.key);
  const token = randomToken(CONFIG.session.tokenBytes);
  const sHash = await sessionHash(token);
  const t = now();

  await runBatch(d1, [
    guardStmt(sqlf`(SELECT recruitment_open FROM settings WHERE id = 1) = 1`),
    sqlf`INSERT INTO players (uid, nick, name, age, game_platform, comm_platform, discord_display, discord_username,
                              whatsapp_name, whatsapp_number, auth_salt, auth_hash, created_at)
         VALUES (${body.uid}, ${body.nick}, ${body.name}, ${body.age}, ${body.gamePlatform}, ${body.commPlatform},
                 ${needsDiscord ? (body.discordDisplay ?? null) : null}, ${needsDiscord ? (body.discordUsername ?? null) : null},
                 ${needsWhatsapp ? (body.whatsappName ?? null) : null},
                 ${needsWhatsapp && body.whatsappNumber ? whatsappDigits(body.whatsappNumber) : null},
                 ${salt}, ${authHash}, ${t})`,
    sqlf`INSERT INTO sessions (id_hash, player_id, created_at, last_seen_at)
         SELECT ${sHash}, id, ${t}, ${t} FROM players WHERE uid = ${body.uid}`,
    eventFor({ type: "APPLICATION_RECEIVED", at: t }, sqlf`p.uid = ${body.uid}`),
    // aviso à equipe (decideApplications) e tarefa do Discord para o canal de equipe: ambas no MESMO lote do cadastro
    ...notifyStmts({
      type: "APPLICATION_RECEIVED",
      title: "Novo cadastro aguardando decisão",
      summary: "Uma nova inscrição foi enviada e espera aprovação ou recusa.",
      targetPath: "/gestao/inscricoes",
      dedupeKey: sqlf`'APP:' || (SELECT id FROM players WHERE uid = ${body.uid})`,
      at: t,
      subjectPlayerId: sqlf`(SELECT id FROM players WHERE uid = ${body.uid})`,
    }),
    sqlf`INSERT OR IGNORE INTO discord_outbox (kind, player_id, payload, dedupe_key, next_try_at, not_before_at, created_at, updated_at)
         SELECT 'REGISTRATION_NOTICE', p.id, '{}', 'reg:' || p.id, ${t}, ${t}, ${t}, ${t}
         FROM players p WHERE p.uid = ${body.uid} AND (SELECT registration_notice_enabled FROM settings WHERE id = 1) = 1`,
  ]);

  const row = await queryFirst<{ id: number }>(d1, sqlf`SELECT id FROM players WHERE uid = ${body.uid}`);
  if (!row) throw new ApiError("INTERNAL_ERROR");
  return { code: playerCode(row.id), token };
}

// ---------------------------------------------------------------------------
// Login
// ---------------------------------------------------------------------------

export interface LoginInput {
  uid: string;
  key: string;
  ipHash: string;
}

// Hash fictício: UID inexistente gasta o mesmo tempo de uma conta real.
const DUMMY_SALT = "AAAAAAAAAAAAAAAAAAAAAA";

export async function login(env: Bindings, input: LoginInput): Promise<{ playerId: number; token: string }> {
  const d1 = env.DB;
  const uidKey = `uid:${input.uid}:${input.ipHash}`;
  const ipKey = `ip:${input.ipHash}`;
  const rule = (key: string, limit: number) => ({
    key,
    limit,
    windowMs: CONFIG.login.windowMs,
    lockMs: CONFIG.login.lockMs,
  });

  // Consulta barata primeiro (sem gravar); depois a reserva atômica da tentativa. A reserva vem ANTES
  // de conferir a senha: assim uma rajada de requisições paralelas não passa do limite.
  const early = await lockedFor(d1, [uidKey, ipKey]);
  if (early > 0) throw rateLimited(early);
  const reservation = await reserveAttempts(d1, [
    rule(uidKey, CONFIG.login.maxFailsPerUid),
    rule(ipKey, CONFIG.login.maxFailsPerIp),
  ]);
  if (reservation.wait > 0) throw rateLimited(reservation.wait);

  const player = await getDb(d1).select().from(schema.players).where(eq(schema.players.uid, input.uid)).get();
  const expected = await hashKey(env.PEPPER, player?.authSalt ?? DUMMY_SALT, input.key);
  const ok = player ? timingSafeEqual(expected, player.authHash) : timingSafeEqual(expected, `x${expected}`);

  // Falha: a tentativa reservada fica contada, para qualquer UID, existente ou não (senão o 429
  // revelaria quais UIDs têm conta — arquitetura do back-end, seção 5).
  if (!player || !ok) throw new ApiError("INVALID_CREDENTIALS");

  // Senha correta não conta como falha (nem para quem está banido: o bloqueio só aparece após provar a senha).
  if (player.memberStatus === "BANNED") {
    await reservation.refund();
    throw new ApiError("ACCOUNT_BLOCKED");
  }

  const token = randomToken(CONFIG.session.tokenBytes);
  const t = now();
  const newHash = await sessionHash(token);
  await runBatch(d1, [
    sqlf`INSERT INTO sessions (id_hash, player_id, created_at, last_seen_at) VALUES (${newHash}, ${player.id}, ${t}, ${t})`,
    // Mantém só as N sessões mais recentes do jogador (a nova sempre fica): as mais antigas são apagadas.
    sqlf`DELETE FROM sessions WHERE player_id = ${player.id} AND id_hash NOT IN (
           SELECT id_hash FROM sessions WHERE player_id = ${player.id}
           ORDER BY created_at DESC, rowid DESC LIMIT ${CONFIG.session.maxPerPlayer})`,
  ]);
  await clearThrottle(d1, uidKey);
  await reservation.refund([ipKey]);
  return { playerId: player.id, token };
}

export { rateLimited };

export async function checkRegistrationLimit(d1: D1Database, ipHash: string): Promise<void> {
  const key = `reg:${ipHash}`;
  const early = await lockedFor(d1, [key]);
  if (early > 0) throw rateLimited(early);
  const r = await reserveAttempts(d1, [
    { key, limit: CONFIG.register.maxPerIp, windowMs: CONFIG.register.windowMs, lockMs: CONFIG.register.windowMs },
  ]);
  if (r.wait > 0) throw rateLimited(r.wait);
}

export async function logout(d1: D1Database, auth: AuthContext): Promise<void> {
  await runBatch(d1, [sqlf`DELETE FROM sessions WHERE id_hash = ${auth.sessionHash}`]);
}

// ---------------------------------------------------------------------------
// /me
// ---------------------------------------------------------------------------

interface AttemptRow {
  id: number;
  number: number;
  platform: string | null;
  state: string;
  queued_at: number | null;
  joined_marked_at: number | null;
  slot_name: string | null;
  slot_url: string | null;
}

export async function buildMe(d1: D1Database, auth: AuthContext): Promise<MeResponse> {
  const p = auth.player;
  const settings = await queryFirst<{
    whatsapp_enabled: number;
    discord_enabled: number;
    discord_invite_url: string;
    whatsapp_community_url: string;
  }>(
    d1,
    sqlf`SELECT whatsapp_enabled, discord_enabled, discord_invite_url, whatsapp_community_url FROM settings WHERE id = 1`,
  );

  const attempt = await queryFirst<AttemptRow>(
    d1,
    sqlf`SELECT a.id, a.number, a.platform, a.state, a.queued_at, a.joined_marked_at,
                s.name AS slot_name, s.invite_url AS slot_url
         FROM attempts a LEFT JOIN slots s ON s.id = a.slot_id
         WHERE a.player_id = ${p.id} ORDER BY a.number DESC LIMIT 1`,
  );

  let evaluation: MeEvaluation | null = null;
  if (attempt) {
    let queuePosition: number | null = null;
    if (attempt.state === "QUEUED" && attempt.platform && attempt.queued_at !== null) {
      const ahead = await queryFirst<{ n: number }>(
        d1,
        sqlf`SELECT count(*) AS n FROM attempts
             WHERE platform = ${attempt.platform} AND state = 'QUEUED'
               AND (queued_at < ${attempt.queued_at} OR (queued_at = ${attempt.queued_at} AND id < ${attempt.id}))`,
      );
      queuePosition = (ahead?.n ?? 0) + 1;
    }
    const platformEnabled =
      attempt.platform === "WHATSAPP"
        ? settings?.whatsapp_enabled === 1
        : attempt.platform === "DISCORD"
          ? settings?.discord_enabled === 1
          : null;
    evaluation = {
      attemptId: attempt.id,
      number: attempt.number,
      state: attempt.state as MeEvaluation["state"],
      platform: attempt.platform as MeEvaluation["platform"],
      platformEnabled,
      queuePosition,
      // O convite só é entregue ao dono da tentativa em ASSIGNED.
      slot:
        attempt.state === "ASSIGNED" && attempt.slot_name && attempt.slot_url
          ? { name: attempt.slot_name, inviteUrl: attempt.slot_url }
          : null,
      joinedMarked: attempt.joined_marked_at !== null,
    };
  }

  let integrationLinks: MeResponse["integrationLinks"] = null;
  if (p.integrationStatus === "PENDING" || p.integrationStatus === "CONFIRMED") {
    const wantsDiscord = p.commPlatform === "DISCORD" || p.commPlatform === "BOTH";
    const wantsWhatsapp = p.commPlatform === "WHATSAPP" || p.commPlatform === "BOTH";
    integrationLinks = {
      discord: wantsDiscord ? (settings?.discord_invite_url ?? null) : null,
      whatsapp: wantsWhatsapp ? (settings?.whatsapp_community_url ?? null) : null,
    };
  }

  const division = p.divisionId
    ? await queryFirst<{ id: number; name: string }>(
        d1,
        sqlf`SELECT id, name FROM divisions WHERE id = ${p.divisionId}`,
      )
    : null;
  const led = auth.subadmin.map((a) => ({
    divisionId: a.divisionId,
    divisionName: a.divisionName,
    permissions: a.permissions,
  }));
  const waiting = await queryFirst<{ n: number }>(
    d1,
    sqlf`SELECT count(*) AS n FROM division_waitlist WHERE player_id = ${p.id} AND state = 'WAITING'`,
  );
  const link = await queryFirst<{ linked: number; at: number | null; sync: string }>(
    d1,
    sqlf`SELECT (discord_user_id IS NOT NULL) AS linked, discord_linked_at AS at, discord_sync_status AS sync FROM players WHERE id = ${p.id}`,
  );
  const unseen = await queryFirst<{ n: number }>(
    d1,
    sqlf`SELECT count(*) AS n FROM events WHERE player_id = ${p.id} AND player_visible = 1 AND at > ${p.noticesSeenAt}`,
  );
  const contact = await queryFirst<{
    discord_display: string | null;
    discord_username: string | null;
    whatsapp_name: string | null;
    whatsapp_number: string | null;
  }>(
    d1,
    sqlf`SELECT discord_display, discord_username, whatsapp_name, whatsapp_number FROM players WHERE id = ${p.id}`,
  );

  return {
    id: p.id,
    code: playerCode(p.id),
    uid: p.uid,
    nick: p.nick,
    gamePlatform: p.gamePlatform as MeResponse["gamePlatform"],
    commPlatform: p.commPlatform as MeResponse["commPlatform"],
    role: auth.role,
    isFounder: auth.isFounder,
    applicationStatus: p.applicationStatus as MeResponse["applicationStatus"],
    memberStatus: p.memberStatus as MeResponse["memberStatus"],
    integrationStatus: p.integrationStatus as MeResponse["integrationStatus"],
    division,
    evaluation,
    integrationLinks,
    permissions: auth.permissions,
    subadminOf: led,
    waitingDivision: (waiting?.n ?? 0) > 0,
    discord: {
      linked: link?.linked === 1,
      linkedAt: link?.at ? iso(link.at) : null,
      syncStatus: (link?.sync ?? "NOT_LINKED") as MeResponse["discord"]["syncStatus"],
    },
    contacts: {
      discord:
        contact?.discord_username || contact?.discord_display
          ? { display: contact?.discord_display ?? "", username: contact?.discord_username ?? "" }
          : null,
      whatsapp:
        contact?.whatsapp_number || contact?.whatsapp_name
          ? { name: contact?.whatsapp_name ?? "", number: contact?.whatsapp_number ?? "" }
          : null,
    },
    notificationsUnread: auth.isStaff ? await unreadCount(d1, auth) : 0,
    unseenNotices: unseen?.n ?? 0,
    createdAt: iso(p.createdAt),
  };
}

export async function myEvents(
  d1: D1Database,
  auth: AuthContext,
  query: { before?: number; limit: number },
): Promise<Page<PlayerEventView>> {
  const rows = await queryAll<{ id: number; at: number; type: string; detail: string | null }>(
    d1,
    sqlf`SELECT id, at, type, detail FROM events
         WHERE player_id = ${auth.player.id} AND player_visible = 1
           ${query.before ? sqlf`AND id < ${query.before}` : sqlf``}
         ORDER BY id DESC LIMIT ${query.limit + 1}`,
  );
  const more = rows.length > query.limit;
  const items = rows.slice(0, query.limit).map<PlayerEventView>((r) => ({
    id: r.id,
    at: iso(r.at),
    type: r.type as PlayerEventView["type"],
    detail: parseDetail(r.detail),
    unseen: r.at > auth.player.noticesSeenAt,
  }));
  return { items, nextCursor: more ? (items[items.length - 1]?.id ?? null) : null };
}

export async function markNoticesSeen(d1: D1Database, auth: AuthContext): Promise<void> {
  await runBatch(d1, [sqlf`UPDATE players SET notices_seen_at = ${now()} WHERE id = ${auth.player.id}`]);
}

// ---------------------------------------------------------------------------
// Ações do jogador sobre a própria avaliação
// ---------------------------------------------------------------------------

export async function chooseEvaluationPlatform(
  d1: D1Database,
  auth: AuthContext,
  platform: "WHATSAPP" | "DISCORD",
): Promise<void> {
  const attempt = await queryFirst<{ id: number }>(
    d1,
    sqlf`SELECT id FROM attempts WHERE player_id = ${auth.player.id} AND state = 'CHOOSE_PLATFORM' LIMIT 1`,
  );
  if (!attempt) throw new ApiError("STATE_CHANGED");
  const t = now();
  await runBatch(d1, [
    guardStmt(
      sqlf`EXISTS (SELECT 1 FROM attempts WHERE id = ${attempt.id} AND player_id = ${auth.player.id}
                   AND state = 'CHOOSE_PLATFORM' AND platform IS NULL)`,
    ),
    sqlf`UPDATE attempts SET platform = ${platform}, state = 'QUEUED', queued_at = ${t} WHERE id = ${attempt.id}`,
    eventFor({ type: "PLATFORM_CHOSEN", at: t, detail: { platform } }, forPlayerId(auth.player.id)),
    eventFor({ type: "QUEUED", at: t, detail: { platform } }, forPlayerId(auth.player.id)),
  ]);
  await fillSlots(d1, platform);
}

export async function markJoined(d1: D1Database, auth: AuthContext): Promise<void> {
  const attempt = await queryFirst<{ id: number }>(
    d1,
    sqlf`SELECT id FROM attempts WHERE player_id = ${auth.player.id} AND state = 'ASSIGNED' AND platform = 'DISCORD' LIMIT 1`,
  );
  if (!attempt) throw new ApiError("STATE_CHANGED");
  const t = now();
  await runBatch(d1, [
    guardStmt(
      sqlf`EXISTS (SELECT 1 FROM attempts WHERE id = ${attempt.id} AND state = 'ASSIGNED'
                   AND platform = 'DISCORD' AND joined_marked_at IS NULL)`,
    ),
    sqlf`UPDATE attempts SET joined_marked_at = ${t} WHERE id = ${attempt.id}`,
    eventFor({ type: "DISCORD_JOINED_MARKED", at: t }, forPlayerId(auth.player.id)),
  ]);
}

// ---------------------------------------------------------------------------
// Incluir depois o contato que faltava (Perfil)
// ---------------------------------------------------------------------------

const HOUR_MS = 3_600_000;
const ADD_CONTACT_MAX_PER_HOUR = 5;

/**
 * O membro (aprovado ou que passou direto) inclui o contato que não escolheu no cadastro: Discord OU WhatsApp, os dois campos
 * do bloco, reconfirmando a senha. Não troca um contato já informado (trocar o Discord é com a administração). Depois de incluir o
 * Discord, o vínculo continua sendo feito pelo código (`/vincular`).
 */
export async function addContact(env: Bindings, auth: AuthContext, body: AddContactBody): Promise<void> {
  const d1 = env.DB;
  const id = auth.player.id;
  const me = await queryFirst<{
    auth_salt: string;
    auth_hash: string;
    comm_platform: string;
    member_status: string;
  }>(d1, sqlf`SELECT auth_salt, auth_hash, comm_platform, member_status FROM players WHERE id = ${id}`);
  if (!me) throw new ApiError("NOT_FOUND");

  const key = `contactadd:${id}`;
  const early = await lockedFor(d1, [key]);
  if (early > 0) throw rateLimited(early);
  const r = await reserveAttempts(d1, [{ key, limit: ADD_CONTACT_MAX_PER_HOUR, windowMs: HOUR_MS, lockMs: HOUR_MS }]);
  if (r.wait > 0) throw rateLimited(r.wait);

  const ok = timingSafeEqual(await hashKey(env.PEPPER, me.auth_salt, body.key), me.auth_hash);
  if (!ok) throw new ApiError("INVALID_CREDENTIALS", { message: "Senha incorreta." });
  if (me.member_status !== "ACTIVE" && me.member_status !== "INACTIVE")
    throw new ApiError("FORBIDDEN", {
      message: "Você poderá incluir o outro contato depois que for aprovado(a) e entrar no clã.",
    });

  const wantsDiscord = Boolean(body.discordDisplay || body.discordUsername);
  const already = wantsDiscord
    ? me.comm_platform === "DISCORD" || me.comm_platform === "BOTH"
    : me.comm_platform === "WHATSAPP" || me.comm_platform === "BOTH";
  if (already)
    throw new ApiError("CONFLICT", {
      message: wantsDiscord
        ? "Você já informou o Discord. Para trocar, peça à administração."
        : "Você já informou o WhatsApp.",
    });

  const at = now();
  await runBatch(d1, [
    guardStmt(
      sqlf`(SELECT comm_platform FROM players WHERE id = ${id}) = ${me.comm_platform}
           AND (SELECT member_status FROM players WHERE id = ${id}) IN ('ACTIVE', 'INACTIVE')`,
    ),
    wantsDiscord
      ? sqlf`UPDATE players SET comm_platform = 'BOTH', discord_display = ${body.discordDisplay ?? null},
                              discord_username = ${body.discordUsername ?? null} WHERE id = ${id}`
      : sqlf`UPDATE players SET comm_platform = 'BOTH', whatsapp_name = ${body.whatsappName ?? null},
                              whatsapp_number = ${whatsappDigits(body.whatsappNumber ?? "")} WHERE id = ${id}`,
    eventFor(
      { type: "CONTACT_ADDED", at, actorId: id, detail: { contact: wantsDiscord ? "DISCORD" : "WHATSAPP" } },
      forPlayerId(id),
    ),
  ]).catch((e: unknown) => {
    if (e instanceof ApiError && e.code === "STATE_CHANGED")
      throw new ApiError("CONFLICT", { message: "Seus contatos mudaram agora há pouco. Recarregue a página." });
    throw e;
  });
  await r.refund();
}
