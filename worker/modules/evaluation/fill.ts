import { SLOTS_PER_PLATFORM, type EvalPlatform } from "../../../shared/constants";
import { CONFIG } from "../../config";
import { guardStmt, queryFirst, runBatch } from "../../db/raw";
import { sqlf } from "../../db/sqlf";
import { eventFor, forPlayerId } from "../../lib/events";
import { ApiError } from "../../lib/http-error";
import { now } from "../../lib/time";
import { notifyStmts } from "../notifications/service";

interface Pair {
  attemptId: number;
  playerId: number;
  queuedAt: number;
  slotId: number;
  slotName: string;
}

/** Cabeça da fila + primeira vaga atribuível (ativa, disponível, com link, plataforma ligada). */
async function nextPair(d1: D1Database, platform: EvalPlatform): Promise<Pair | null> {
  const enabled = await queryFirst<{ on: number }>(
    d1,
    platform === "WHATSAPP"
      ? sqlf`SELECT whatsapp_enabled AS "on" FROM settings WHERE id = 1`
      : sqlf`SELECT discord_enabled AS "on" FROM settings WHERE id = 1`,
  );
  if (enabled?.on !== 1) return null;

  const head = await queryFirst<{ id: number; player_id: number; queued_at: number }>(
    d1,
    sqlf`SELECT id, player_id, queued_at FROM attempts
         WHERE platform = ${platform} AND state = 'QUEUED'
         ORDER BY queued_at, id LIMIT 1`,
  );
  if (!head) return null;

  const slot = await queryFirst<{ id: number; name: string }>(
    d1,
    sqlf`SELECT id, name FROM slots
         WHERE kind = ${platform} AND enabled = 1 AND state = 'AVAILABLE'
           AND invite_url IS NOT NULL AND invite_url <> ''
         ORDER BY sort_order, id LIMIT 1`,
  );
  if (!slot) return null;
  return {
    attemptId: head.id,
    playerId: head.player_id,
    queuedAt: head.queued_at,
    slotId: slot.id,
    slotName: slot.name,
  };
}

async function assign(d1: D1Database, platform: EvalPlatform, pair: Pair): Promise<void> {
  const t = now();
  const flag = platform === "WHATSAPP" ? sqlf`whatsapp_enabled` : sqlf`discord_enabled`;
  await runBatch(d1, [
    guardStmt(sqlf`
      EXISTS (SELECT 1 FROM attempts WHERE id = ${pair.attemptId} AND state = 'QUEUED' AND platform = ${platform})
      AND NOT EXISTS (SELECT 1 FROM attempts b WHERE b.platform = ${platform} AND b.state = 'QUEUED'
                      AND (b.queued_at < ${pair.queuedAt} OR (b.queued_at = ${pair.queuedAt} AND b.id < ${pair.attemptId})))
      AND EXISTS (SELECT 1 FROM slots WHERE id = ${pair.slotId} AND enabled = 1 AND state = 'AVAILABLE'
                  AND invite_url IS NOT NULL AND invite_url <> '')
      AND (SELECT ${flag} FROM settings WHERE id = 1) = 1`),
    sqlf`UPDATE slots SET state = 'OCCUPIED' WHERE id = ${pair.slotId}`,
    sqlf`UPDATE attempts SET state = 'ASSIGNED', slot_id = ${pair.slotId}, assigned_at = ${t} WHERE id = ${pair.attemptId}`,
    eventFor({ type: "SLOT_ASSIGNED", at: t, detail: { platform, slot: pair.slotName } }, forPlayerId(pair.playerId)),
    ...notifyStmts({
      type: "EVALUATION_AWAITING_RESULT",
      title: "Avaliação aguardando resultado",
      summary: `Um candidato foi encaminhado à vaga ${pair.slotName} e espera o resultado (aprovado, reprovado ou ausente).`,
      targetPath: "/gestao/avaliacoes",
      dedupeKey: `EVAL:${pair.attemptId}`,
      at: t,
      subjectPlayerId: pair.playerId,
    }),
  ]);
}

/**
 * Encaminha a fila às vagas atribuíveis, par a par. Cada par é um lote atômico com guarda;
 * se outro pedido chegou primeiro (STATE_CHANGED), relê e tenta de novo (no máximo 3 vezes por par).
 * Roda ao fim de toda ação que pode liberar um par e a cada 5 minutos no cron.
 * Devolve quantos candidatos foram encaminhados.
 */
export async function fillSlots(d1: D1Database, platform: EvalPlatform): Promise<number> {
  let filled = 0;
  for (let round = 0; round < SLOTS_PER_PLATFORM; round++) {
    let done = false;
    let progressed = false;
    for (let attempt = 0; attempt < CONFIG.fillSlotsRetries && !done; attempt++) {
      const pair = await nextPair(d1, platform);
      if (!pair) return filled;
      try {
        await assign(d1, platform, pair);
        filled++;
        progressed = true;
        done = true;
      } catch (e) {
        if (!(e instanceof ApiError) || e.code !== "STATE_CHANGED") throw e;
      }
    }
    if (!progressed) return filled;
  }
  return filled;
}
