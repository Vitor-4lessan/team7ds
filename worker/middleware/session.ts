import { and, eq } from "drizzle-orm";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { Context, MiddlewareHandler } from "hono";
import { CONFIG } from "../config";
import { getDb, runBatch, schema } from "../db/client";
import { sqlf } from "../db/sqlf";
import type { AppEnv, AuthContext } from "../env";
import { randomToken, sessionHash } from "../lib/crypto";
import { ApiError } from "../lib/http-error";
import { loadAccess } from "../lib/access";
import { now } from "../lib/time";

const isHttps = (c: Context<AppEnv>) => new URL(c.req.url).protocol === "https:";
const cookieName = (c: Context<AppEnv>) => (isHttps(c) ? CONFIG.cookie.secureName : CONFIG.cookie.devName);

/** Cria a sessão e define o cookie (`__Host-…` com Secure em https; nome simples em http local). */
export async function startSession(c: Context<AppEnv>, playerId: number): Promise<void> {
  const token = randomToken(CONFIG.session.tokenBytes);
  const hash = await sessionHash(token);
  const t = now();
  await runBatch(c.env.DB, [
    sqlf`INSERT INTO sessions (id_hash, player_id, created_at, last_seen_at) VALUES (${hash}, ${playerId}, ${t}, ${t})`,
  ]);
  setSessionCookie(c, token);
}

/** Usado quando a sessão já foi criada no mesmo lote da conta (cadastro). */
export function setSessionCookie(c: Context<AppEnv>, token: string): void {
  setCookie(c, cookieName(c), token, {
    httpOnly: true,
    secure: isHttps(c),
    sameSite: "Lax",
    path: "/",
    maxAge: Math.floor(CONFIG.session.player.absoluteMs / 1000),
  });
}

export function clearSessionCookie(c: Context<AppEnv>): void {
  deleteCookie(c, cookieName(c), { path: "/", secure: isHttps(c) });
}

/** Carrega sessão + jogador, aplica os prazos e calcula o cargo efetivo. */
export const sessionLoader: MiddlewareHandler<AppEnv> = async (c, next) => {
  const token = getCookie(c, cookieName(c));
  if (!token) return next();

  const hash = await sessionHash(token);
  const db = getDb(c.env.DB);
  const row = await db
    .select({ session: schema.sessions, player: schema.players })
    .from(schema.sessions)
    .innerJoin(schema.players, eq(schema.players.id, schema.sessions.playerId))
    .where(eq(schema.sessions.idHash, hash))
    .get();
  if (!row) {
    clearSessionCookie(c);
    return next();
  }

  const { session, player } = row;
  if (player.memberStatus === "BANNED") {
    await db.delete(schema.sessions).where(eq(schema.sessions.playerId, player.id));
    clearSessionCookie(c);
    throw new ApiError("ACCOUNT_BLOCKED");
  }

  const access = await loadAccess(c.env.DB, player);
  const isStaff = access.isStaff;
  const limits = isStaff ? CONFIG.session.staff : CONFIG.session.player;
  const t = now();
  if (t - session.lastSeenAt > limits.idleMs || t - session.createdAt > limits.absoluteMs) {
    await db.delete(schema.sessions).where(eq(schema.sessions.idHash, hash));
    clearSessionCookie(c);
    return next();
  }

  if (t - session.lastSeenAt >= CONFIG.session.touchEveryMs) {
    await db
      .update(schema.sessions)
      .set({ lastSeenAt: t })
      .where(and(eq(schema.sessions.idHash, hash)));
  }

  const auth: AuthContext = {
    player,
    sessionHash: hash,
    role: access.role,
    isFounder: access.isFounder,
    isStaff,
    permissions: access.permissions,
    adminPermissions: access.adminPermissions,
    subadmin: access.subadmin,
  };
  c.set("auth", auth);
  return next();
};
