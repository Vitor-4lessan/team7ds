import { DIVISION_RULES, type SubadminPermission } from "../../../shared/constants";
import type {
  DeactivationPreview,
  DivisionLeader,
  DivisionMoveResult,
  DivisionsOverview,
  DivisionView,
  WaitlistItem,
} from "../../../shared/api-types";
import { playerCode } from "../../../shared/code";
import { guardStmt, queryAll, queryFirst, runBatch } from "../../db/raw";
import { Frag, inList, sqlf } from "../../db/sqlf";
import type { AuthContext } from "../../env";
import { systemEvent } from "../../lib/events";
import { ApiError } from "../../lib/http-error";
import { isoOrNull, now } from "../../lib/time";
import type { Scope } from "../../lib/permissions";
import { enqueueDivisionCreate, enqueueDivisionDelete, enqueueReconcile } from "../discord/outbox";
import { autoResolveStmts, notifyStmts } from "../notifications/service";
import { type DivisionCandidate, leadershipReviewDue, planRedistribution, selectEligibleDivision } from "./rules";

// ---------------------------------------------------------------------------
// Leitura
// ---------------------------------------------------------------------------

interface DivRow {
  id: number;
  name: string;
  capacity: number;
  active: number;
  occupied: number;
  n_active: number;
  n_inactive: number;
  auto_allocation_enabled: number;
  auto_allocation_order: number;
  leadership_review_state: string;
  leadership_review_triggered_at: number | null;
  leadership_review_baseline_at: number;
}

const DIVISION_SELECT = sqlf`
  SELECT d.id, d.name, d.capacity, d.active, d.auto_allocation_enabled, d.auto_allocation_order,
         d.leadership_review_state, d.leadership_review_triggered_at, d.leadership_review_baseline_at,
         (SELECT count(*) FROM players p WHERE p.division_id = d.id) AS occupied,
         (SELECT count(*) FROM players p WHERE p.division_id = d.id AND p.member_status = 'ACTIVE') AS n_active,
         (SELECT count(*) FROM players p WHERE p.division_id = d.id AND p.member_status = 'INACTIVE') AS n_inactive
  FROM divisions d`;

const WEEK = DIVISION_RULES.leadershipReviewWindowDays * 86_400_000;

async function leadersOf(
  d1: D1Database,
  ids: number[],
  withPermissions: boolean,
): Promise<Map<number, DivisionLeader[]>> {
  const out = new Map<number, DivisionLeader[]>();
  if (ids.length === 0) return out;
  const rows = await queryAll<{ division_id: number; player_id: number; nick: string; perms: string | null }>(
    d1,
    sqlf`SELECT ds.division_id, p.id AS player_id, p.nick,
                (SELECT group_concat(g.permission_code) FROM division_subadmin_permission_grants g
                 WHERE g.division_subadmin_id = ds.id AND g.enabled = 1) AS perms
         FROM division_subadmins ds JOIN players p ON p.id = ds.player_id
         WHERE ds.active = 1 AND ds.division_id IN ${inList(ids)} ORDER BY ds.id`,
  );
  for (const r of rows) {
    const leader: DivisionLeader = { id: r.player_id, code: playerCode(r.player_id), nick: r.nick };
    if (withPermissions) leader.permissions = (r.perms ? r.perms.split(",") : []) as SubadminPermission[];
    out.set(r.division_id, [...(out.get(r.division_id) ?? []), leader]);
  }
  return out;
}

async function recentEntries(d1: D1Database, rows: DivRow[]): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  if (rows.length === 0) return out;
  const t = now();
  const counts = await queryAll<{ division_id: number; at: number }>(
    d1,
    sqlf`SELECT division_id, at FROM events WHERE type = 'DIVISION_ALLOCATED' AND at > ${t - WEEK}
           AND division_id IN ${inList(rows.map((r) => r.id))}`,
  );
  for (const r of rows) {
    const from = Math.max(t - WEEK, r.leadership_review_baseline_at);
    out.set(r.id, counts.filter((c) => c.division_id === r.id && c.at > from).length);
  }
  return out;
}

async function toViews(d1: D1Database, rows: DivRow[], founder: boolean, withCounts: boolean): Promise<DivisionView[]> {
  const leaders = await leadersOf(
    d1,
    rows.map((r) => r.id),
    founder,
  );
  const recent = await recentEntries(d1, rows);
  return rows.map((r) => {
    const l = leaders.get(r.id) ?? [];
    const view: DivisionView = {
      id: r.id,
      name: r.name,
      capacity: r.capacity,
      active: r.active === 1,
      occupied: r.occupied,
      free: Math.max(0, r.capacity - r.occupied),
      autoAllocationEnabled: r.auto_allocation_enabled === 1,
      autoAllocationOrder: r.auto_allocation_order,
      leaders: l,
      leaderCount: l.length,
      noLeaderAlert: r.active === 1 && l.length === 0,
      recentEntries: recent.get(r.id) ?? 0,
      leadershipReviewState: r.leadership_review_state as DivisionView["leadershipReviewState"],
      leadershipReviewTriggeredAt: isoOrNull(r.leadership_review_triggered_at),
    };
    if (withCounts) view.memberCounts = { active: r.n_active, inactive: r.n_inactive };
    return view;
  });
}

/** Lista as divisões que o ator pode ver (o escopo é aplicado AQUI, no SQL; o navegador nunca filtra). */
export async function listDivisions(
  d1: D1Database,
  a: AuthContext,
  scope: Scope,
  withCounts: boolean,
): Promise<DivisionsOverview> {
  const where = scope.all ? sqlf`1 = 1` : sqlf`d.id IN ${inList(scope.divisionIds)}`;
  const rows =
    scope.all || scope.divisionIds.length > 0
      ? await queryAll<DivRow>(d1, sqlf`${DIVISION_SELECT} WHERE ${where} ORDER BY d.auto_allocation_order, d.id`)
      : [];
  const divisions = await toViews(d1, rows, a.isFounder, withCounts);
  let waiting: WaitlistItem[] = [];
  let waitingTotal = 0;
  if (scope.all) {
    const w = await queryAll<{ id: number; player_id: number; nick: string; reason: string; created_at: number }>(
      d1,
      sqlf`SELECT w.id, w.player_id, p.nick, w.reason, w.created_at FROM division_waitlist w
           JOIN players p ON p.id = w.player_id WHERE w.state = 'WAITING' ORDER BY w.created_at, w.id LIMIT 100`,
    );
    waiting = w.map((x) => ({
      id: x.id,
      playerId: x.player_id,
      code: playerCode(x.player_id),
      nick: x.nick,
      reason: x.reason as WaitlistItem["reason"],
      since: new Date(x.created_at).toISOString(),
    }));
    waitingTotal =
      (await queryFirst<{ n: number }>(d1, sqlf`SELECT count(*) AS n FROM division_waitlist WHERE state = 'WAITING'`))
        ?.n ?? 0;
  }
  return { divisions, waiting, waitingTotal };
}

async function getRow(d1: D1Database, id: number): Promise<DivRow> {
  const row = await queryFirst<DivRow>(d1, sqlf`${DIVISION_SELECT} WHERE d.id = ${id}`);
  if (!row) throw new ApiError("NOT_FOUND");
  return row;
}

export async function getDivision(d1: D1Database, a: AuthContext, id: number): Promise<DivisionView> {
  const [v] = await toViews(d1, [await getRow(d1, id)], a.isFounder, true);
  return v as DivisionView;
}

export async function candidates(d1: D1Database): Promise<{ all: DivisionCandidate[]; last: number | null }> {
  const rows = await queryAll<DivRow>(d1, sqlf`${DIVISION_SELECT} ORDER BY d.auto_allocation_order, d.id`);
  const st = await queryFirst<{ last_division_id: number | null }>(
    d1,
    sqlf`SELECT last_division_id FROM division_allocation_state WHERE id = 1`,
  );
  return {
    all: rows.map((r) => ({
      id: r.id,
      active: r.active === 1,
      autoAllocation: r.auto_allocation_enabled === 1,
      order: r.auto_allocation_order,
      capacity: r.capacity,
      occupied: r.occupied,
    })),
    last: st?.last_division_id ?? null,
  };
}

// ---------------------------------------------------------------------------
// Alocação automática (usada pela aprovação na avaliação e pela fila de espera)
// ---------------------------------------------------------------------------

/** Condição de guarda: a divisão escolhida ainda é elegível e o cursor de rodízio não mudou desde a leitura. */
export function allocationGuard(divisionId: number, lastSeen: number | null): Frag {
  return sqlf`(SELECT active FROM divisions WHERE id = ${divisionId}) = 1
    AND (SELECT auto_allocation_enabled FROM divisions WHERE id = ${divisionId}) = 1
    AND (SELECT auto_allocation_enabled FROM settings WHERE id = 1) = 1
    AND (SELECT count(*) FROM players WHERE division_id = ${divisionId}) < (SELECT capacity FROM divisions WHERE id = ${divisionId})
    AND (SELECT last_division_id IS ${lastSeen} FROM division_allocation_state WHERE id = 1) = 1`;
}

export async function pickDivision(
  d1: D1Database,
): Promise<{ division: DivisionCandidate | null; last: number | null }> {
  const settings = await queryFirst<{ on: number }>(
    d1,
    sqlf`SELECT auto_allocation_enabled AS "on" FROM settings WHERE id = 1`,
  );
  const { all, last } = await candidates(d1);
  if (settings?.on !== 1) return { division: null, last };
  return { division: selectEligibleDivision(all, last), last };
}

/** Instruções (para o MESMO lote) que alocam um jogador numa divisão: cursor, eventos, tarefa Discord. */
export function allocateStmts(o: {
  playerId: number;
  divisionId: number;
  last: number | null;
  at: number;
  actorId: number | null;
  becomesMember: boolean;
}): Frag[] {
  return [
    guardStmt(allocationGuard(o.divisionId, o.last)),
    o.becomesMember
      ? sqlf`UPDATE players SET member_status = 'ACTIVE', member_since = ${o.at}, integration_status = 'PENDING', division_id = ${o.divisionId}
             WHERE id = ${o.playerId}`
      : sqlf`UPDATE players SET division_id = ${o.divisionId} WHERE id = ${o.playerId}`,
    sqlf`UPDATE division_allocation_state SET last_division_id = ${o.divisionId} WHERE id = 1`,
    sqlf`INSERT INTO events (at, type, scope, actor_id, player_id, subject_code, player_visible, detail, division_id)
         SELECT ${o.at}, 'DIVISION_ALLOCATED', 'MEMBER', ${o.actorId}, p.id, printf('7DS-C%04d', p.id), 1,
                json_object('after', (SELECT name FROM divisions WHERE id = ${o.divisionId}), 'auto', 1), ${o.divisionId}
         FROM players p WHERE p.id = ${o.playerId}`,
    ...enqueueReconcile(o.playerId, o.at),
  ];
}

/** Depois de qualquer entrada numa divisão: 15 novas alocações em 7 dias armam UM aviso para o Fundador (sem repetir). */
export async function checkLeadershipReview(d1: D1Database, divisionId: number): Promise<void> {
  const row = await queryFirst<DivRow>(d1, sqlf`${DIVISION_SELECT} WHERE d.id = ${divisionId}`);
  if (!row || row.active !== 1 || row.leadership_review_state !== "IDLE") return;
  const t = now();
  const ev = await queryAll<{ at: number }>(
    d1,
    sqlf`SELECT at FROM events WHERE type = 'DIVISION_ALLOCATED' AND division_id = ${divisionId} AND at > ${Math.max(t - WEEK, row.leadership_review_baseline_at)}`,
  );
  if (
    !leadershipReviewDue(
      ev.map((e) => e.at),
      t,
      row.leadership_review_baseline_at,
    )
  )
    return;
  try {
    await runBatch(d1, [
      guardStmt(sqlf`(SELECT leadership_review_state FROM divisions WHERE id = ${divisionId}) = 'IDLE'`),
      sqlf`UPDATE divisions SET leadership_review_state = 'DUE', leadership_review_triggered_at = ${t} WHERE id = ${divisionId}`,
      systemEvent({
        type: "DIVISION_LEADERSHIP_REVIEW_DUE",
        at: t,
        divisionId,
        detail: { division: row.name, entries: ev.length },
      }),
      ...notifyStmts({
        type: "DIVISION_LEADERSHIP_REVIEW_DUE",
        title: `${row.name}: hora de escolher a liderança`,
        summary: `${ev.length} novas entradas em menos de 7 dias. Inicie o período de convivência de 7 dias, faça a votação anônima fora do site e registre os 2 escolhidos.`,
        targetPath: `/gestao/divisoes?divisao=${divisionId}`,
        dedupeKey: `LEADREV:${divisionId}:${row.leadership_review_baseline_at}`,
        at: t,
        divisionId,
      }),
    ]);
  } catch (e) {
    if (!(e instanceof ApiError) || e.code !== "STATE_CHANGED") throw e; // outra execução armou primeiro
  }
}

/**
 * Fila de espera: FIFO por data de aprovação. Cada pessoa é um lote atômico com guarda; se outra aprovação ocupou a vaga
 * ou moveu o cursor (STATE_CHANGED), relê e tenta de novo (poucas vezes). Devolve quantas pessoas foram alocadas.
 */
export async function processWaitlist(d1: D1Database, actorId: number | null, max = 20): Promise<number> {
  let done = 0;
  let retries = 0;
  while (done < max && retries < 4) {
    const head = await queryFirst<{ id: number; player_id: number; reason: string }>(
      d1,
      sqlf`SELECT w.id, w.player_id, w.reason FROM division_waitlist w JOIN players p ON p.id = w.player_id
           WHERE w.state = 'WAITING' AND p.member_status <> 'BANNED' ORDER BY w.created_at, w.id LIMIT 1`,
    );
    if (!head) break;
    const { division, last } = await pickDivision(d1);
    if (!division) break;
    const t = now();
    try {
      await runBatch(d1, [
        guardStmt(sqlf`(SELECT state FROM division_waitlist WHERE id = ${head.id}) = 'WAITING'`),
        sqlf`UPDATE division_waitlist SET state = 'ASSIGNED', resolved_at = ${t}, division_id = ${division.id} WHERE id = ${head.id}`,
        ...allocateStmts({
          playerId: head.player_id,
          divisionId: division.id,
          last,
          at: t,
          actorId,
          becomesMember: head.reason === "NEW_APPROVAL",
        }),
        ...(head.reason === "NEW_APPROVAL"
          ? [
              sqlf`INSERT INTO events (at, type, scope, actor_id, player_id, subject_code, player_visible)
                  VALUES (${t}, 'MEMBER_CREATED', 'MEMBER', ${actorId}, ${head.player_id}, ${playerCode(head.player_id)}, 1)`,
            ]
          : []),
        ...autoResolveStmts(`NODIV:${head.player_id}:%`, t, "Divisão alocada."),
      ]);
      await checkLeadershipReview(d1, division.id);
      done++;
      retries = 0;
    } catch (e) {
      if (!(e instanceof ApiError) || (e.code !== "STATE_CHANGED" && e.code !== "CAPACITY_EXCEEDED")) throw e;
      retries++;
    }
  }
  return done;
}

// ---------------------------------------------------------------------------
// Criar, editar, remover
// ---------------------------------------------------------------------------

const nameTaken = () =>
  new ApiError("CONFLICT", {
    message: "Já existe uma divisão com este nome.",
    fields: { name: "Já existe uma divisão com este nome." },
  });

export async function createDivision(
  d1: D1Database,
  a: AuthContext,
  input: { name: string; capacity: number },
): Promise<DivisionView> {
  const at = now();
  try {
    await runBatch(d1, [
      sqlf`INSERT INTO divisions (name, capacity, active, auto_allocation_enabled) VALUES (${input.name}, ${input.capacity}, 1, 0)`,
      systemEvent({
        type: "SETTINGS_CHANGED",
        at,
        actorId: a.player.id,
        detail: { setting: "division.create", division: input.name, before: null, after: input.capacity },
      }),
    ]);
  } catch (e) {
    if (e instanceof ApiError && e.code === "STATE_CHANGED") throw nameTaken();
    throw e;
  }
  const row = await queryFirst<DivRow>(d1, sqlf`${DIVISION_SELECT} WHERE lower(d.name) = lower(${input.name})`);
  if (!row) throw new ApiError("INTERNAL_ERROR");
  await runBatch(d1, [enqueueDivisionCreate(row.id, row.name, at)]);
  await noLeaderNotice(d1, row.id, row.name, at);
  const [v] = await toViews(d1, [row], a.isFounder, true);
  return v as DivisionView;
}

/** Divisão ativa sem líder: alerta + aviso (Fundador e Administradores com viewDivisionManagement). Não bloqueia nada. */
export async function noLeaderNotice(d1: D1Database, divisionId: number, name: string, at: number): Promise<void> {
  const last = await queryFirst<{ t: number | null }>(
    d1,
    sqlf`SELECT max(removed_at) AS t FROM division_subadmins WHERE division_id = ${divisionId}`,
  );
  await runBatch(d1, [
    ...notifyStmts({
      type: "DIVISION_WITHOUT_LEADER",
      title: `${name} está sem Subadministrador`,
      summary:
        "A divisão continua funcionando, mas ainda não tem liderança. O Fundador designa até 2 Subadministradores.",
      targetPath: `/gestao/divisoes?divisao=${divisionId}`,
      dedupeKey: `NOLEADER:${divisionId}:${last?.t ?? 0}`,
      at,
      divisionId,
      when: sqlf`(SELECT active FROM divisions WHERE id = ${divisionId}) = 1
                 AND NOT EXISTS (SELECT 1 FROM division_subadmins WHERE division_id = ${divisionId} AND active = 1)`,
    }),
  ]);
}

export interface DivisionPatch {
  name?: string;
  capacity?: number;
  active?: boolean;
  autoAllocationEnabled?: boolean;
  autoAllocationOrder?: number;
}

/**
 * Cada campo tem o seu dono: nome, elegibilidade e ordem são do Fundador; capacidade exige manageDivisionCapacity;
 * ativar/desativar exige manageDivisionActivation (e desativar uma divisão OCUPADA é só do Fundador, pelo fluxo de redistribuição).
 */
export async function patchDivision(
  d1: D1Database,
  a: AuthContext,
  id: number,
  patch: DivisionPatch,
): Promise<DivisionView> {
  const cur = await getRow(d1, id);
  const adminCan = (p: "manageDivisionCapacity" | "manageDivisionActivation") =>
    a.isFounder || a.adminPermissions.includes(p);
  if (
    (patch.name !== undefined ||
      patch.autoAllocationEnabled !== undefined ||
      patch.autoAllocationOrder !== undefined) &&
    !a.isFounder
  )
    throw new ApiError("FORBIDDEN", { message: "Só o Fundador altera nome, distribuição automática e ordem." });
  if (patch.capacity !== undefined && !adminCan("manageDivisionCapacity")) throw new ApiError("FORBIDDEN");
  if (patch.active !== undefined && !adminCan("manageDivisionActivation")) throw new ApiError("FORBIDDEN");
  if (patch.active === false && cur.active === 1 && cur.occupied > 0)
    throw new ApiError("CONFLICT", {
      message: "A divisão tem integrantes. Use a desativação com redistribuição (Fundador).",
    });

  const at = now();
  const sets: Frag[] = [];
  const events: Array<Record<string, string | number | null>> = [];
  const add = (setting: string, column: string, before: string | number, after: string | number) => {
    if (before === after) return;
    sets.push(new Frag(`${column} = ?`, [after]));
    events.push({ setting, division: cur.name, before, after });
  };
  if (patch.name !== undefined) add("division.name", "name", cur.name, patch.name);
  if (patch.capacity !== undefined) add("division.capacity", "capacity", cur.capacity, patch.capacity);
  if (patch.active !== undefined) add("division.active", "active", cur.active, patch.active ? 1 : 0);
  if (patch.autoAllocationEnabled !== undefined)
    add(
      "division.autoAllocation",
      "auto_allocation_enabled",
      cur.auto_allocation_enabled,
      patch.autoAllocationEnabled ? 1 : 0,
    );
  if (patch.autoAllocationOrder !== undefined)
    add("division.order", "auto_allocation_order", cur.auto_allocation_order, patch.autoAllocationOrder);
  if (sets.length === 0) return getDivision(d1, a, id);

  const list = new Frag(
    sets.map((s) => s.text).join(", "),
    sets.flatMap((s) => s.params),
  );
  try {
    await runBatch(d1, [
      guardStmt(sqlf`(SELECT count(*) FROM players WHERE division_id = ${id}) = ${cur.occupied}`),
      sqlf`UPDATE divisions SET ${list} WHERE id = ${id}`,
      ...events.map((detail) =>
        systemEvent({ type: "SETTINGS_CHANGED", at, actorId: a.player.id, divisionId: id, detail }),
      ),
    ]);
  } catch (e) {
    if (e instanceof ApiError && e.code === "STATE_CHANGED" && patch.name !== undefined) throw nameTaken();
    throw e;
  }
  if (patch.capacity !== undefined || patch.active === true || patch.autoAllocationEnabled === true)
    await processWaitlist(d1, a.player.id);
  if (patch.active === true) await noLeaderNotice(d1, id, patch.name ?? cur.name, at);
  return getDivision(d1, a, id);
}

/**
 * Só remove divisão sem integrantes, sem líderes (nem ex-líderes) e sem histórico de movimentação (desativar é o caminho normal).
 * Eventos SETTINGS_CHANGED (criar, renomear, ajustar vagas/ordem) NÃO contam como histórico que impeça a exclusão: são
 * registros de configuração do próprio Fundador. Nada é apagado: eles continuam em `events` (o id da divisão nunca é reaproveitado
 * porque a tabela usa AUTOINCREMENT, e o nome fica no `detail`) e a exclusão grava mais um SETTINGS_CHANGED.
 */
export async function deleteDivision(d1: D1Database, a: AuthContext, id: number): Promise<void> {
  if (!a.isFounder) throw new ApiError("FORBIDDEN");
  const d = await getRow(d1, id);
  if (d.occupied > 0)
    throw new ApiError("CONFLICT", { message: "A divisão tem integrantes. Mova-os antes de removê-la." });
  const refs = await queryFirst<{ n: number }>(
    d1,
    sqlf`SELECT (SELECT count(*) FROM division_subadmins WHERE division_id = ${id})
              + (SELECT count(*) FROM events WHERE division_id = ${id} AND type <> 'SETTINGS_CHANGED') AS n`,
  );
  if ((refs?.n ?? 0) > 0)
    throw new ApiError("CONFLICT", { message: "A divisão tem líderes ou histórico. Desative-a em vez de apagar." });
  await runBatch(d1, [
    guardStmt(sqlf`NOT EXISTS (SELECT 1 FROM players WHERE division_id = ${id})`),
    guardStmt(sqlf`NOT EXISTS (SELECT 1 FROM events WHERE division_id = ${id} AND type <> 'SETTINGS_CHANGED')`),
    enqueueDivisionDelete(id, now()),
    sqlf`DELETE FROM divisions WHERE id = ${id}`,
    // Não há gatilho de DELETE: avisa a planilha (a linha da divisão fica, marcada como inativa; nada se apaga lá).
    sqlf`INSERT OR IGNORE INTO outbox (kind, ref, dedupe_key, status, tries, next_try_at)
         VALUES ('DIVISION', ${String(id)}, ${`div:${id}`}, 'PENDING', 0, ${now()})`,
    systemEvent({
      type: "SETTINGS_CHANGED",
      at: now(),
      actorId: a.player.id,
      detail: { setting: "division.delete", division: d.name, before: d.capacity, after: null },
    }),
  ]);
}

// ---------------------------------------------------------------------------
// Mover integrantes (alocar, retirar, transferir)
// ---------------------------------------------------------------------------

interface MoveRow {
  id: number;
  nick: string;
  member_status: string;
  division_id: number | null;
  division_name: string | null;
}

export async function moveMembers(
  d1: D1Database,
  a: AuthContext,
  input: { toDivisionId: number | null; playerIds: number[]; preview: boolean },
): Promise<DivisionMoveResult> {
  const targetRow = input.toDivisionId === null ? null : await getRow(d1, input.toDivisionId);
  const target = targetRow ? ((await toViews(d1, [targetRow], a.isFounder, false))[0] ?? null) : null;

  const players = await queryAll<MoveRow>(
    d1,
    sqlf`SELECT p.id, p.nick, p.member_status, p.division_id, d.name AS division_name
         FROM players p LEFT JOIN divisions d ON d.id = p.division_id WHERE p.id IN ${inList(input.playerIds)}`,
  );
  if (players.length !== input.playerIds.length) throw new ApiError("NOT_FOUND");
  if (players.some((p) => p.member_status !== "ACTIVE" && p.member_status !== "INACTIVE"))
    throw new ApiError("VALIDATION_FAILED", { message: "Só membros ativos ou inativos podem ter divisão." });

  const order = new Map(input.playerIds.map((id, i) => [id, i]));
  players.sort((x, y) => (order.get(x.id) ?? 0) - (order.get(y.id) ?? 0));
  const changing = players.filter((p) => p.division_id !== input.toDivisionId);

  let fits = true;
  let reason: string | null = null;
  if (target) {
    if (!target.active) {
      fits = false;
      reason = "A divisão de destino está desativada e não recebe integrantes.";
    } else if (changing.length > target.free) {
      fits = false;
      reason = `A divisão tem ${target.free} ${target.free === 1 ? "vaga livre" : "vagas livres"} e a seleção precisa de ${changing.length}.`;
    }
  }
  const result: DivisionMoveResult = {
    preview: input.preview,
    toDivision: target,
    moves: players.map((p) => ({
      playerId: p.id,
      code: playerCode(p.id),
      nick: p.nick,
      from: p.division_id !== null && p.division_name !== null ? { id: p.division_id, name: p.division_name } : null,
    })),
    changing: changing.length,
    fits,
    reason,
  };
  if (input.preview) return result;
  if (!fits) throw new ApiError("CAPACITY_EXCEEDED", { message: reason ?? undefined });
  if (changing.length === 0) return { ...result, preview: false };

  const at = now();
  const ids = inList(changing.map((p) => p.id));
  const fromDivisions = [...new Set(changing.map((p) => p.division_id).filter((v): v is number => v !== null))];
  await runBatch(d1, [
    guardStmt(target ? sqlf`(SELECT active FROM divisions WHERE id = ${target.id}) = 1` : sqlf`1 = 1`),
    // quem estava sem divisão é uma ENTRADA (conta para o gatilho de 15/7); quem veio de outra divisão é transferência interna
    sqlf`INSERT INTO events (at, type, scope, actor_id, player_id, subject_code, player_visible, detail, division_id)
         SELECT ${at}, CASE WHEN p.division_id IS NULL AND ${target ? 1 : 0} = 1 THEN 'DIVISION_ALLOCATED' ELSE 'DIVISION_CHANGED' END,
                'MEMBER', ${a.player.id}, p.id, printf('7DS-C%04d', p.id), 1,
                json_object('before', (SELECT name FROM divisions WHERE id = p.division_id), 'after', ${target?.name ?? null}),
                COALESCE(${target?.id ?? null}, p.division_id)
         FROM players p WHERE p.id IN ${ids}`,
    sqlf`INSERT OR IGNORE INTO discord_outbox (kind, player_id, payload, dedupe_key, next_try_at, not_before_at, created_at, updated_at)
         SELECT 'RECONCILE_MEMBER', p.id, '{}', 'rec:' || p.id, ${at}, ${at}, ${at}, ${at}
         FROM players p WHERE p.id IN ${ids} AND p.discord_user_id IS NOT NULL
           AND (SELECT discord_sync_enabled FROM settings WHERE id = 1) = 1`,
    sqlf`UPDATE division_waitlist SET state = 'CANCELLED', resolved_at = ${at} WHERE state = 'WAITING' AND player_id IN ${ids}`,
    sqlf`UPDATE players SET division_id = ${target?.id ?? null} WHERE id IN ${ids}`,
  ]);
  if (target) await checkLeadershipReview(d1, target.id);
  if (fromDivisions.length > 0) await processWaitlist(d1, a.player.id);
  return { ...result, preview: false };
}

// ---------------------------------------------------------------------------
// Líderes (Subadmin por divisão): exclusivo do Fundador
// ---------------------------------------------------------------------------

export async function assignLeader(
  d1: D1Database,
  a: AuthContext,
  divisionId: number,
  playerId: number,
): Promise<void> {
  if (!a.isFounder) throw new ApiError("FORBIDDEN");
  const div = await getRow(d1, divisionId);
  if (div.active !== 1) throw new ApiError("CONFLICT", { message: "A divisão está desativada." });
  const p = await queryFirst<{ id: number; member_status: string }>(
    d1,
    sqlf`SELECT id, member_status FROM players WHERE id = ${playerId}`,
  );
  if (!p) throw new ApiError("NOT_FOUND");
  if (p.member_status === "BANNED")
    throw new ApiError("CONFLICT", { message: "Esta pessoa não pode ser designada (conta banida)." });
  const t = now();
  await runBatch(d1, [
    guardStmt(
      sqlf`NOT EXISTS (SELECT 1 FROM division_subadmins WHERE division_id = ${divisionId} AND player_id = ${playerId} AND active = 1)`,
    ),
    // A designação NÃO muda a divisão principal da pessoa (division_id) nem a conta como membro daquela divisão.
    // NÃO usar "INSERT ... ON CONFLICT DO UPDATE" aqui: o SQLite faz a cláusula do comando externo valer sobre o
    // "INSERT OR IGNORE" dos gatilhos da outbox e a re-designação falharia por dedupe_key duplicada.
    sqlf`UPDATE division_subadmins SET active = 1, assigned_by = ${a.player.id}, assigned_at = ${t}, removed_at = NULL, removed_by = NULL
         WHERE division_id = ${divisionId} AND player_id = ${playerId} AND active = 0`,
    sqlf`INSERT INTO division_subadmins (division_id, player_id, assigned_by, assigned_at, active)
         SELECT ${divisionId}, ${playerId}, ${a.player.id}, ${t}, 1
         WHERE NOT EXISTS (SELECT 1 FROM division_subadmins WHERE division_id = ${divisionId} AND player_id = ${playerId})`,
    sqlf`INSERT INTO events (at, type, scope, actor_id, player_id, subject_code, player_visible, detail, division_id)
         SELECT ${t}, 'SUBADMIN_ASSIGNED', 'MEMBER', ${a.player.id}, p.id, printf('7DS-C%04d', p.id), 1,
                json_object('division', ${div.name}), ${divisionId} FROM players p WHERE p.id = ${playerId}`,
    ...enqueueReconcile(playerId, t),
    ...autoResolveStmts(`NOLEADER:${divisionId}:%`, t, "Divisão ganhou liderança."),
  ]);
}

export async function removeLeader(
  d1: D1Database,
  a: AuthContext,
  divisionId: number,
  playerId: number,
): Promise<void> {
  if (!a.isFounder) throw new ApiError("FORBIDDEN");
  const div = await getRow(d1, divisionId);
  const cur = await queryFirst<{ id: number }>(
    d1,
    sqlf`SELECT id FROM division_subadmins WHERE division_id = ${divisionId} AND player_id = ${playerId} AND active = 1`,
  );
  if (!cur) throw new ApiError("NOT_FOUND");
  const t = now();
  await runBatch(d1, [
    guardStmt(sqlf`(SELECT active FROM division_subadmins WHERE id = ${cur.id}) = 1`),
    // desativar apaga os grants (gatilho); a linha e o histórico (eventos) permanecem
    sqlf`UPDATE division_subadmins SET active = 0, removed_at = ${t}, removed_by = ${a.player.id} WHERE id = ${cur.id}`,
    sqlf`INSERT INTO events (at, type, scope, actor_id, player_id, subject_code, player_visible, detail, division_id)
         SELECT ${t}, 'SUBADMIN_REMOVED', 'MEMBER', ${a.player.id}, p.id, printf('7DS-C%04d', p.id), 1,
                json_object('division', ${div.name}), ${divisionId} FROM players p WHERE p.id = ${playerId}`,
    ...enqueueReconcile(playerId, t),
  ]);
  await noLeaderNotice(d1, divisionId, div.name, t);
}

/** O Fundador registra os dois escolhidos na votação externa (substitui a liderança) e encerra o ciclo de revisão. */
export async function registerLeadership(
  d1: D1Database,
  a: AuthContext,
  divisionId: number,
  playerIds: number[],
): Promise<void> {
  if (!a.isFounder) throw new ApiError("FORBIDDEN");
  if (playerIds.length > DIVISION_RULES.maxLeaders || new Set(playerIds).size !== playerIds.length)
    throw new ApiError("VALIDATION_FAILED", {
      message: `Escolha no máximo ${DIVISION_RULES.maxLeaders} pessoas diferentes.`,
    });
  const current = await queryAll<{ player_id: number }>(
    d1,
    sqlf`SELECT player_id FROM division_subadmins WHERE division_id = ${divisionId} AND active = 1`,
  );
  for (const c of current) if (!playerIds.includes(c.player_id)) await removeLeader(d1, a, divisionId, c.player_id);
  for (const id of playerIds) if (!current.some((c) => c.player_id === id)) await assignLeader(d1, a, divisionId, id);
  await runBatch(d1, [sqlf`UPDATE divisions SET leadership_review_state = 'DONE' WHERE id = ${divisionId}`]);
}

/** Rearmar o gatilho de 15/7 (explícito, só o Fundador): as entradas anteriores deixam de contar. */
export async function rearmLeadershipReview(d1: D1Database, a: AuthContext, divisionId: number): Promise<void> {
  if (!a.isFounder) throw new ApiError("FORBIDDEN");
  const div = await getRow(d1, divisionId);
  const t = now();
  await runBatch(d1, [
    sqlf`UPDATE divisions SET leadership_review_state = 'IDLE', leadership_review_triggered_at = NULL, leadership_review_baseline_at = ${t}
         WHERE id = ${divisionId}`,
    systemEvent({
      type: "DIVISION_LEADERSHIP_REVIEW_REARMED",
      at: t,
      actorId: a.player.id,
      divisionId,
      detail: { division: div.name },
    }),
    ...autoResolveStmts(`LEADREV:${divisionId}:%`, t, "Revisão de liderança rearmada."),
  ]);
}

// ---------------------------------------------------------------------------
// Desativar divisão ocupada (decisão do Fundador): manual ou redistribuição automática TUDO-OU-NADA
// ---------------------------------------------------------------------------

export async function deactivationPreview(d1: D1Database, a: AuthContext, id: number): Promise<DeactivationPreview> {
  if (!a.isFounder) throw new ApiError("FORBIDDEN");
  const row = await getRow(d1, id);
  const members = await queryAll<{ id: number; nick: string }>(
    d1,
    sqlf`SELECT id, nick FROM players WHERE division_id = ${id} ORDER BY id`,
  );
  const { all, last } = await candidates(d1);
  const others = all.map((d) => (d.id === id ? { ...d, active: false } : d));
  const plan = planRedistribution(members.length, others, last);
  const free = others
    .filter((d) => d.active && d.autoAllocation)
    .reduce((n, d) => n + Math.max(0, d.capacity - d.occupied), 0);
  return {
    division: (await toViews(d1, [row], true, true))[0] as DivisionView,
    members: members.map((m) => ({ id: m.id, code: playerCode(m.id), nick: m.nick })),
    autoPossible: plan.ok,
    freeElsewhere: free,
    shortfall: plan.ok ? 0 : Math.max(0, members.length - free),
  };
}

export async function deactivateDivision(
  d1: D1Database,
  a: AuthContext,
  id: number,
  mode: "MANUAL" | "AUTO",
): Promise<{ moved: number }> {
  if (!a.isFounder) throw new ApiError("FORBIDDEN");
  const row = await getRow(d1, id);
  if (row.active !== 1) throw new ApiError("STATE_CHANGED");
  const members = await queryAll<{ id: number }>(
    d1,
    sqlf`SELECT id FROM players WHERE division_id = ${id} ORDER BY id`,
  );
  if (members.length > 80)
    throw new ApiError("VALIDATION_FAILED", {
      message: "Divisão grande demais para uma só operação. Mova parte dos integrantes antes.",
    });
  const t = now();
  const closing: Frag[] = [
    sqlf`UPDATE division_subadmins SET active = 0, removed_at = ${t}, removed_by = ${a.player.id} WHERE division_id = ${id} AND active = 1`,
    sqlf`UPDATE divisions SET active = 0, auto_allocation_enabled = 0 WHERE id = ${id}`,
    systemEvent({
      type: "DIVISION_DEACTIVATED",
      at: t,
      actorId: a.player.id,
      divisionId: id,
      detail: { division: row.name, mode, members: members.length },
    }),
  ];
  const sameCount = guardStmt(
    sqlf`(SELECT count(*) FROM players WHERE division_id = ${id}) = ${members.length} AND (SELECT active FROM divisions WHERE id = ${id}) = 1`,
  );

  if (mode === "MANUAL") {
    // Todos ficam ACTIVE/INACTIVE sem divisão; o bot retira só o cargo da divisão (mantém 7DS e 👥).
    await runBatch(d1, [
      sameCount,
      sqlf`INSERT OR IGNORE INTO discord_outbox (kind, player_id, payload, dedupe_key, next_try_at, not_before_at, created_at, updated_at)
           SELECT 'RECONCILE_MEMBER', p.id, '{}', 'rec:' || p.id, ${t}, ${t}, ${t}, ${t} FROM players p
           WHERE p.division_id = ${id} AND p.discord_user_id IS NOT NULL AND (SELECT discord_sync_enabled FROM settings WHERE id = 1) = 1`,
      ...(members.length > 0
        ? [
            sqlf`INSERT INTO events (at, type, scope, actor_id, player_id, subject_code, player_visible, detail, division_id)
                 SELECT ${t}, 'DIVISION_CHANGED', 'MEMBER', ${a.player.id}, p.id, printf('7DS-C%04d', p.id), 1,
                        json_object('before', ${row.name}, 'after', NULL), ${id} FROM players p WHERE p.division_id = ${id}`,
            sqlf`UPDATE players SET division_id = NULL WHERE division_id = ${id}`,
            ...notifyStmts({
              type: "APPROVED_WITHOUT_DIVISION",
              title: `${members.length} integrante(s) sem divisão`,
              summary: `${row.name} foi desativada (modo manual). Aloque os integrantes em outras divisões.`,
              targetPath: "/gestao/membros?semDivisao=1",
              dedupeKey: `NODIV-DEACT:${id}:${t}`,
              at: t,
            }),
          ]
        : []),
      ...closing,
    ]);
    return { moved: members.length };
  }

  // AUTO: o plano só existe se TODOS couberem; qualquer falha desfaz o lote inteiro (os gatilhos de capacidade são a rede de segurança).
  const { all, last } = await candidates(d1);
  const plan = planRedistribution(
    members.length,
    all.map((d) => (d.id === id ? { ...d, active: false } : d)),
    last,
  );
  if (!plan.ok)
    throw new ApiError("CAPACITY_EXCEEDED", {
      message: `Faltam vagas: ${plan.needed} pessoas para ${plan.free} vagas nas divisões elegíveis. Ninguém foi movido.`,
    });
  const stmts: Frag[] = [sameCount, ...closing];
  members.forEach((m, i) => {
    const to = plan.assignments[i] as number;
    stmts.push(
      sqlf`UPDATE players SET division_id = ${to} WHERE id = ${m.id}`,
      sqlf`INSERT INTO events (at, type, scope, actor_id, player_id, subject_code, player_visible, detail, division_id)
           SELECT ${t}, 'DIVISION_CHANGED', 'MEMBER', ${a.player.id}, p.id, printf('7DS-C%04d', p.id), 1,
                  json_object('before', ${row.name}, 'after', (SELECT name FROM divisions WHERE id = ${to})), ${to} FROM players p WHERE p.id = ${m.id}`,
      ...enqueueReconcile(m.id, t),
    );
  });
  stmts.push(sqlf`UPDATE division_allocation_state SET last_division_id = ${plan.lastDivisionId} WHERE id = 1`);
  // as linhas de divisão_subadmins viram inativas ANTES de mover? a ordem não importa para o resultado final; os gatilhos conferem capacidade a cada UPDATE.
  await runBatch(d1, stmts);
  return { moved: members.length };
}
