import type { CommPlatform, EvalPlatform } from "../../../shared/constants";
import { guardStmt, queryFirst, runBatch } from "../../db/raw";
import { type Frag, sqlf } from "../../db/sqlf";
import type { AuthContext } from "../../env";
import { eventFor, forPlayerId } from "../../lib/events";
import { ApiError } from "../../lib/http-error";
import { now } from "../../lib/time";
import { enqueueReconcile, enqueueRecruitmentRejection } from "../discord/outbox";
import { allocateStmts, checkLeadershipReview, pickDivision } from "../divisions/service";
import { autoResolveStmts, notifyStmts } from "../notifications/service";
import { fillSlots } from "./fill";
import { initialAttempt, RESULT_EVENT, type ResultCode } from "./rules";

/**
 * Registra aprovado/reprovado/ausente numa tentativa ASSIGNED (decisão humana, nunca automática).
 * APROVADO: a escolha da divisão (menor contagem, rodízio nos empates) acontece no MESMO lote atômico da decisão.
 * Sem divisão elegível, a pessoa continua NOT_MEMBER e entra na fila de espera (FIFO); só vira membro ATIVO ao receber divisão.
 * Se uma aprovação concorrente ocupar a vaga ou mover o cursor (STATE_CHANGED), relê e recalcula, sem estourar a capacidade.
 */
export async function registerResult(
  d1: D1Database,
  actor: AuthContext,
  attemptId: number,
  result: ResultCode,
  note: string | undefined,
): Promise<void> {
  for (let round = 0; round < 4; round++) {
    const row = await queryFirst<{
      id: number;
      player_id: number;
      slot_id: number | null;
      state: string;
      platform: string | null;
      nick: string;
    }>(
      d1,
      sqlf`SELECT a.id, a.player_id, a.slot_id, a.state, a.platform, p.nick
           FROM attempts a JOIN players p ON p.id = a.player_id WHERE a.id = ${attemptId}`,
    );
    if (!row) throw new ApiError("NOT_FOUND");
    if (row.state !== "ASSIGNED" || row.slot_id === null) throw new ApiError("STATE_CHANGED");

    const t = now();
    const pick = result === "APPROVED" ? await pickDivision(d1) : null;
    const stmts: Frag[] = [
      guardStmt(
        sqlf`EXISTS (SELECT 1 FROM attempts WHERE id = ${attemptId} AND state = 'ASSIGNED' AND slot_id = ${row.slot_id})
             ${result === "APPROVED" ? sqlf`AND (SELECT member_status FROM players WHERE id = ${row.player_id}) = 'NOT_MEMBER'` : sqlf``}`,
      ),
      sqlf`UPDATE attempts SET state = ${result}, result_at = ${t}, result_by = ${actor.player.id} WHERE id = ${attemptId}`,
      sqlf`UPDATE slots SET state = 'WAITING_RELEASE' WHERE id = ${row.slot_id}`,
      eventFor(
        { type: RESULT_EVENT[result], at: t, actorId: actor.player.id, note, detail: { platform: row.platform } },
        forPlayerId(row.player_id),
      ),
      eventFor({ type: "SLOT_WAITING_RELEASE", at: t, actorId: actor.player.id }, forPlayerId(row.player_id)),
      ...autoResolveStmts(`EVAL:${attemptId}`, t, "Resultado registrado."),
      ...notifyStmts({
        type: "SLOT_WAITING_RELEASE",
        title: "Vaga aguardando liberação",
        summary: "Um resultado foi registrado e a vaga precisa ser liberada para o próximo candidato.",
        targetPath: "/gestao/avaliacoes",
        dedupeKey: `SLOTWAIT:${attemptId}`,
        at: t,
      }),
    ];

    if (result === "APPROVED") {
      if (pick?.division) {
        stmts.push(
          eventFor({ type: "MEMBER_CREATED", at: t, actorId: actor.player.id }, forPlayerId(row.player_id)),
          ...allocateStmts({
            playerId: row.player_id,
            divisionId: pick.division.id,
            last: pick.last,
            at: t,
            actorId: actor.player.id,
            becomesMember: true,
          }),
        );
      } else {
        // Aprovada na avaliação, MAS sem divisão elegível: segue NOT_MEMBER e aguarda na fila (nunca vira ACTIVE sem divisão).
        stmts.push(
          sqlf`UPDATE players SET integration_status = 'PENDING' WHERE id = ${row.player_id}`,
          sqlf`INSERT INTO division_waitlist (player_id, reason, created_at) VALUES (${row.player_id}, 'NEW_APPROVAL', ${t})`,
          eventFor({ type: "DIVISION_WAITLISTED", at: t, actorId: actor.player.id }, forPlayerId(row.player_id)),
          ...enqueueReconcile(row.player_id, t),
          ...notifyStmts({
            type: "APPROVED_WITHOUT_DIVISION",
            title: `${row.nick} aprovado, sem divisão disponível`,
            summary: "Nenhuma divisão elegível tem vaga. A pessoa aguarda na fila e ainda não é membro ativa.",
            targetPath: "/gestao/divisoes",
            dedupeKey: `NODIV:${row.player_id}:${attemptId}`,
            at: t,
            subjectPlayerId: row.player_id,
          }),
        );
      }
    } else if (row.platform === "DISCORD") {
      stmts.push(...enqueueRecruitmentRejection(row.player_id, attemptId, t));
    }

    try {
      await runBatch(d1, stmts);
    } catch (e) {
      if (e instanceof ApiError && e.code === "STATE_CHANGED" && round < 3) continue; // recalcula com o estado novo
      throw e;
    }
    if (result === "APPROVED" && pick?.division) await checkLeadershipReview(d1, pick.division.id);
    return;
  }
}

/** Autoriza nova tentativa: só depois de reprovado/ausente, sem tentativa ativa e sem ser membro. */
export async function authorizeAttempt(d1: D1Database, actor: AuthContext, playerId: number): Promise<void> {
  const player = await queryFirst<{ id: number; comm_platform: string }>(
    d1,
    sqlf`SELECT id, comm_platform FROM players WHERE id = ${playerId}`,
  );
  if (!player) throw new ApiError("NOT_FOUND");
  const last = await queryFirst<{ number: number; state: string }>(
    d1,
    sqlf`SELECT number, state FROM attempts WHERE player_id = ${playerId} ORDER BY number DESC LIMIT 1`,
  );
  if (!last || (last.state !== "REJECTED" && last.state !== "ABSENT")) throw new ApiError("STATE_CHANGED");

  const start = initialAttempt(player.comm_platform as CommPlatform);
  const t = now();
  const stmts = [
    guardStmt(sqlf`
      (SELECT application_status FROM players WHERE id = ${playerId}) = 'APPROVED'
      AND (SELECT member_status FROM players WHERE id = ${playerId}) = 'NOT_MEMBER'
      AND NOT EXISTS (SELECT 1 FROM attempts WHERE player_id = ${playerId}
                      AND state IN ('CHOOSE_PLATFORM', 'QUEUED', 'ASSIGNED'))
      AND (SELECT state FROM attempts WHERE player_id = ${playerId} ORDER BY number DESC LIMIT 1) IN ('REJECTED', 'ABSENT')
      AND (SELECT max(number) FROM attempts WHERE player_id = ${playerId}) = ${last.number}`),
    sqlf`INSERT INTO attempts (player_id, number, platform, state, queued_at)
         VALUES (${playerId}, ${last.number + 1}, ${start.platform}, ${start.state}, ${start.state === "QUEUED" ? t : null})`,
    eventFor(
      { type: "ATTEMPT_AUTHORIZED", at: t, actorId: actor.player.id, detail: { number: last.number + 1 } },
      forPlayerId(playerId),
    ),
  ];
  if (start.state === "QUEUED") {
    stmts.push(eventFor({ type: "QUEUED", at: t, detail: { platform: start.platform } }, forPlayerId(playerId)));
  }
  await runBatch(d1, stmts);
  if (start.platform) await fillSlots(d1, start.platform);
}

/** O Fundador/Administrador confirma que o grupo/canal está pronto: a vaga volta a ficar disponível. */
export async function releaseSlot(d1: D1Database, actor: AuthContext, slotId: number): Promise<void> {
  const slot = await queryFirst<{ id: number; kind: EvalPlatform; name: string; state: string }>(
    d1,
    sqlf`SELECT id, kind, name, state FROM slots WHERE id = ${slotId}`,
  );
  if (!slot) throw new ApiError("NOT_FOUND");
  if (slot.state !== "WAITING_RELEASE") throw new ApiError("STATE_CHANGED");
  const t = now();
  await runBatch(d1, [
    guardStmt(sqlf`(SELECT state FROM slots WHERE id = ${slotId}) = 'WAITING_RELEASE'`),
    sqlf`UPDATE slots SET state = 'AVAILABLE' WHERE id = ${slotId}`,
    // O ocupante anterior fica no evento (o histórico é a prova), sem vínculo com o jogador atual.
    sqlf`INSERT INTO events (at, type, scope, actor_id, player_id, subject_code, player_visible, detail, note)
         VALUES (${t}, 'SLOT_RELEASED', 'EVALUATION', ${actor.player.id}, NULL, NULL, 0,
                 ${JSON.stringify({ slot: slot.name, platform: slot.kind })}, NULL)`,
  ]);
  await fillSlots(d1, slot.kind);
}
