// Envio de push: percorre o que surgiu desde a última execução (cursores em push_state) e avisa os aparelhos inscritos.
// Dois tipos de aviso (os mesmos que a pessoa já vê no site):
//   1) avisos da central da equipe (notification_recipients): quem deve decidir ou resolver algo;
//   2) acontecimentos da conta do jogador que pedem uma ação ou trazem resposta (aprovado, vaga liberada, etc.).
// O TEXTO É SEMPRE GENÉRICO: nunca nome, UID, contato, divisão ou motivo. Quem abre o site vê os detalhes (com login).
import type { Bindings } from "../env";
import { queryAll, queryFirst, runBatch } from "../db/raw";
import { inList, sqlf } from "../db/sqlf";
import { now } from "../lib/time";
import { sendWebPush, vapidFromEnv } from "../lib/webpush";
import { listSubscriptions } from "../modules/push/service";

/** Acontecimentos do jogador que merecem aviso no aparelho. */
export const PUSH_EVENT_TYPES = [
  "APPLICATION_APPROVED",
  "APPLICATION_REJECTED",
  "SLOT_ASSIGNED",
  "RESULT_APPROVED",
  "RESULT_REJECTED",
  "RESULT_ABSENT",
  "ATTEMPT_AUTHORIZED",
  "MEMBER_CREATED",
  "DIVISION_ALLOCATED",
  "DIVISION_CHANGED",
  "SUBADMIN_ASSIGNED",
  "DISCORD_CHANGED",
] as const;

/** Limite por execução: cada invocação do cron tem 50 chamadas (D1 e envios contam juntos). O resto vai na próxima (5 min). */
export const PUSH_MAX_SENDS_PER_RUN = 15;
const MAX_FAILS = 5;

const GENERIC = { title: "7DS E-SPORTS", body: "Você tem um aviso novo. Toque para abrir." } as const;

interface Target {
  playerId: number;
  url: string;
  cursor: { kind: "recipient" | "event"; value: number };
}

export async function processPush(env: Bindings): Promise<{ sent: number }> {
  const vapid = vapidFromEnv(env);
  if (!vapid) return { sent: 0 };
  const d1 = env.DB;
  const state = await queryFirst<{ last_recipient_rowid: number; last_event_id: number }>(
    d1,
    sqlf`SELECT last_recipient_rowid, last_event_id FROM push_state WHERE id = 1`,
  );
  if (!state) return { sent: 0 };

  const staff = await queryAll<{ rid: number; player_id: number }>(
    d1,
    sqlf`SELECT r.rowid AS rid, r.recipient_player_id AS player_id
         FROM notification_recipients r
         WHERE r.rowid > ${state.last_recipient_rowid} AND r.resolved_at IS NULL
         ORDER BY r.rowid LIMIT ${PUSH_MAX_SENDS_PER_RUN}`,
  );
  const events = await queryAll<{ id: number; player_id: number }>(
    d1,
    sqlf`SELECT id, player_id FROM events
         WHERE id > ${state.last_event_id} AND player_visible = 1 AND player_id IS NOT NULL
           AND type IN ${inList([...PUSH_EVENT_TYPES])}
         ORDER BY id LIMIT ${PUSH_MAX_SENDS_PER_RUN}`,
  );
  // O cursor dos avisos que não mandam push (resolvidos ou de tipos não listados) avança junto, para não reler sempre.
  const queue: Target[] = [
    ...staff.map<Target>((r) => ({
      playerId: r.player_id,
      url: "/gestao/notificacoes",
      cursor: { kind: "recipient", value: r.rid },
    })),
    ...events.map<Target>((e) => ({ playerId: e.player_id, url: "/painel", cursor: { kind: "event", value: e.id } })),
  ];

  let sent = 0;
  let recipientCursor = state.last_recipient_rowid;
  let eventCursor = state.last_event_id;
  const dead: number[] = [];
  const failed: number[] = [];
  const ok: number[] = [];
  const cache = new Map<number, Awaited<ReturnType<typeof listSubscriptions>>>();

  for (const item of queue) {
    let subs = cache.get(item.playerId);
    if (!subs) {
      subs = await listSubscriptions(d1, item.playerId);
      cache.set(item.playerId, subs);
    }
    if (sent + subs.length > PUSH_MAX_SENDS_PER_RUN && sent > 0) break; // continua na próxima execução
    for (const s of subs) {
      const status = await sendWebPush(
        { endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth },
        { ...GENERIC, url: item.url, tag: "t7ds" },
        vapid,
      );
      sent++;
      if (status === 404 || status === 410) dead.push(s.id);
      else if (status >= 200 && status < 300) ok.push(s.id);
      else if (s.fail_count + 1 >= MAX_FAILS) dead.push(s.id);
      else failed.push(s.id);
    }
    if (item.cursor.kind === "recipient") recipientCursor = Math.max(recipientCursor, item.cursor.value);
    else eventCursor = Math.max(eventCursor, item.cursor.value);
  }

  const t = now();
  const stmts = [
    sqlf`UPDATE push_state SET last_recipient_rowid = ${recipientCursor}, last_event_id = ${eventCursor} WHERE id = 1`,
  ];
  if (dead.length) stmts.push(sqlf`DELETE FROM push_subscriptions WHERE id IN ${inList(dead)}`);
  if (failed.length)
    stmts.push(sqlf`UPDATE push_subscriptions SET fail_count = fail_count + 1 WHERE id IN ${inList(failed)}`);
  if (ok.length)
    stmts.push(sqlf`UPDATE push_subscriptions SET last_ok_at = ${t}, fail_count = 0 WHERE id IN ${inList(ok)}`);
  await runBatch(d1, stmts);
  return { sent };
}
