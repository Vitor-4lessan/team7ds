import type { EvalPlatform } from "../../../shared/constants";
import type {
  EvaluationPlatformBoard,
  Page,
  StaffAttemptView,
  StaffEvaluation,
  StaffEventView,
  StaffPlayerDetail,
  StaffPlayerListItem,
  StaffSummary,
} from "../../../shared/api-types";
import { parsePlayerCode } from "../../../shared/code";
import type { PlayerFilter, EventScope } from "../../../shared/constants";
import { getDb, schema } from "../../db/client";
import { queryAll, queryFirst } from "../../db/raw";
import { Frag, inList, sqlf } from "../../db/sqlf";
import type { AuthContext, Bindings } from "../../env";
import { parseDetail } from "../../lib/events";
import { hasAdmin, hasSubadminIn } from "../../lib/permissions";
import { principal } from "../../middleware/permit";
import { ApiError } from "../../lib/http-error";
import { iso, isoOrNull } from "../../lib/time";
import {
  hiddenFieldsFor,
  likePattern,
  parseAdminFields,
  personalFields,
  personRef,
  personRefOrNull,
  staffListItem,
} from "../../lib/view";
import { flagsOf, parseLeads } from "../members/service";
import { getSheetStatus } from "../../integrations/sheet-status";
import { eq } from "drizzle-orm";

const LATEST_ATTEMPT = (col: string) =>
  `(SELECT a.${col} FROM attempts a WHERE a.player_id = p.id ORDER BY a.number DESC LIMIT 1)`;

async function allowedFields(d1: D1Database) {
  const s = await queryFirst<{ admin_visible_fields: string }>(
    d1,
    sqlf`SELECT admin_visible_fields FROM settings WHERE id = 1`,
  );
  return parseAdminFields(s?.admin_visible_fields ?? "[]");
}

export async function summary(env: Bindings, auth: AuthContext): Promise<StaffSummary> {
  const d1 = env.DB;
  const row = await queryFirst<{
    recruitment_open: number;
    pending: number;
    awaiting: number;
    q_wa: number;
    q_dc: number;
    waiting: number;
    waiting_division: number;
    pending_bans: number;
  }>(
    d1,
    sqlf`SELECT
      (SELECT recruitment_open FROM settings WHERE id = 1) AS recruitment_open,
      (SELECT count(*) FROM players WHERE application_status = 'PENDING') AS pending,
      (SELECT count(*) FROM attempts WHERE state = 'ASSIGNED') AS awaiting,
      (SELECT count(*) FROM attempts WHERE state = 'QUEUED' AND platform = 'WHATSAPP') AS q_wa,
      (SELECT count(*) FROM attempts WHERE state = 'QUEUED' AND platform = 'DISCORD') AS q_dc,
      (SELECT count(*) FROM slots WHERE state = 'WAITING_RELEASE') AS waiting,
      (SELECT count(*) FROM division_waitlist WHERE state = 'WAITING') AS waiting_division,
      (SELECT count(*) FROM ban_requests WHERE status = 'PENDING') AS pending_bans`,
  );
  const out: StaffSummary = {
    recruitmentOpen: row?.recruitment_open === 1,
    pendingApplications: row?.pending ?? 0,
    awaitingResult: row?.awaiting ?? 0,
    queue: { WHATSAPP: row?.q_wa ?? 0, DISCORD: row?.q_dc ?? 0 },
    slotsWaitingRelease: row?.waiting ?? 0,
    waitingDivision: row?.waiting_division ?? 0,
    pendingBanRequests: row?.pending_bans ?? 0,
  };
  if (hasAdmin(principal(auth), "viewSheetStatus")) out.sheet = await getSheetStatus(env);
  return out;
}

interface ListRow {
  id: number;
  uid: string;
  nick: string;
  game_platform: string;
  comm_platform: string;
  created_at: number;
  application_status: string;
  member_status: string;
  integration_status: string;
  attempt_state: string | null;
  attempt_platform: string | null;
}

/** Lista e busca; o Administrador só compara os campos que pode ver. Sem contatos na lista. */
export async function listPlayers(
  d1: D1Database,
  auth: AuthContext,
  query: { filter: PlayerFilter; q?: string; before?: number; limit: number },
): Promise<Page<StaffPlayerListItem>> {
  const p = principal(auth);
  const canApplications = hasAdmin(p, "viewApplications");
  const canEvaluations = hasAdmin(p, "viewEvaluations");
  const canMembers = hasAdmin(p, "viewMembers");
  // Cada filtro exige a permissão da tela que o usa; a lista "tudo" exige ao menos uma delas.
  if (query.filter === "PENDING_APPLICATION" && !canApplications) throw new ApiError("FORBIDDEN");
  if ((query.filter === "AWAITING_RESULT" || query.filter === "QUEUED") && !canEvaluations)
    throw new ApiError("FORBIDDEN");
  if (query.filter === "ALL" && !(canApplications || canEvaluations || canMembers)) throw new ApiError("FORBIDDEN");
  const where: Frag[] = [];
  const asc = query.filter === "PENDING_APPLICATION";
  switch (query.filter) {
    case "PENDING_APPLICATION":
      where.push(sqlf`p.application_status = 'PENDING'`);
      break;
    case "AWAITING_RESULT":
      where.push(sqlf`${new Frag(LATEST_ATTEMPT("state"), [])} = 'ASSIGNED'`);
      break;
    case "QUEUED":
      where.push(sqlf`${new Frag(LATEST_ATTEMPT("state"), [])} = 'QUEUED'`);
      break;
    case "ALL":
      break;
  }
  if (query.before) where.push(asc ? sqlf`p.id > ${query.before}` : sqlf`p.id < ${query.before}`);

  if (query.q) {
    const q = query.q;
    const id = parsePlayerCode(q);
    const like = likePattern(q);
    const parts: Frag[] = [
      sqlf`p.nick LIKE ${like} ESCAPE '\\'`,
      sqlf`p.uid LIKE ${likePattern(q, "prefix")} ESCAPE '\\'`,
    ];
    if (id !== null) parts.push(sqlf`p.id = ${id}`);
    const hidden = new Set(hiddenFieldsFor(auth.isFounder, await allowedFields(d1)));
    if (!hidden.has("name")) parts.push(sqlf`p.name LIKE ${like} ESCAPE '\\'`);
    if (!hidden.has("discord"))
      parts.push(sqlf`p.discord_display LIKE ${like} ESCAPE '\\'`, sqlf`p.discord_username LIKE ${like} ESCAPE '\\'`);
    if (!hidden.has("whatsapp")) {
      parts.push(sqlf`p.whatsapp_name LIKE ${like} ESCAPE '\\'`);
      // Só compara o número quando a busca parece telefone; senão qualquer texto com um dígito
      // ("jogador1") casaria com todos os números que começam com 1.
      const digits = q.replace(/\D/g, "");
      if (/^[+()\-.\s\d]+$/.test(q) && digits.length >= 3)
        parts.push(sqlf`p.whatsapp_number LIKE ${likePattern(digits, "prefix")} ESCAPE '\\'`);
    }
    where.push(sqlf`(${parts.reduce((a, b) => sqlf`${a} OR ${b}`)})`);
  }

  const cond = where.length ? where.reduce((a, b) => sqlf`${a} AND ${b}`) : sqlf`1 = 1`;
  const rows = await queryAll<ListRow>(
    d1,
    sqlf`SELECT p.id, p.uid, p.nick, p.game_platform, p.comm_platform, p.created_at, p.application_status,
                p.member_status, p.integration_status,
                ${new Frag(LATEST_ATTEMPT("state"), [])} AS attempt_state,
                ${new Frag(LATEST_ATTEMPT("platform"), [])} AS attempt_platform
         FROM players p WHERE ${cond}
         ORDER BY p.id ${new Frag(asc ? "ASC" : "DESC", [])} LIMIT ${query.limit + 1}`,
  );
  const more = rows.length > query.limit;
  const items = rows.slice(0, query.limit).map((r) =>
    staffListItem({
      id: r.id,
      uid: r.uid,
      nick: r.nick,
      gamePlatform: r.game_platform,
      commPlatform: r.comm_platform,
      createdAt: r.created_at,
      applicationStatus: r.application_status,
      memberStatus: r.member_status,
      integrationStatus: r.integration_status,
      attemptState: r.attempt_state,
      attemptPlatform: r.attempt_platform,
    }),
  );
  return { items, nextCursor: more ? (items[items.length - 1]?.id ?? null) : null };
}

/** Escopos de evento por permissão: viewGlobalHistory enxerga tudo; viewMemberHistory, os eventos de pessoas (sem SYSTEM). */
function scopesFor(auth: AuthContext): EventScope[] {
  const p = principal(auth);
  if (hasAdmin(p, "viewGlobalHistory")) return ["APPLICATION", "EVALUATION", "MEMBER", "SYSTEM"];
  if (hasAdmin(p, "viewMemberHistory")) return ["APPLICATION", "EVALUATION", "MEMBER"];
  return [];
}

interface EventRow {
  id: number;
  at: number;
  type: string;
  scope: string;
  actor_id: number | null;
  actor_nick: string | null;
  subject_code: string | null;
  detail: string | null;
  note: string | null;
}

const EVENT_SELECT = sqlf`
  SELECT e.id, e.at, e.type, e.scope, e.actor_id, a.nick AS actor_nick, e.subject_code, e.detail, e.note
  FROM events e LEFT JOIN players a ON a.id = e.actor_id`;

const toEventView = (r: EventRow): StaffEventView => ({
  id: r.id,
  at: iso(r.at),
  type: r.type as StaffEventView["type"],
  scope: r.scope as StaffEventView["scope"],
  actor: personRefOrNull(r.actor_id, r.actor_nick),
  subjectCode: r.subject_code,
  detail: parseDetail(r.detail),
  note: r.note,
});

const scopeCond = (scopes: EventScope[]): Frag => sqlf`e.scope IN ${inList(scopes)}`;

export async function playerDetail(d1: D1Database, auth: AuthContext, id: number): Promise<StaffPlayerDetail> {
  const db = getDb(d1);
  const p = await db.select().from(schema.players).where(eq(schema.players.id, id)).get();
  // Escopo: Administrador com alguma permissão de pessoas vê qualquer conta; Subadmin só membros da PRÓPRIA divisão.
  const pr = principal(auth);
  const adminView = hasAdmin(pr, "viewApplications") || hasAdmin(pr, "viewEvaluations") || hasAdmin(pr, "viewMembers");
  // Quem só tem escopo de divisão recebe 403 também para id inexistente: assim 404 × 403 não revela quais códigos existem.
  if (!p) throw new ApiError(adminView ? "NOT_FOUND" : "FORBIDDEN");
  const subView = p.divisionId !== null && hasSubadminIn(pr, p.divisionId, "viewDivisionMemberDetails");
  if (!adminView && !subView) throw new ApiError("FORBIDDEN");
  const historyScopes = scopesFor(auth);
  const subHistory = p.divisionId !== null && hasSubadminIn(pr, p.divisionId, "viewDivisionMemberHistory");

  const hidden = hiddenFieldsFor(auth.isFounder, await allowedFields(d1));
  const division = p.divisionId
    ? await queryFirst<{ id: number; name: string }>(
        d1,
        sqlf`SELECT id, name FROM divisions WHERE id = ${p.divisionId}`,
      )
    : null;
  const decidedBy = p.applicationDecidedBy
    ? await queryFirst<{ id: number; nick: string }>(
        d1,
        sqlf`SELECT id, nick FROM players WHERE id = ${p.applicationDecidedBy}`,
      )
    : null;

  const attemptRows = await queryAll<{
    id: number;
    number: number;
    platform: string | null;
    state: string;
    slot_id: number | null;
    slot_name: string | null;
    queued_at: number | null;
    assigned_at: number | null;
    joined_marked_at: number | null;
    result_at: number | null;
    result_by: number | null;
    result_nick: string | null;
  }>(
    d1,
    sqlf`SELECT a.id, a.number, a.platform, a.state, a.slot_id, s.name AS slot_name, a.queued_at, a.assigned_at,
                a.joined_marked_at, a.result_at, a.result_by, r.nick AS result_nick
         FROM attempts a LEFT JOIN slots s ON s.id = a.slot_id LEFT JOIN players r ON r.id = a.result_by
         WHERE a.player_id = ${id} ORDER BY a.number DESC`,
  );
  const attempts: StaffAttemptView[] = attemptRows.map((a) => ({
    id: a.id,
    number: a.number,
    platform: a.platform as StaffAttemptView["platform"],
    state: a.state as StaffAttemptView["state"],
    slot: a.slot_id !== null && a.slot_name !== null ? { id: a.slot_id, name: a.slot_name } : null,
    queuedAt: isoOrNull(a.queued_at),
    assignedAt: isoOrNull(a.assigned_at),
    joinedMarkedAt: isoOrNull(a.joined_marked_at),
    resultAt: isoOrNull(a.result_at),
    resultBy: personRefOrNull(a.result_by, a.result_nick),
  }));

  const eventRows = await queryAll<EventRow>(
    d1,
    historyScopes.length === 0 && !subHistory
      ? sqlf`SELECT 1 WHERE 0`
      : sqlf`${EVENT_SELECT} WHERE e.player_id = ${id} AND ${
          historyScopes.length > 0 ? scopeCond(historyScopes) : sqlf`e.scope = 'MEMBER'`
        } ORDER BY e.id DESC LIMIT 100`,
  );
  const extra = await queryFirst<{
    waiting: number;
    linked: number;
    sync: string;
    leads: string | null;
    in_game_clan: number;
    whatsapp_joined: number;
    discord_joined: number;
    game_tag_applied: number;
  }>(
    d1,
    sqlf`SELECT EXISTS (SELECT 1 FROM division_waitlist w WHERE w.player_id = ${id} AND w.state = 'WAITING') AS waiting,
                (discord_user_id IS NOT NULL) AS linked, discord_sync_status AS sync,
                (SELECT group_concat(ds.division_id || ':' || dd.name, '|') FROM division_subadmins ds
                   JOIN divisions dd ON dd.id = ds.division_id WHERE ds.player_id = players.id AND ds.active = 1) AS leads,
                in_game_clan, whatsapp_joined, discord_joined, game_tag_applied
         FROM players WHERE id = ${id}`,
  );

  return {
    id: p.id,
    code: personRef(p).code,
    uid: p.uid,
    nick: p.nick,
    gamePlatform: p.gamePlatform as StaffPlayerDetail["gamePlatform"],
    commPlatform: p.commPlatform as StaffPlayerDetail["commPlatform"],
    createdAt: iso(p.createdAt),
    role: p.role as StaffPlayerDetail["role"],
    isFounder: p.isFounder === 1,
    applicationStatus: p.applicationStatus as StaffPlayerDetail["applicationStatus"],
    applicationDecidedAt: isoOrNull(p.applicationDecidedAt),
    applicationDecidedBy: personRefOrNull(decidedBy?.id, decidedBy?.nick),
    memberStatus: p.memberStatus as StaffPlayerDetail["memberStatus"],
    memberSince: isoOrNull(p.memberSince),
    integrationStatus: p.integrationStatus as StaffPlayerDetail["integrationStatus"],
    division,
    flags: flagsOf(extra ?? { in_game_clan: 0, whatsapp_joined: 0, discord_joined: 0, game_tag_applied: 0 }),
    discord: {
      linked: extra?.linked === 1,
      syncStatus: (extra?.sync ?? "NOT_LINKED") as StaffPlayerDetail["discord"]["syncStatus"],
    },
    waitingDivision: extra?.waiting === 1,
    subadminOf: parseLeads(extra?.leads ?? null),
    ...personalFields(p, hidden),
    hiddenFields: hidden,
    attempts,
    events: eventRows.map(toEventView),
  };
}

export async function evaluationBoard(d1: D1Database): Promise<StaffEvaluation> {
  const settings = await queryFirst<{ whatsapp_enabled: number; discord_enabled: number }>(
    d1,
    sqlf`SELECT whatsapp_enabled, discord_enabled FROM settings WHERE id = 1`,
  );
  const build = async (kind: EvalPlatform, enabled: boolean): Promise<EvaluationPlatformBoard> => {
    const queue = await queryAll<{ attempt_id: number; player_id: number; nick: string; queued_at: number }>(
      d1,
      sqlf`SELECT a.id AS attempt_id, a.player_id, p.nick, a.queued_at
           FROM attempts a JOIN players p ON p.id = a.player_id
           WHERE a.platform = ${kind} AND a.state = 'QUEUED' ORDER BY a.queued_at, a.id`,
    );
    const slots = await queryAll<{
      id: number;
      name: string;
      position: number;
      sort_order: number;
      enabled: number;
      state: string;
      player_id: number | null;
      nick: string | null;
      assigned_at: number | null;
      joined_marked_at: number | null;
      has_invite: number;
    }>(
      d1,
      sqlf`SELECT s.id, s.name, s.position, s.sort_order, s.enabled, s.state,
                  (s.invite_url IS NOT NULL AND s.invite_url <> '') AS has_invite,
                  a.player_id, p.nick, a.assigned_at, a.joined_marked_at
           FROM slots s
           LEFT JOIN attempts a ON a.slot_id = s.id AND a.state = 'ASSIGNED'
           LEFT JOIN players p ON p.id = a.player_id
           WHERE s.kind = ${kind} ORDER BY s.sort_order, s.id`,
    );
    return {
      kind,
      enabled,
      queue: queue.map((q, i) => ({
        position: i + 1,
        attemptId: q.attempt_id,
        playerId: q.player_id,
        code: personRef({ id: q.player_id, nick: q.nick }).code,
        nick: q.nick,
        since: iso(q.queued_at),
      })),
      slots: slots.map((s) => ({
        id: s.id,
        name: s.name,
        position: s.position,
        sortOrder: s.sort_order,
        enabled: s.enabled === 1,
        // Só diz SE há link (o endereço em si fica restrito a quem gerencia vagas). Vaga sem link não é entregue a ninguém.
        hasInvite: s.has_invite === 1,
        state: s.state as EvaluationPlatformBoard["slots"][number]["state"],
        occupant:
          s.player_id !== null && s.nick !== null
            ? {
                ...personRef({ id: s.player_id, nick: s.nick }),
                since: isoOrNull(s.assigned_at),
                joinedMarked: s.joined_marked_at !== null,
              }
            : null,
      })),
    };
  };
  return {
    WHATSAPP: await build("WHATSAPP", settings?.whatsapp_enabled === 1),
    DISCORD: await build("DISCORD", settings?.discord_enabled === 1),
  };
}

export async function staffEvents(
  d1: D1Database,
  auth: AuthContext,
  query: { scope?: EventScope; before?: number; limit: number; divisionId?: number },
): Promise<Page<StaffEventView>> {
  const pr = principal(auth);
  const scopes = scopesFor(auth);
  const conds: Frag[] = [];
  if (query.divisionId !== undefined) {
    // histórico de UMA divisão: o Administrador com histórico global vê tudo dela; o Subadmin só a própria (conferido na rota)
    const own = auth.subadmin.some(
      (s) => s.divisionId === query.divisionId && s.permissions.includes("viewOwnDivisionHistory"),
    );
    if (scopes.length === 0 && !own) throw new ApiError("FORBIDDEN");
    conds.push(sqlf`e.division_id = ${query.divisionId}`);
  } else if (scopes.length === 0) {
    throw new ApiError("FORBIDDEN");
  }
  if (query.scope) {
    if (scopes.length > 0 && !scopes.includes(query.scope)) throw new ApiError("FORBIDDEN");
    conds.push(sqlf`e.scope = ${query.scope}`);
  } else if (scopes.length > 0) conds.push(scopeCond(scopes));
  if (query.before) conds.push(sqlf`e.id < ${query.before}`);
  const cond = conds.reduce((a, b) => sqlf`${a} AND ${b}`);
  void pr;
  const rows = await queryAll<EventRow>(
    d1,
    sqlf`${EVENT_SELECT} WHERE ${cond} ORDER BY e.id DESC LIMIT ${query.limit + 1}`,
  );
  const more = rows.length > query.limit;
  const items = rows.slice(0, query.limit).map(toEventView);
  return { items, nextCursor: more ? (items[items.length - 1]?.id ?? null) : null };
}
