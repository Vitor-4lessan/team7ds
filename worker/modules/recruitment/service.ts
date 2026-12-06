import type { CommPlatform } from "../../../shared/constants";
import { guardStmt, queryFirst, runBatch } from "../../db/raw";
import { sqlf } from "../../db/sqlf";
import type { AuthContext } from "../../env";
import { eventFor, forPlayerId, systemEvent } from "../../lib/events";
import { ApiError } from "../../lib/http-error";
import { now } from "../../lib/time";
import { autoResolveStmts } from "../notifications/service";
import { fillSlots } from "../evaluation/fill";
import { initialAttempt } from "../evaluation/rules";

export type Decision = "APPROVE" | "REJECT" | "REOPEN";

/** Aprovar, reprovar ou reabrir um cadastro. Cada caminho é um lote atômico que começa pela guarda. */
export async function decideApplication(
  d1: D1Database,
  actor: AuthContext,
  playerId: number,
  decision: Decision,
  note: string | undefined,
): Promise<void> {
  const player = await queryFirst<{ id: number; application_status: string; comm_platform: string }>(
    d1,
    sqlf`SELECT id, application_status, comm_platform FROM players WHERE id = ${playerId}`,
  );
  if (!player) throw new ApiError("NOT_FOUND");

  const expected = decision === "REOPEN" ? "REJECTED" : "PENDING";
  if (player.application_status !== expected) throw new ApiError("STATE_CHANGED");

  const t = now();
  const who = actor.player.id;
  const guard = guardStmt(
    sqlf`(SELECT application_status FROM players WHERE id = ${playerId}) = ${expected}
         AND (SELECT member_status FROM players WHERE id = ${playerId}) = 'NOT_MEMBER'`,
  );

  if (decision === "REJECT") {
    await runBatch(d1, [
      guard,
      sqlf`UPDATE players SET application_status = 'REJECTED', application_decided_at = ${t}, application_decided_by = ${who} WHERE id = ${playerId}`,
      eventFor({ type: "APPLICATION_REJECTED", at: t, actorId: who, note }, forPlayerId(playerId)),
      ...autoResolveStmts(`APP:${playerId}`, t, "Cadastro decidido."),
    ]);
    return;
  }

  if (decision === "REOPEN") {
    await runBatch(d1, [
      guard,
      sqlf`UPDATE players SET application_status = 'PENDING', application_decided_at = NULL, application_decided_by = NULL WHERE id = ${playerId}`,
      eventFor({ type: "APPLICATION_REOPENED", at: t, actorId: who, note }, forPlayerId(playerId)),
    ]);
    return;
  }

  // APPROVE: libera a avaliação (não aprova o teste, não faz membro) e cria a tentativa 1.
  const start = initialAttempt(player.comm_platform as CommPlatform);
  const stmts = [
    guard,
    sqlf`UPDATE players SET application_status = 'APPROVED', application_decided_at = ${t}, application_decided_by = ${who} WHERE id = ${playerId}`,
    sqlf`INSERT INTO attempts (player_id, number, platform, state, queued_at)
         SELECT ${playerId}, COALESCE(MAX(number), 0) + 1, ${start.platform}, ${start.state}, ${start.state === "QUEUED" ? t : null}
         FROM attempts WHERE player_id = ${playerId}`,
    eventFor({ type: "APPLICATION_APPROVED", at: t, actorId: who, note }, forPlayerId(playerId)),
  ];
  if (start.state === "QUEUED") {
    stmts.push(eventFor({ type: "QUEUED", at: t, detail: { platform: start.platform } }, forPlayerId(playerId)));
  }
  await runBatch(d1, stmts);
  if (start.platform) await fillSlots(d1, start.platform);
}

/** Abre ou pausa novas inscrições. Quem já se cadastrou continua acompanhando o processo. */
export async function setRecruitment(d1: D1Database, actor: AuthContext, open: boolean): Promise<boolean> {
  const current = await queryFirst<{ recruitment_open: number }>(
    d1,
    sqlf`SELECT recruitment_open FROM settings WHERE id = 1`,
  );
  if (!current) throw new ApiError("INTERNAL_ERROR");
  if ((current.recruitment_open === 1) === open) return open; // já está assim: nada a gravar
  const t = now();
  await runBatch(d1, [
    guardStmt(sqlf`(SELECT recruitment_open FROM settings WHERE id = 1) = ${open ? 0 : 1}`),
    sqlf`UPDATE settings SET recruitment_open = ${open ? 1 : 0}, updated_at = ${t}, updated_by = ${actor.player.id} WHERE id = 1`,
    systemEvent({ type: open ? "RECRUITMENT_OPENED" : "RECRUITMENT_PAUSED", at: t, actorId: actor.player.id }),
  ]);
  return open;
}
