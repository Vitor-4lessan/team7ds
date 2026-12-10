import { CONFIG } from "../config";
import { queryAll, queryFirst, runBatch } from "../db/raw";
import { inList, sqlf } from "../db/sqlf";
import type { Bindings } from "../env";
import { hmacHex } from "../lib/crypto";
import { systemEvent } from "../lib/events";
import { now } from "../lib/time";
import { autoResolveStmts, notifyStmts } from "../modules/notifications/service";
import { backoffMs } from "../lib/backoff";
import { describeEvent, EVENT_LABELS } from "../../shared/event-labels";
import type { EventType } from "../../shared/constants";

export { backoffMs };

interface OutboxItem {
  id: number;
  kind: "ROW" | "EVENT" | "DIVISION";
  ref: string;
  dedupe_key: string;
  tries: number;
}

const originalKey = (k: string) => k.split("#")[0] ?? k;

export interface SheetItemPayload {
  key: string;
  kind: "ROW" | "EVENT" | "DIVISION";
  data: Record<string, string | number | null>;
}

// ---------------------------------------------------------------------------------------------------------------------
// Montadores dos itens enviados à planilha. A estrutura da planilha é FIXA (ver sheets/Code.gs e docs/PLANILHA.md):
//   Membros   A–S  (o Worker nunca grava P "Pontuação", nem T–W)
//   Divisões  A–H  (o Worker nunca grava C "Descrição")
//   Histórico A–G
// O D1 é a única fonte oficial; a planilha é um ESPELHO. Nunca vai para ela: ID do Discord, senha, sal, hash, token, segredo,
// e-mail, nem qualquer campo técnico interno. O Apps Script revalida tudo (lista fechada de campos) antes de gravar.
// ---------------------------------------------------------------------------------------------------------------------

const iso = (ms: number | null | undefined) => (ms === null || ms === undefined ? null : new Date(ms).toISOString());
const codeOf = (id: number) => `7DS-C${String(id).padStart(4, "0")}`;
const yesNo = (v: unknown) => (v === 1 ? "Sim" : "Não");
/** Sequências de 17 a 20 dígitos (formato do ID do Discord) nunca saem em texto livre. */
const redact = (s: string) => s.replace(/\d{17,20}/g, "[removido]");
const clip = (s: string | null | undefined, max: number) => (s ? redact(s).slice(0, max) : null);

export const DEVICE_LABELS: Record<string, string> = { MOBILE: "Mobile", PC: "Computador", BOTH: "Ambos" };

/** Estado operacional (coluna Q), em português, derivado só de campos já existentes. */
export function stateLabel(p: {
  member_status: string;
  application_status: string;
  integration_status: string;
  attempt_state: string | null;
  waiting: number;
}): string {
  if (p.member_status === "BANNED") return "Banido";
  if (p.member_status === "INACTIVE") return "Membro inativo";
  if (p.member_status === "ACTIVE") {
    if (p.waiting === 1) return "Membro ativo - aguardando divisão";
    if (p.integration_status === "PENDING") return "Membro ativo - integração pendente";
    return "Membro ativo";
  }
  if (p.application_status === "PENDING") return "Cadastro pendente";
  if (p.application_status === "REJECTED") return "Cadastro recusado";
  switch (p.attempt_state) {
    case "CHOOSE_PLATFORM":
      return "Escolhendo plataforma do teste";
    case "QUEUED":
      return "Na fila do teste";
    case "ASSIGNED":
      return "Teste agendado";
    case "REJECTED":
      return "Reprovado no teste";
    case "ABSENT":
      return "Ausente no teste";
    case "APPROVED":
      return "Aprovado no teste";
    default:
      return "Aprovado - aguardando teste";
  }
}

/** Cargo atual no clã (coluna R). */
export function roleLabel(p: { is_founder: number; role: string; subadmin_of: string | null; member_status: string }) {
  if (p.is_founder === 1) return "Fundador";
  if (p.role === "ADMIN") return "Administrador";
  if (p.subadmin_of) return "Subadmin";
  if (p.member_status === "ACTIVE" || p.member_status === "INACTIVE") return "Membro";
  if (p.member_status === "BANNED") return "Banido";
  return "Candidato";
}

/** Lê do banco na hora do envio (UMA consulta para todos os cadastros do lote): o outbox só guarda a referência. */
async function buildRows(d1: D1Database, codes: string[]): Promise<Map<string, SheetItemPayload>> {
  const out = new Map<string, SheetItemPayload>();
  const ids = [
    ...new Set(codes.map((c) => Number(c.replace(/^7DS-C/, ""))).filter((n) => Number.isSafeInteger(n) && n > 0)),
  ];
  if (ids.length === 0) return out;
  const rows = await queryAll<Record<string, string | number | null>>(
    d1,
    sqlf`SELECT p.id, p.age, p.uid, p.nick, p.game_platform, p.discord_display, p.discord_username, p.whatsapp_name,
                p.whatsapp_number, p.created_at, p.application_status, p.member_status, p.is_founder, p.role,
                p.integration_status, d.name AS division, p.in_game_clan, p.whatsapp_joined, p.discord_joined,
                p.game_tag_applied,
                EXISTS (SELECT 1 FROM division_waitlist w WHERE w.player_id = p.id AND w.state = 'WAITING') AS waiting,
                (SELECT group_concat(dd.name, ', ') FROM division_subadmins ds JOIN divisions dd ON dd.id = ds.division_id
                   WHERE ds.player_id = p.id AND ds.active = 1) AS subadmin_of,
                (SELECT a.state FROM attempts a WHERE a.player_id = p.id ORDER BY a.number DESC LIMIT 1) AS attempt_state
         FROM players p
         LEFT JOIN divisions d ON d.id = p.division_id
         WHERE p.id IN ${inList(ids)}`,
  );
  for (const r of rows) {
    const code = codeOf(r.id as number);
    const p = r as {
      member_status: string;
      application_status: string;
      integration_status: string;
      attempt_state: string | null;
      waiting: number;
      is_founder: number;
      role: string;
      subadmin_of: string | null;
    };
    out.set(code, {
      key: `row:${code}`,
      kind: "ROW",
      data: {
        id: code,
        createdAt: iso(r.created_at as number),
        uid: r.uid ?? null,
        nick: clip(r.nick as string, 64),
        discordUsername: clip(r.discord_username as string | null, 64),
        discordDisplay: clip(r.discord_display as string | null, 64),
        whatsappNumber: clip(r.whatsapp_number as string | null, 32),
        whatsappName: clip(r.whatsapp_name as string | null, 100),
        age: r.age ?? null,
        device: DEVICE_LABELS[r.game_platform as string] ?? null,
        whatsappJoined: yesNo(r.whatsapp_joined),
        discordJoined: yesNo(r.discord_joined),
        inGameClan: yesNo(r.in_game_clan),
        gameTagApplied: yesNo(r.game_tag_applied),
        active: r.member_status === "ACTIVE" ? "Sim" : "Não",
        state: stateLabel(p),
        role: roleLabel(p),
        division: clip(r.division as string | null, 64),
      },
    });
  }
  return out;
}

/** Tipos de evento espelhados no "Histórico" (ciclo de vida da pessoa). Eventos internos/de sistema nunca vão. */
export const SHEET_EVENT_TYPES = [
  "APPLICATION_RECEIVED",
  "APPLICATION_APPROVED",
  "APPLICATION_REJECTED",
  "APPLICATION_REOPENED",
  "PLATFORM_CHOSEN",
  "QUEUED",
  "SLOT_ASSIGNED",
  "RESULT_APPROVED",
  "RESULT_REJECTED",
  "RESULT_ABSENT",
  "ATTEMPT_AUTHORIZED",
  "DISCORD_JOINED_MARKED",
  "MEMBER_CREATED",
  "INTEGRATION_CONFIRMED",
  "MEMBER_STATUS_CHANGED",
  "ROLE_CHANGED",
  "DIVISION_CHANGED",
  "SUBADMIN_ASSIGNED",
  "SUBADMIN_REMOVED",
  "FLAGS_CHANGED",
  "BAN_APPROVED",
  "DIVISION_WAITLISTED",
  "DIVISION_ALLOCATED",
  "DISCORD_LINKED",
  "DISCORD_UNLINKED",
  "CONTACT_ADDED",
  "DISCORD_CHANGED",
] as const satisfies readonly EventType[];
const SHEET_EVENT_SET: ReadonlySet<string> = new Set(SHEET_EVENT_TYPES);

async function buildEvents(d1: D1Database, ids: number[]): Promise<Map<number, SheetItemPayload>> {
  const out = new Map<number, SheetItemPayload>();
  const list = [...new Set(ids.filter((n) => Number.isSafeInteger(n) && n > 0))];
  if (list.length === 0) return out;
  const rows = await queryAll<Record<string, string | number | null>>(
    d1,
    sqlf`SELECT e.id, e.at, e.type, a.nick AS actor_nick, s.uid AS subject_uid, s.nick AS subject_nick, e.detail, e.note
         FROM events e LEFT JOIN players a ON a.id = e.actor_id JOIN players s ON s.id = e.player_id
         WHERE e.id IN ${inList(list)}`,
  );
  for (const e of rows) {
    if (!SHEET_EVENT_SET.has(String(e.type))) continue; // não espelhado: o chamador marca como enviado sem enviar
    const id = e.id as number;
    out.set(id, {
      key: `evt:${id}`,
      kind: "EVENT",
      data: {
        id,
        uid: e.subject_uid ?? null,
        nick: clip(e.subject_nick as string, 64),
        type: EVENT_LABELS[e.type as EventType] ?? String(e.type),
        description:
          clip(
            describeEvent(String(e.type), (e.detail as string | null) ?? null, (e.note as string | null) ?? null),
            480,
          ) ?? "",
        actor: e.actor_nick ? clip(e.actor_nick as string, 64) : "Sistema",
        at: iso(e.at as number),
      },
    });
  }
  return out;
}

/** Aba "Divisões": quantidade de membros e capacidade vêm do D1 (oficial). Divisão apagada vira linha "inativa" (nada se apaga). */
async function buildDivisions(d1: D1Database, ids: number[]): Promise<Map<number, SheetItemPayload>> {
  const out = new Map<number, SheetItemPayload>();
  const list = [...new Set(ids.filter((n) => Number.isSafeInteger(n) && n > 0))];
  if (list.length === 0) return out;
  const rows = await queryAll<Record<string, string | number | null>>(
    d1,
    sqlf`SELECT d.id, d.name, d.capacity, d.active,
                (SELECT count(*) FROM players p WHERE p.division_id = d.id) AS members
         FROM divisions d WHERE d.id IN ${inList(list)}`,
  );
  const leaders = await queryAll<{ division_id: number; nick: string }>(
    d1,
    sqlf`SELECT s.division_id, p.nick FROM division_subadmins s JOIN players p ON p.id = s.player_id
         WHERE s.active = 1 AND s.division_id IN ${inList(list)} ORDER BY s.assigned_at, s.id`,
  );
  const byDiv = new Map<number, string[]>();
  for (const l of leaders) byDiv.set(l.division_id, [...(byDiv.get(l.division_id) ?? []), l.nick]);
  for (const r of rows) {
    const id = r.id as number;
    const l = byDiv.get(id) ?? [];
    out.set(id, {
      key: `div:${id}`,
      kind: "DIVISION",
      data: {
        id,
        name: clip(r.name as string, 64),
        leader1: clip(l[0], 64),
        leader2: clip(l[1], 64),
        members: r.members ?? 0,
        capacity: r.capacity ?? null,
        status: r.active === 1 ? "ativa" : "inativa",
      },
    });
  }
  for (const id of list)
    if (!out.has(id)) out.set(id, { key: `div:${id}`, kind: "DIVISION", data: { id, removed: 1 } });
  return out;
}

/** Corpo assinado: { ts, payload (texto JSON), sig = hex(HMAC(secret, ts + "." + payload)) }. */
export async function signBody(secret: string, items: SheetItemPayload[], ts = Date.now()) {
  const payload = JSON.stringify({ items }).replace(
    /[\u0080-\uffff]/g,
    (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"),
  ); // só ASCII: o Apps Script não depende do charset
  return { ts, payload, sig: await hmacHex(secret, `${ts}.${payload}`) };
}

export interface OutboxRun {
  claimed: number;
  sent: number;
  failed: number;
  retried: number;
}

/** Envia até 20 itens vencidos num único POST ao Apps Script e marca cada um pelo resultado individual. */
export async function processOutbox(env: Bindings): Promise<OutboxRun> {
  const run: OutboxRun = { claimed: 0, sent: 0, failed: 0, retried: 0 };
  if (!env.SHEETS_WEBAPP_URL || !env.SHEETS_HMAC_SECRET) return run; // não configurada: itens ficam PENDING

  const d1 = env.DB;
  const t = now();
  const lease = t + 5 * 60 * 1000;
  // Reserva os itens: a chave ganha um sufixo, de modo que uma alteração nova durante o envio
  // crie um item novo (com a chave original) em vez de ser engolida por este.
  const claimed = await queryAll<OutboxItem>(
    d1,
    sqlf`UPDATE outbox
         SET next_try_at = ${lease},
             dedupe_key = CASE WHEN instr(dedupe_key, '#') = 0 THEN dedupe_key || '#' || id ELSE dedupe_key END
         WHERE id IN (SELECT id FROM outbox WHERE status = 'PENDING' AND next_try_at <= ${t} ORDER BY id LIMIT ${CONFIG.outbox.batchSize})
           AND status = 'PENDING' AND next_try_at <= ${t}
         RETURNING id, kind, ref, dedupe_key, tries`,
  );
  run.claimed = claimed.length;
  if (claimed.length === 0) return run;

  // Duas consultas no máximo (cadastros e eventos), em vez de uma por item.
  const rowMap = await buildRows(
    d1,
    claimed.filter((i) => i.kind === "ROW").map((i) => i.ref),
  );
  const eventMap = await buildEvents(
    d1,
    claimed.filter((i) => i.kind === "EVENT").map((i) => Number(i.ref)),
  );
  const divMap = await buildDivisions(
    d1,
    claimed.filter((i) => i.kind === "DIVISION").map((i) => Number(i.ref)),
  );
  const payloads: Array<{ item: OutboxItem; payload: SheetItemPayload | null }> = claimed.map((item) => ({
    item,
    payload:
      (item.kind === "ROW"
        ? rowMap.get(item.ref)
        : item.kind === "DIVISION"
          ? divMap.get(Number(item.ref))
          : eventMap.get(Number(item.ref))) ?? null,
  }));
  const toSend = payloads.filter((p) => p.payload !== null).map((p) => p.payload as SheetItemPayload);

  let results: Map<string, { ok: boolean; error?: string }> | null = null;
  let requestError = "falha de rede";
  if (toSend.length > 0) {
    try {
      const body = await signBody(env.SHEETS_HMAC_SECRET, toSend);
      const res = await fetch(env.SHEETS_WEBAPP_URL, {
        method: "POST",
        redirect: "follow",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(CONFIG.outbox.requestTimeoutMs),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as {
        ok?: boolean;
        error?: unknown;
        results?: Array<{ key: string; ok: boolean; error?: string }>;
      };
      if (!json || !Array.isArray(json.results)) {
        // O Apps Script recusou o LOTE inteiro (assinatura, segredo, corpo, trava...). O motivo vem em `error` (já curto e sem
        // dados pessoais, ver errText_ em sheets/Code.gs); guardamos só texto simples e curto, para aparecer em Integrações.
        const why =
          typeof json?.error === "string"
            ? json.error
                .replace(/[^\p{L}\p{N} .,:;()'"\-_/]/gu, " ")
                .replace(/\s+/g, " ")
                .trim()
                .slice(0, 100)
            : "";
        throw new Error(json?.ok === false ? `rejeitado pela planilha${why ? `: ${why}` : ""}` : "resposta inválida");
      }
      results = new Map(json.results.map((r) => [r.key, { ok: r.ok === true, error: r.error }]));
    } catch (e) {
      requestError = e instanceof Error ? e.message.slice(0, 140) : "falha de rede";
    }
  }

  const stmts = [];
  let newlyFailed = 0;
  let anySuccess = false;
  for (const { item, payload } of payloads) {
    if (payload === null) {
      // Evento fora da lista espelhada, ou registro de origem que não existe mais: nada a enviar.
      const why = item.kind === "EVENT" ? "evento não espelhado" : "origem removida";
      stmts.push(sqlf`UPDATE outbox SET status = 'SENT', sent_at = ${t}, last_error = ${why} WHERE id = ${item.id}`);
      continue;
    }
    const r = results?.get(payload.key);
    if (r?.ok) {
      anySuccess = true;
      run.sent++;
      stmts.push(sqlf`UPDATE outbox SET status = 'SENT', sent_at = ${t}, last_error = NULL WHERE id = ${item.id}`);
      continue;
    }
    const error = (r?.error ?? (results ? "item não confirmado" : requestError)).slice(0, 200);
    const tries = item.tries + 1;
    const orig = originalKey(item.dedupe_key);
    if (tries >= CONFIG.outbox.maxTries) {
      run.failed++;
      newlyFailed++;
      stmts.push(
        sqlf`UPDATE outbox SET status = 'FAILED', tries = ${tries}, last_error = ${error}, dedupe_key = ${orig} WHERE id = ${item.id}`,
      );
    } else {
      run.retried++;
      // Se uma alteração nova já criou outro item com a mesma chave, ele carrega os dados mais recentes.
      stmts.push(
        sqlf`DELETE FROM outbox WHERE id = ${item.id} AND EXISTS (
               SELECT 1 FROM outbox o WHERE o.status = 'PENDING' AND o.dedupe_key = ${orig} AND o.id <> ${item.id})`,
        sqlf`UPDATE outbox SET tries = ${tries}, next_try_at = ${t + backoffMs(tries)}, last_error = ${error}, dedupe_key = ${orig}
             WHERE id = ${item.id}`,
      );
    }
  }

  if (anySuccess) stmts.push(sqlf`UPDATE settings SET sheet_last_ok_at = ${t} WHERE id = 1`);
  await runBatch(d1, stmts);

  // SHEET_FAILED uma vez (na transição para "com falha"); SHEET_RECOVERED quando volta a ficar sem falhas.
  const counts = await queryFirst<{ failed: number }>(
    d1,
    sqlf`SELECT count(*) AS failed FROM outbox WHERE status = 'FAILED'`,
  );
  const last = await queryFirst<{ type: string }>(
    d1,
    sqlf`SELECT type FROM events WHERE type IN ('SHEET_FAILED', 'SHEET_RECOVERED') ORDER BY id DESC LIMIT 1`,
  );
  if (newlyFailed > 0 && last?.type !== "SHEET_FAILED") {
    await runBatch(d1, [
      systemEvent({ type: "SHEET_FAILED", at: t, detail: { pending: newlyFailed } }),
      ...notifyStmts({
        type: "SHEET_SYNC_FAILED",
        title: "Falha ao enviar à planilha",
        summary:
          "Alguns itens não chegaram à planilha depois de várias tentativas. Confira a integração e peça nova tentativa.",
        targetPath: "/gestao/integracoes",
        dedupeKey: `SHEETFAIL:${t}`,
        at: t,
      }),
    ]);
  } else if (anySuccess && (counts?.failed ?? 0) === 0 && last?.type === "SHEET_FAILED") {
    await runBatch(d1, [
      systemEvent({ type: "SHEET_RECOVERED", at: t }),
      ...autoResolveStmts("SHEETFAIL:%", t, "Planilha voltou a funcionar."),
    ]);
  }
  return run;
}

/** Quem tem retrySheetSync pede nova tentativa: zera os itens com falha e envia na hora. */
export async function retrySheet(env: Bindings): Promise<void> {
  const t = now();
  await runBatch(env.DB, [
    // Se houver múltiplos FAILED com a mesma dedupe_key, mantém só o mais recente;
    // os outros causariam violação do índice único parcial ao virarem PENDING.
    sqlf`DELETE FROM outbox WHERE status = 'FAILED'
           AND id NOT IN (SELECT max(id) FROM outbox WHERE status = 'FAILED' GROUP BY dedupe_key)`,
    // Um item FAILED cujo "gêmeo" PENDING já existe é descartado (o gêmeo tem os dados mais recentes).
    sqlf`DELETE FROM outbox WHERE status = 'FAILED' AND EXISTS (
           SELECT 1 FROM outbox o WHERE o.status = 'PENDING' AND o.dedupe_key = outbox.dedupe_key)`,
    sqlf`UPDATE outbox SET status = 'PENDING', tries = 0, next_try_at = ${t}, last_error = NULL WHERE status = 'FAILED'`,
    sqlf`UPDATE outbox SET next_try_at = ${t} WHERE status = 'PENDING' AND next_try_at > ${t} AND instr(dedupe_key, '#') = 0`,
  ]);
}

export { inList };

/** Reenvia TODOS os cadastros e divisões (reconstrução da planilha depois da migração). O histórico NÃO é reenviado (só acrescenta). */
export async function resyncSheet(env: Bindings): Promise<{ queued: number }> {
  const t = now();
  const res = await runBatch(env.DB, [
    sqlf`INSERT OR IGNORE INTO outbox (kind, ref, dedupe_key, status, tries, next_try_at)
         SELECT 'ROW', printf('7DS-C%04d', id), 'row:' || printf('7DS-C%04d', id), 'PENDING', 0, ${t} FROM players`,
    sqlf`INSERT OR IGNORE INTO outbox (kind, ref, dedupe_key, status, tries, next_try_at)
         SELECT 'DIVISION', CAST(id AS TEXT), 'div:' || id, 'PENDING', 0, ${t} FROM divisions`,
  ]);
  return { queued: (res[0]?.meta?.changes ?? 0) + (res[1]?.meta?.changes ?? 0) };
}
