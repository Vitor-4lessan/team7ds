import type { AuthContext, Bindings } from "../../env";
import { queryAll, queryFirst, runBatch } from "../../db/raw";
import { sqlf } from "../../db/sqlf";
import { ApiError } from "../../lib/http-error";
import { now } from "../../lib/time";
import { vapidFromEnv } from "../../lib/webpush";

const MAX_DEVICES_PER_PLAYER = 8;

export async function pushConfig(
  env: Bindings,
  auth: AuthContext,
  endpoint: string | null,
): Promise<{ enabled: boolean; publicKey: string | null; subscribed: boolean }> {
  const v = vapidFromEnv(env);
  if (!v) return { enabled: false, publicKey: null, subscribed: false };
  const mine = endpoint
    ? await queryFirst<{ n: number }>(
        env.DB,
        sqlf`SELECT count(*) AS n FROM push_subscriptions WHERE player_id = ${auth.player.id} AND endpoint = ${endpoint}`,
      )
    : null;
  return { enabled: true, publicKey: v.publicKey, subscribed: (mine?.n ?? 0) > 0 };
}

/** Registra (ou move para esta conta) o aparelho. Cada pessoa mantém no máximo 8 aparelhos; os mais antigos saem. */
export async function subscribe(
  env: Bindings,
  auth: AuthContext,
  body: { endpoint: string; keys: { p256dh: string; auth: string } },
): Promise<void> {
  if (!vapidFromEnv(env))
    throw new ApiError("NOT_FOUND", { message: "As notificações ainda não foram ativadas no servidor." });
  if (auth.player.memberStatus === "BANNED") throw new ApiError("ACCOUNT_BLOCKED");
  const id = auth.player.id;
  const t = now();
  await runBatch(env.DB, [
    // o mesmo aparelho/navegador numa conta nova passa a pertencer a ela
    sqlf`DELETE FROM push_subscriptions WHERE endpoint = ${body.endpoint}`,
    sqlf`INSERT INTO push_subscriptions (player_id, endpoint, p256dh, auth, created_at)
         VALUES (${id}, ${body.endpoint}, ${body.keys.p256dh}, ${body.keys.auth}, ${t})`,
    sqlf`DELETE FROM push_subscriptions WHERE player_id = ${id} AND id NOT IN (
           SELECT id FROM push_subscriptions WHERE player_id = ${id} ORDER BY id DESC LIMIT ${MAX_DEVICES_PER_PLAYER})`,
  ]);
}

export async function unsubscribe(d1: D1Database, auth: AuthContext, endpoint: string): Promise<void> {
  await runBatch(d1, [
    sqlf`DELETE FROM push_subscriptions WHERE player_id = ${auth.player.id} AND endpoint = ${endpoint}`,
  ]);
}

export async function listSubscriptions(
  d1: D1Database,
  playerId: number,
): Promise<Array<{ id: number; endpoint: string; p256dh: string; auth: string; fail_count: number }>> {
  return queryAll(
    d1,
    sqlf`SELECT id, endpoint, p256dh, auth, fail_count FROM push_subscriptions WHERE player_id = ${playerId}`,
  );
}
