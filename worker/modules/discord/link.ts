// Vínculo da conta com o Discord: o código nasce no SITE (jogador autenticado) e é digitado no Discord (/vincular).
// O ID do Discord só entra pela interação assinada pelo Discord (interaction.user.id), nunca por formulário.
import { LIMITS, LINK_CODE_ALPHABET } from "../../../shared/constants";
import { playerCode } from "../../../shared/code";
import type { DiscordLinkCode } from "../../../shared/api-types";
import { guardStmt, queryFirst, runBatch } from "../../db/raw";
import { sqlf } from "../../db/sqlf";
import type { AuthContext, Bindings } from "../../env";
import { hashKey, randomBytes, timingSafeEqual } from "../../lib/crypto";
import { eventFor, forPlayerId } from "../../lib/events";
import { ApiError } from "../../lib/http-error";
import { clearThrottle, lockedFor, reserveAttempts } from "../../lib/throttle";
import { iso, now } from "../../lib/time";
import { rateLimited } from "../../lib/rate-limit";
import { enqueueReconcile } from "./outbox";

const HOUR = 3_600_000;
const CODE_SALT = "discord-link-code-v1";

/** 8 símbolos de um alfabeto de 32 (5 bits cada, sem viés: 256 é múltiplo de 32). */
export function generateLinkCode(bytes: Uint8Array = randomBytes(LIMITS.linkCodeLength)): string {
  let out = "";
  for (let i = 0; i < LIMITS.linkCodeLength; i++) out += LINK_CODE_ALPHABET[(bytes[i] ?? 0) & 31];
  return out;
}

export const hashLinkCode = (pepper: string, code: string) => hashKey(pepper, CODE_SALT, code);

export async function createLinkCode(env: Bindings, auth: AuthContext): Promise<DiscordLinkCode> {
  const d1 = env.DB;
  if (auth.player.memberStatus === "BANNED") throw new ApiError("ACCOUNT_BLOCKED");
  const cur = await queryFirst<{ id: string | null }>(
    d1,
    sqlf`SELECT discord_user_id AS id FROM players WHERE id = ${auth.player.id}`,
  );
  if (cur?.id)
    throw new ApiError("CONFLICT", {
      message: "Sua conta já está vinculada a um Discord. Desvincule antes de gerar outro código.",
    });

  const key = `linkgen:${auth.player.id}`;
  const early = await lockedFor(d1, [key]);
  if (early > 0) throw rateLimited(early);
  const r = await reserveAttempts(d1, [{ key, limit: LIMITS.linkCodeMaxPerHour, windowMs: HOUR, lockMs: HOUR }]);
  if (r.wait > 0) throw rateLimited(r.wait);

  const code = generateLinkCode();
  const t = now();
  const expiresAt = t + LIMITS.linkCodeTtlMs;
  await runBatch(d1, [
    // o código anterior ainda aberto deixa de valer (um código ativo por pessoa)
    sqlf`UPDATE discord_link_codes SET invalidated_at = ${t} WHERE player_id = ${auth.player.id} AND used_at IS NULL AND invalidated_at IS NULL`,
    sqlf`INSERT INTO discord_link_codes (player_id, code_hash, expires_at, created_at)
         VALUES (${auth.player.id}, ${await hashLinkCode(env.PEPPER, code)}, ${expiresAt}, ${t})`,
  ]);
  return { code, expiresAt: iso(expiresAt) };
}

/** Chamado pelo bot: confirma o código e grava o vínculo no MESMO lote atômico, com guarda. */
export async function completeLink(env: Bindings, code: string, discordUserId: string): Promise<{ code: string }> {
  const d1 = env.DB;
  const failKey = `linkfail:${discordUserId}`;
  const early = await lockedFor(d1, [failKey]);
  if (early > 0) throw rateLimited(early);
  // a tentativa é reservada ANTES de conferir (rajada paralela não passa do limite); acerto devolve a reserva
  const reservation = await reserveAttempts(d1, [
    { key: failKey, limit: LIMITS.linkCodeMaxWrongPerHour, windowMs: HOUR, lockMs: HOUR },
  ]);
  if (reservation.wait > 0) throw rateLimited(reservation.wait);

  const t = now();
  const hash = await hashLinkCode(env.PEPPER, code);
  const row = await queryFirst<{ id: number; player_id: number; hash: string; member_status: string }>(
    d1,
    sqlf`SELECT c.id, c.player_id, c.code_hash AS hash, p.member_status FROM discord_link_codes c JOIN players p ON p.id = c.player_id
         WHERE c.code_hash = ${hash} AND c.used_at IS NULL AND c.invalidated_at IS NULL AND c.expires_at > ${t}`,
  );
  if (!row || !timingSafeEqual(row.hash, hash))
    throw new ApiError("VALIDATION_FAILED", { message: "Código inválido ou expirado. Gere um novo código no site." });
  if (row.member_status === "BANNED") throw new ApiError("ACCOUNT_BLOCKED");

  await runBatch(d1, [
    guardStmt(sqlf`EXISTS (SELECT 1 FROM discord_link_codes WHERE id = ${row.id} AND used_at IS NULL AND invalidated_at IS NULL AND expires_at > ${t})
                   AND (SELECT discord_user_id FROM players WHERE id = ${row.player_id}) IS NULL
                   AND NOT EXISTS (SELECT 1 FROM players WHERE discord_user_id = ${discordUserId})`),
    sqlf`UPDATE discord_link_codes SET used_at = ${t} WHERE id = ${row.id}`,
    sqlf`UPDATE players SET discord_user_id = ${discordUserId}, discord_linked_at = ${t}, discord_sync_status = 'PENDING' WHERE id = ${row.player_id}`,
    eventFor({ type: "DISCORD_LINKED", at: t }, forPlayerId(row.player_id)),
    ...enqueueReconcile(row.player_id, t),
  ]).catch((e: unknown) => {
    if (e instanceof ApiError && e.code === "STATE_CHANGED")
      throw new ApiError("CONFLICT", {
        message: "Este Discord já está vinculado a uma conta (ou o código acabou de ser usado).",
      });
    throw e;
  });
  await reservation.refund();
  await clearThrottle(d1, failKey);
  return { code: playerCode(row.player_id) };
}

/** O próprio jogador desvincula, reconfirmando a senha. Os cargos internos são removidos pelo bot ANTES de o vínculo cair. */
export async function unlinkOwn(env: Bindings, auth: AuthContext, key: string): Promise<void> {
  const full = await queryFirst<{ auth_salt: string; auth_hash: string }>(
    env.DB,
    sqlf`SELECT auth_salt, auth_hash FROM players WHERE id = ${auth.player.id}`,
  );
  const ok = full ? timingSafeEqual(await hashKey(env.PEPPER, full.auth_salt, key), full.auth_hash) : false;
  if (!ok) throw new ApiError("INVALID_CREDENTIALS", { message: "Senha incorreta." });
  await unlink(env.DB, auth.player.id);
}

/** Fundador: desvincula qualquer conta (ex.: troca de conta do Discord). */
export async function unlinkAsFounder(d1: D1Database, auth: AuthContext, playerId: number): Promise<void> {
  if (!auth.isFounder) throw new ApiError("FORBIDDEN");
  await unlink(d1, playerId);
}

/** Desfaz o vínculo (os cargos internos saem antes). Usado pelo próprio jogador, pelo Fundador e na troca de Discord pela equipe. */
export async function unlink(d1: D1Database, playerId: number): Promise<void> {
  const p = await queryFirst<{ id: string | null; status: string }>(
    d1,
    sqlf`SELECT discord_user_id AS id, discord_sync_status AS status FROM players WHERE id = ${playerId}`,
  );
  if (!p) throw new ApiError("NOT_FOUND");
  if (!p.id) throw new ApiError("STATE_CHANGED", { message: "Esta conta não tem Discord vinculado." });
  if (p.status === "UNLINK_PENDING") return; // já pedido
  const t = now();
  await runBatch(d1, [
    guardStmt(sqlf`(SELECT discord_user_id FROM players WHERE id = ${playerId}) IS NOT NULL`),
    ...enqueueReconcile(playerId, t, { unlink: true }),
    sqlf`UPDATE discord_outbox SET status = 'SENT', sent_at = ${t}, updated_at = ${t}, last_error_code = 'SUPERSEDED'
         WHERE player_id = ${playerId} AND kind = 'RECONCILE_MEMBER' AND status = 'PENDING' AND json_extract(payload, '$.unlink') IS NOT 1`,
    sqlf`UPDATE players SET discord_sync_status = 'UNLINK_PENDING' WHERE id = ${playerId}`,
  ]);
}
