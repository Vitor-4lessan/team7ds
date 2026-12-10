import type { MemberFlag, MemberStatus } from "../../../shared/constants";
import type { BanRequestView, MemberFlags, ModMemberItem, Page } from "../../../shared/api-types";
import { parsePlayerCode, playerCode } from "../../../shared/code";
import { guardStmt, queryAll, queryFirst, runBatch } from "../../db/raw";
import { Frag, inList, sqlf } from "../../db/sqlf";
import type { AuthContext } from "../../env";
import { eventFor, forPlayerId } from "../../lib/events";
import { ApiError } from "../../lib/http-error";
import { hasAdmin, hasSubadminIn, scopeIncludes, type Scope } from "../../lib/permissions";
import { isoOrNull, now } from "../../lib/time";
import { likePattern, personRefOrNull } from "../../lib/view";
import { principal } from "../../middleware/permit";
import { enqueueReconcile } from "../discord/outbox";
import { unlink } from "../discord/link";
import { processWaitlist } from "../divisions/service";
import { autoResolveStmts, notifyStmts } from "../notifications/service";

export const FLAG_COLUMNS: Record<MemberFlag, string> = {
  inGameClan: "in_game_clan",
  whatsappJoined: "whatsapp_joined",
  discordJoined: "discord_joined",
  gameTagApplied: "game_tag_applied",
};

interface MemberRow {
  id: number;
  uid: string;
  nick: string;
  member_status: string;
  role: string;
  is_founder: number;
  integration_status: string;
  division_id: number | null;
  division_name: string | null;
  member_since: number | null;
  comm_platform: string;
  in_game_clan: number;
  whatsapp_joined: number;
  discord_joined: number;
  game_tag_applied: number;
  discord_linked: number;
  discord_sync_status: string;
  waiting: number;
  pending_ban: number;
  leads: string | null;
}

export const MEMBER_SELECT = sqlf`
  SELECT p.id, p.uid, p.nick, p.member_status, p.role, p.is_founder, p.integration_status, p.division_id,
         d.name AS division_name, p.member_since, p.comm_platform,
         p.in_game_clan, p.whatsapp_joined, p.discord_joined, p.game_tag_applied,
         (p.discord_user_id IS NOT NULL) AS discord_linked, p.discord_sync_status,
         EXISTS (SELECT 1 FROM division_waitlist w WHERE w.player_id = p.id AND w.state = 'WAITING') AS waiting,
         EXISTS (SELECT 1 FROM ban_requests b WHERE b.target_player_id = p.id AND b.status = 'PENDING') AS pending_ban,
         (SELECT group_concat(ds.division_id || ':' || dd.name, '|') FROM division_subadmins ds
            JOIN divisions dd ON dd.id = ds.division_id WHERE ds.player_id = p.id AND ds.active = 1) AS leads
  FROM players p LEFT JOIN divisions d ON d.id = p.division_id`;

export const flagsOf = (
  r: Pick<MemberRow, "in_game_clan" | "whatsapp_joined" | "discord_joined" | "game_tag_applied">,
): MemberFlags => ({
  inGameClan: r.in_game_clan === 1,
  whatsappJoined: r.whatsapp_joined === 1,
  discordJoined: r.discord_joined === 1,
  gameTagApplied: r.game_tag_applied === 1,
});

export const parseLeads = (raw: string | null): Array<{ divisionId: number; divisionName: string }> =>
  raw
    ? raw.split("|").map((x) => {
        const i = x.indexOf(":");
        return { divisionId: Number(x.slice(0, i)), divisionName: x.slice(i + 1) };
      })
    : [];

export const toMemberItem = (r: MemberRow): ModMemberItem => ({
  id: r.id,
  code: playerCode(r.id),
  nick: r.nick,
  uid: r.uid,
  memberStatus: r.member_status as ModMemberItem["memberStatus"],
  role: r.role as ModMemberItem["role"],
  isFounder: r.is_founder === 1,
  integrationStatus: r.integration_status as ModMemberItem["integrationStatus"],
  division: r.division_id !== null && r.division_name !== null ? { id: r.division_id, name: r.division_name } : null,
  memberSince: isoOrNull(r.member_since),
  commPlatform: r.comm_platform as ModMemberItem["commPlatform"],
  flags: flagsOf(r),
  discord: {
    linked: r.discord_linked === 1,
    syncStatus: r.discord_sync_status as ModMemberItem["discord"]["syncStatus"],
  },
  waitingDivision: r.waiting === 1,
  subadminOf: parseLeads(r.leads),
  pendingBanRequest: r.pending_ban === 1,
});

/**
 * Lista membros APENAS dentro do escopo do ator (o filtro é SQL, não do navegador):
 * Administrador com viewMembers (ou o Fundador) vê todos; Subadmin vê só as divisões com viewDivisionMembers.
 */
export async function listMembers(
  d1: D1Database,
  scope: Scope,
  query: { status?: MemberStatus; q?: string; before?: number; limit: number; noDivision?: boolean },
): Promise<Page<ModMemberItem>> {
  if (!scope.all && scope.divisionIds.length === 0) throw new ApiError("FORBIDDEN");
  const where: Frag[] = [
    sqlf`(p.member_status <> 'NOT_MEMBER' ${scope.all ? sqlf`OR EXISTS (SELECT 1 FROM division_waitlist w WHERE w.player_id = p.id AND w.state = 'WAITING')` : sqlf``})`,
  ];
  if (!scope.all) where.push(sqlf`p.division_id IN ${inList(scope.divisionIds)}`);
  if (query.status) where.push(sqlf`p.member_status = ${query.status}`);
  if (query.noDivision) where.push(sqlf`p.division_id IS NULL`);
  if (query.before) where.push(sqlf`p.id < ${query.before}`);
  if (query.q) {
    const id = parsePlayerCode(query.q);
    const like = likePattern(query.q);
    where.push(
      id !== null
        ? sqlf`(p.id = ${id} OR p.uid = ${query.q})`
        : sqlf`(p.nick LIKE ${like} ESCAPE '\\' OR p.uid LIKE ${likePattern(query.q, "prefix")} ESCAPE '\\')`,
    );
  }
  const cond = where.reduce((acc, w) => sqlf`${acc} AND ${w}`);
  const rows = await queryAll<MemberRow>(
    d1,
    sqlf`${MEMBER_SELECT} WHERE ${cond} ORDER BY p.id DESC LIMIT ${query.limit + 1}`,
  );
  const more = rows.length > query.limit;
  const items = rows.slice(0, query.limit).map(toMemberItem);
  return { items, nextCursor: more ? (items[items.length - 1]?.id ?? null) : null };
}

interface Target {
  id: number;
  member_status: string;
  role: string;
  is_founder: number;
  division_id: number | null;
  division_name: string | null;
}

async function loadTarget(d1: D1Database, id: number): Promise<Target> {
  const t = await queryFirst<Target>(
    d1,
    sqlf`SELECT p.id, p.member_status, p.role, p.is_founder, p.division_id, d.name AS division_name
         FROM players p LEFT JOIN divisions d ON d.id = p.division_id WHERE p.id = ${id}`,
  );
  if (!t) throw new ApiError("NOT_FOUND");
  return t;
}

/**
 * Troca de Discord (a pessoa avisa a administração): o Fundador, um Administrador com `manageMemberFlags` ou um Subadmin
 * da divisão da pessoa (grant `manageDivisionMemberFlags`) grava o novo Discord e libera um novo vínculo. Se já havia
 * vínculo, o bot remove os cargos internos e o desfaz; depois a própria pessoa gera um código novo no Perfil.
 */
export async function changeDiscordContact(
  d1: D1Database,
  a: AuthContext,
  id: number,
  input: { discordDisplay?: string | undefined; discordUsername?: string | undefined },
): Promise<void> {
  const t = await loadTarget(d1, id);
  if (t.is_founder === 1) throw new ApiError("FORBIDDEN", { message: FOUNDER_MSG });
  if (!allowed(a, t, "manageMemberFlags", "manageDivisionMemberFlags")) throw new ApiError("FORBIDDEN");
  if (t.role === "ADMIN" && !a.isFounder)
    throw new ApiError("FORBIDDEN", { message: "Só o Fundador altera o Discord de um Administrador." });
  if (t.member_status !== "ACTIVE" && t.member_status !== "INACTIVE")
    throw new ApiError("STATE_CHANGED", { message: "Esta pessoa não é membro do clã." });
  const cur = await queryFirst<{ comm_platform: string; linked: number }>(
    d1,
    sqlf`SELECT comm_platform, (discord_user_id IS NOT NULL) AS linked FROM players WHERE id = ${id}`,
  );
  if (!cur) throw new ApiError("NOT_FOUND");
  const at = now();
  await runBatch(d1, [
    guardStmt(sqlf`(SELECT comm_platform FROM players WHERE id = ${id}) = ${cur.comm_platform}`),
    sqlf`UPDATE players SET discord_display = ${input.discordDisplay ?? null}, discord_username = ${input.discordUsername ?? null},
                            comm_platform = CASE comm_platform WHEN 'WHATSAPP' THEN 'BOTH' ELSE comm_platform END
         WHERE id = ${id}`,
    // o código que estava aberto era do Discord antigo: deixa de valer
    sqlf`UPDATE discord_link_codes SET invalidated_at = ${at} WHERE player_id = ${id} AND used_at IS NULL AND invalidated_at IS NULL`,
    eventFor({ type: "DISCORD_CHANGED", at, actorId: a.player.id, divisionId: t.division_id }, forPlayerId(id)),
  ]);
  if (cur.linked === 1) await unlink(d1, id);
}

const FOUNDER_MSG = "O Fundador não pode ser alterado pelo site.";

/** O ator pode agir sobre o alvo por permissão de Administrador (global) ou de Subadmin (divisão do alvo)? */
function allowed(
  a: AuthContext,
  t: Target,
  admin: Parameters<typeof hasAdmin>[1],
  sub: Parameters<typeof hasSubadminIn>[2],
): boolean {
  const p = principal(a);
  if (hasAdmin(p, admin)) return true;
  return t.division_id !== null && hasSubadminIn(p, t.division_id, sub);
}

/**
 * Situação do membro: ACTIVE <-> INACTIVE. BANIDO NUNCA sai daqui: só a revisão de um pedido de banimento bane.
 * Fundador sempre pode; Administrador só com changeMemberStatus; Subadmin só na própria divisão e com o grant.
 * Alvo equipe: Subadmin nunca age sobre Administrador/Fundador; Administrador não age sobre outro Administrador.
 */
export async function changeMemberStatus(
  d1: D1Database,
  a: AuthContext,
  id: number,
  status: "ACTIVE" | "INACTIVE",
): Promise<void> {
  const t = await loadTarget(d1, id);
  if (t.is_founder === 1) throw new ApiError("FORBIDDEN", { message: FOUNDER_MSG });
  if (!allowed(a, t, "changeMemberStatus", "changeDivisionMemberStatus")) throw new ApiError("FORBIDDEN");
  if (t.role === "ADMIN" && !a.isFounder)
    throw new ApiError("FORBIDDEN", { message: "Só o Fundador altera a situação de um Administrador." });
  if (t.member_status === "NOT_MEMBER" || t.member_status === "BANNED")
    throw new ApiError("STATE_CHANGED", { message: "Esta pessoa não é membro (ou está banida)." });
  if (t.member_status === status) throw new ApiError("STATE_CHANGED", { message: "O membro já está nesta situação." });

  const at = now();
  await runBatch(d1, [
    guardStmt(
      sqlf`(SELECT member_status FROM players WHERE id = ${id}) = ${t.member_status} AND (SELECT is_founder FROM players WHERE id = ${id}) = 0`,
    ),
    // Inativo continua ocupando a vaga da divisão (não libera vaga fictícia), mas perde os cargos internos no Discord.
    sqlf`UPDATE players SET member_status = ${status} WHERE id = ${id}`,
    eventFor(
      {
        type: "MEMBER_STATUS_CHANGED",
        at,
        actorId: a.player.id,
        detail: { before: t.member_status, after: status },
        divisionId: t.division_id,
      },
      forPlayerId(id),
    ),
    ...enqueueReconcile(id, at),
  ]);
}

// ---------------------------------------------------------------------------
// Flags de acompanhamento (4 booleanos manuais; cadastro e vínculo Discord NUNCA as preenchem)
// ---------------------------------------------------------------------------

export async function setFlags(
  d1: D1Database,
  a: AuthContext,
  id: number,
  patch: Partial<Record<MemberFlag, boolean>>,
): Promise<MemberFlags> {
  const cur = await queryFirst<MemberRow>(d1, sqlf`${MEMBER_SELECT} WHERE p.id = ${id}`);
  if (!cur) throw new ApiError("NOT_FOUND");
  const t: Target = {
    id,
    member_status: cur.member_status,
    role: cur.role,
    is_founder: cur.is_founder,
    division_id: cur.division_id,
    division_name: cur.division_name,
  };
  if (!allowed(a, t, "manageMemberFlags", "manageDivisionMemberFlags")) throw new ApiError("FORBIDDEN");
  const before = flagsOf(cur);
  const comm = cur.comm_platform;
  const changes = (Object.keys(patch) as MemberFlag[]).filter((k) => patch[k] !== undefined && patch[k] !== before[k]);
  // WhatsApp só existe para quem escolheu WhatsApp/os dois; Discord só para Discord/os dois (uma plataforma não confirma a outra).
  for (const k of changes) {
    if (k === "whatsappJoined" && comm === "DISCORD")
      throw new ApiError("VALIDATION_FAILED", {
        message: "Esta pessoa não escolheu o WhatsApp.",
        fields: { whatsappJoined: "Não se aplica." },
      });
    if (k === "discordJoined" && comm === "WHATSAPP")
      throw new ApiError("VALIDATION_FAILED", {
        message: "Esta pessoa não escolheu o Discord.",
        fields: { discordJoined: "Não se aplica." },
      });
  }
  if (changes.length === 0) return before;
  const at = now();
  const sets = changes.map((k) => new Frag(`${FLAG_COLUMNS[k]} = ?`, [patch[k] ? 1 : 0]));
  const guards = changes.map((k) => new Frag(`${FLAG_COLUMNS[k]} = ?`, [before[k] ? 1 : 0]));
  await runBatch(d1, [
    guardStmt(
      sqlf`EXISTS (SELECT 1 FROM players WHERE id = ${id} AND ${guards.reduce((x, y) => sqlf`${x} AND ${y}`)})`,
    ),
    sqlf`UPDATE players SET ${sets.reduce((x, y) => sqlf`${x}, ${y}`)} WHERE id = ${id}`,
    eventFor(
      {
        type: "FLAGS_CHANGED",
        at,
        actorId: a.player.id,
        divisionId: cur.division_id,
        detail: Object.fromEntries(changes.map((k) => [k, patch[k] ? 1 : 0])),
      },
      forPlayerId(id),
    ),
  ]);
  return { ...before, ...Object.fromEntries(changes.map((k) => [k, patch[k] === true])) } as MemberFlags;
}

// ---------------------------------------------------------------------------
// Cargo de Administrador (só o Fundador). Começa SEM nenhuma permissão.
// ---------------------------------------------------------------------------

export async function setAdminRole(d1: D1Database, a: AuthContext, id: number, admin: boolean): Promise<void> {
  if (!a.isFounder) throw new ApiError("FORBIDDEN");
  const t = await loadTarget(d1, id);
  if (t.is_founder === 1) throw new ApiError("FORBIDDEN", { message: FOUNDER_MSG });
  if (t.member_status !== "ACTIVE")
    throw new ApiError("STATE_CHANGED", { message: "Só membros ativos podem ser Administradores." });
  const next = admin ? "ADMIN" : "PLAYER";
  if (t.role === next) throw new ApiError("STATE_CHANGED", { message: "O membro já está com este cargo." });
  const at = now();
  await runBatch(d1, [
    guardStmt(
      sqlf`(SELECT role FROM players WHERE id = ${id}) = ${t.role} AND (SELECT member_status FROM players WHERE id = ${id}) = 'ACTIVE' AND (SELECT is_founder FROM players WHERE id = ${id}) = 0`,
    ),
    // ao rebaixar, o gatilho apaga as exceções individuais; ao promover, NADA é concedido (tudo herda o padrão global, desligado)
    sqlf`UPDATE players SET role = ${next} WHERE id = ${id}`,
    eventFor(
      { type: "ROLE_CHANGED", at, actorId: a.player.id, detail: { before: t.role, after: next } },
      forPlayerId(id),
    ),
    ...enqueueReconcile(id, at),
    // aviso de promoção no Chat-Admin: gerado pelo bot quando o cargo ADMINISTRADORES for efetivamente adicionado
  ]);
}

/** Integração (links das comunidades) confirmada à mão. */
export async function confirmIntegration(d1: D1Database, a: AuthContext, id: number): Promise<void> {
  const t = await queryFirst<{
    integration_status: string;
    division_id: number | null;
    member_status: string;
    role: string;
    is_founder: number;
    division_name: string | null;
  }>(
    d1,
    sqlf`SELECT integration_status, division_id, member_status, role, is_founder, NULL AS division_name FROM players WHERE id = ${id}`,
  );
  if (!t) throw new ApiError("NOT_FOUND");
  if (!allowed(a, { id, ...t }, "manageMemberFlags", "manageDivisionMemberFlags")) throw new ApiError("FORBIDDEN");
  if (t.integration_status !== "PENDING") throw new ApiError("STATE_CHANGED");
  const at = now();
  await runBatch(d1, [
    guardStmt(sqlf`(SELECT integration_status FROM players WHERE id = ${id}) = 'PENDING'`),
    sqlf`UPDATE players SET integration_status = 'CONFIRMED' WHERE id = ${id}`,
    eventFor({ type: "INTEGRATION_CONFIRMED", at, actorId: a.player.id }, forPlayerId(id)),
  ]);
}

// ---------------------------------------------------------------------------
// Pedido de banimento: Subadmin pede; Fundador (ou Administrador com reviewBanRequests) decide. Nunca é automático.
// ---------------------------------------------------------------------------

export async function requestBan(d1: D1Database, a: AuthContext, targetId: number, reason: string): Promise<number> {
  const t = await loadTarget(d1, targetId);
  if (t.is_founder === 1) throw new ApiError("FORBIDDEN", { message: FOUNDER_MSG });
  if (t.member_status === "BANNED" || t.member_status === "NOT_MEMBER")
    throw new ApiError("STATE_CHANGED", { message: "Esta pessoa não é membro ativa nem inativa." });
  if (targetId === a.player.id)
    throw new ApiError("FORBIDDEN", { message: "Você não pode pedir o banimento de si mesmo." });
  const p = principal(a);
  let divisionId: number | null = null;
  if (a.isFounder || hasAdmin(p, "reviewBanRequests")) {
    divisionId = t.division_id; // quem decide também pode abrir o pedido (a revisão exige outra pessoa, salvo o Fundador)
  } else {
    // Subadmin: só alvo da PRÓPRIA divisão, com o grant, e nunca equipe (Administrador/Subadmin de outro lugar)
    if (t.division_id === null || !hasSubadminIn(p, t.division_id, "requestMemberBan")) throw new ApiError("FORBIDDEN");
    if (t.role === "ADMIN")
      throw new ApiError("FORBIDDEN", { message: "Subadmin não pode pedir o banimento de um Administrador." });
    divisionId = t.division_id;
  }
  const at = now();
  await runBatch(d1, [
    guardStmt(sqlf`NOT EXISTS (SELECT 1 FROM ban_requests WHERE target_player_id = ${targetId} AND status = 'PENDING')
                   AND (SELECT member_status FROM players WHERE id = ${targetId}) IN ('ACTIVE','INACTIVE')`),
    sqlf`INSERT INTO ban_requests (target_player_id, requested_by, division_id, reason, created_at)
         VALUES (${targetId}, ${a.player.id}, ${divisionId}, ${reason}, ${at})`,
    eventFor({ type: "BAN_REQUESTED", at, actorId: a.player.id, divisionId }, forPlayerId(targetId)),
    ...notifyStmts({
      type: "BAN_REQUESTED",
      title: "Pedido de banimento aguardando decisão",
      summary: "Um pedido de banimento do clã precisa de revisão.",
      targetPath: "/gestao/banimentos",
      dedupeKey: `BAN:${targetId}:${at}`,
      at,
      subjectPlayerId: targetId,
    }),
  ]);
  const row = await queryFirst<{ id: number }>(
    d1,
    sqlf`SELECT id FROM ban_requests WHERE target_player_id = ${targetId} AND status = 'PENDING'`,
  );
  return row?.id ?? 0;
}

interface BanRow {
  id: number;
  status: string;
  target_id: number;
  target_nick: string;
  by_id: number | null;
  by_nick: string | null;
  division_id: number | null;
  division_name: string | null;
  reason: string;
  created_at: number;
  rev_id: number | null;
  rev_nick: string | null;
  reviewed_at: number | null;
  review_note: string | null;
}

export async function listBanRequests(
  d1: D1Database,
  a: AuthContext,
  status: "PENDING" | "ALL",
): Promise<BanRequestView[]> {
  const p = principal(a);
  const reviewer = hasAdmin(p, "reviewBanRequests");
  // Revisores veem todos; Subadmin só os pedidos que ele mesmo abriu (estado do próprio pedido).
  const where = reviewer ? sqlf`1 = 1` : sqlf`b.requested_by = ${a.player.id}`;
  const rows = await queryAll<BanRow>(
    d1,
    sqlf`SELECT b.id, b.status, t.id AS target_id, t.nick AS target_nick, b.requested_by AS by_id, u.nick AS by_nick,
                b.division_id, d.name AS division_name, b.reason, b.created_at,
                b.reviewed_by AS rev_id, r.nick AS rev_nick, b.reviewed_at, b.review_note
         FROM ban_requests b JOIN players t ON t.id = b.target_player_id
         LEFT JOIN players u ON u.id = b.requested_by LEFT JOIN players r ON r.id = b.reviewed_by
         LEFT JOIN divisions d ON d.id = b.division_id
         WHERE ${where} ${status === "PENDING" ? sqlf`AND b.status = 'PENDING'` : sqlf``}
         ORDER BY b.id DESC LIMIT 100`,
  );
  return rows.map((r) => ({
    id: r.id,
    status: r.status as BanRequestView["status"],
    target: { id: r.target_id, code: playerCode(r.target_id), nick: r.target_nick },
    requestedBy: personRefOrNull(r.by_id, r.by_nick),
    division: r.division_id !== null && r.division_name !== null ? { id: r.division_id, name: r.division_name } : null,
    reason: r.reason,
    createdAt: new Date(r.created_at).toISOString(),
    reviewedBy: personRefOrNull(r.rev_id, r.rev_nick),
    reviewedAt: isoOrNull(r.reviewed_at),
    reviewNote: r.review_note,
    canReview: r.status === "PENDING" && reviewer && (a.isFounder || r.by_id !== a.player.id),
  }));
}

/** Aprovar bane DO CLÃ: tira da divisão, revoga permissões, apaga sessões, cancela espera e manda o Discord remover só cargos internos. */
export async function reviewBanRequest(
  d1: D1Database,
  a: AuthContext,
  id: number,
  decision: "APPROVE" | "REJECT",
  note?: string,
): Promise<void> {
  if (!hasAdmin(principal(a), "reviewBanRequests")) throw new ApiError("FORBIDDEN");
  const req = await queryFirst<{
    id: number;
    status: string;
    target_player_id: number;
    requested_by: number | null;
    division_id: number | null;
  }>(d1, sqlf`SELECT id, status, target_player_id, requested_by, division_id FROM ban_requests WHERE id = ${id}`);
  if (!req) throw new ApiError("NOT_FOUND");
  if (req.status !== "PENDING") throw new ApiError("STATE_CHANGED");
  if (req.requested_by === a.player.id && !a.isFounder)
    throw new ApiError("FORBIDDEN", { message: "Você não pode decidir o seu próprio pedido." });
  const t = await loadTarget(d1, req.target_player_id);
  if (t.is_founder === 1) throw new ApiError("FORBIDDEN", { message: FOUNDER_MSG });
  // Administrador não bane outra pessoa da equipe com o mesmo nível: só o Fundador remove vínculos administrativos.
  if (decision === "APPROVE" && t.role === "ADMIN" && !a.isFounder)
    throw new ApiError("FORBIDDEN", { message: "Só o Fundador bane um Administrador." });
  const at = now();
  const stmts: Frag[] = [
    guardStmt(
      sqlf`(SELECT status FROM ban_requests WHERE id = ${id}) = 'PENDING' AND (SELECT is_founder FROM players WHERE id = ${t.id}) = 0`,
    ),
    sqlf`UPDATE ban_requests SET status = ${decision === "APPROVE" ? "APPROVED" : "REJECTED"}, reviewed_by = ${a.player.id},
           reviewed_at = ${at}, review_note = ${note ?? null} WHERE id = ${id}`,
    eventFor(
      {
        type: decision === "APPROVE" ? "BAN_APPROVED" : "BAN_REJECTED",
        at,
        actorId: a.player.id,
        note,
        divisionId: req.division_id,
      },
      forPlayerId(t.id),
    ),
    ...autoResolveStmts(`BAN:${t.id}:%`, at, decision === "APPROVE" ? "Banimento aprovado." : "Pedido rejeitado."),
  ];
  if (decision === "APPROVE") {
    // cargos Discord: o bot lê o estado NOVO (BANNED) e retira só os cargos internos; 👥 | Membros permanece (banimento é do clã)
    stmts.push(
      sqlf`DELETE FROM sessions WHERE player_id = ${t.id}`,
      sqlf`UPDATE division_subadmins SET active = 0, removed_at = ${at}, removed_by = ${a.player.id} WHERE player_id = ${t.id} AND active = 1`,
      sqlf`DELETE FROM admin_permission_overrides WHERE player_id = ${t.id}`,
      sqlf`UPDATE division_waitlist SET state = 'CANCELLED', resolved_at = ${at} WHERE player_id = ${t.id} AND state = 'WAITING'`,
      ...(t.division_id !== null
        ? [
            eventFor(
              {
                type: "DIVISION_CHANGED",
                at,
                actorId: a.player.id,
                divisionId: t.division_id,
                detail: { before: t.division_name, after: null },
              },
              forPlayerId(t.id),
            ),
          ]
        : []),
      sqlf`UPDATE players SET member_status = 'BANNED', division_id = NULL, role = 'PLAYER' WHERE id = ${t.id}`,
      eventFor(
        {
          type: "MEMBER_STATUS_CHANGED",
          at,
          actorId: a.player.id,
          detail: { before: t.member_status, after: "BANNED" },
          divisionId: req.division_id,
        },
        forPlayerId(t.id),
      ),
      ...enqueueReconcile(t.id, at),
    );
  }
  await runBatch(d1, stmts);
  if (decision === "APPROVE" && t.division_id !== null) await processWaitlist(d1, a.player.id);
}

/** Solicitar transferência NÃO executa nada: vira um aviso para quem pode alocar (Fundador / assignMembersToDivisions). */
export async function requestTransfer(
  d1: D1Database,
  a: AuthContext,
  id: number,
  toDivisionId: number | null,
  note?: string,
): Promise<void> {
  const t = await loadTarget(d1, id);
  if (t.is_founder === 1) throw new ApiError("FORBIDDEN", { message: FOUNDER_MSG });
  if (t.member_status !== "ACTIVE" && t.member_status !== "INACTIVE")
    throw new ApiError("STATE_CHANGED", { message: "Esta pessoa não é membro." });
  if (!allowed(a, t, "assignMembersToDivisions", "requestMemberTransfer")) throw new ApiError("FORBIDDEN");
  const to =
    toDivisionId === null
      ? null
      : await queryFirst<{ name: string }>(
          d1,
          sqlf`SELECT name FROM divisions WHERE id = ${toDivisionId} AND active = 1`,
        );
  if (toDivisionId !== null && !to) throw new ApiError("NOT_FOUND");
  const at = now();
  await runBatch(d1, [
    eventFor(
      {
        type: "TRANSFER_REQUESTED",
        at,
        actorId: a.player.id,
        note,
        divisionId: t.division_id,
        detail: { from: t.division_name, to: to?.name ?? null },
      },
      forPlayerId(id),
    ),
    ...notifyStmts({
      type: "TRANSFER_REQUESTED",
      title: "Pedido de transferência de divisão",
      summary: `Transferência solicitada: ${t.division_name ?? "sem divisão"} → ${to?.name ?? "outra divisão"}.`,
      targetPath: "/gestao/membros",
      dedupeKey: `XFER:${id}:${Math.floor(at / 60000)}`,
      at,
      subjectPlayerId: id,
    }),
  ]);
}

export { loadTarget, scopeIncludes };
