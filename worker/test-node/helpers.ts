// Auxiliares dos testes em Node: D1 simulado + contas semeadas + AuthContext montado pelo mesmo carregador de produção.
import type { AuthContext, Bindings, PlayerRow } from "../env";
import { loadAccess } from "../lib/access";
import { queryFirst } from "../db/raw";
import { sqlf } from "../db/sqlf";
import { asD1, type FakeD1, newDb } from "./d1-shim";

export const T0 = 1_790_000_000_000;
let uidSeq = 10_000_000;

export interface SeedPlayer {
  id?: number;
  nick?: string;
  role?: "PLAYER" | "ADMIN";
  founder?: boolean;
  member?: "NOT_MEMBER" | "ACTIVE" | "INACTIVE" | "BANNED";
  application?: "PENDING" | "APPROVED" | "REJECTED";
  divisionId?: number | null;
  comm?: "WHATSAPP" | "DISCORD" | "BOTH";
  discordUserId?: string | null;
}

export function seedPlayer(db: FakeD1, o: SeedPlayer = {}): number {
  const uid = String(++uidSeq);
  const member = o.member ?? "ACTIVE";
  db.raw
    .prepare(
      `INSERT INTO players (id, uid, nick, name, age, game_platform, comm_platform, auth_salt, auth_hash, role, is_founder,
         application_status, member_status, member_since, integration_status, division_id, discord_user_id, created_at)
       VALUES (?, ?, ?, 'Nome', 20, 'PC', ?, 's', 'h', ?, ?, ?, ?, ?, 'NOT_APPLICABLE', ?, ?, ?)`,
    )
    .run(
      o.id ?? null,
      uid,
      o.nick ?? `nick${uid}`,
      o.comm ?? "DISCORD",
      o.role ?? "PLAYER",
      o.founder ? 1 : 0,
      o.application ?? (member === "NOT_MEMBER" ? "PENDING" : "APPROVED"),
      member,
      member === "ACTIVE" ? T0 : null,
      o.divisionId ?? null,
      o.discordUserId ?? null,
      T0,
    );
  return Number((db.raw.prepare("SELECT id FROM players WHERE uid = ?").get(uid) as { id: number }).id);
}

export function seedDivision(
  db: FakeD1,
  name: string,
  capacity = 30,
  o: { auto?: boolean; active?: boolean } = {},
): number {
  db.raw
    .prepare("INSERT INTO divisions (name, capacity, active, auto_allocation_enabled) VALUES (?, ?, ?, ?)")
    .run(name, capacity, o.active === false ? 0 : 1, o.auto === false ? 0 : 1);
  return Number((db.raw.prepare("SELECT id FROM divisions WHERE name = ?").get(name) as { id: number }).id);
}

const camel = (s: string) => s.replace(/_([a-z])/g, (_m, c: string) => c.toUpperCase());

export async function authFor(db: FakeD1, id: number): Promise<AuthContext> {
  const raw = db.raw.prepare("SELECT * FROM players WHERE id = ?").get(id) as Record<string, unknown>;
  const player = Object.fromEntries(Object.entries(raw).map(([k, v]) => [camel(k), v])) as unknown as PlayerRow;
  const a = await loadAccess(asD1(db), player);
  return {
    player,
    sessionHash: "x",
    role: a.role,
    isFounder: a.isFounder,
    isStaff: a.isStaff,
    permissions: a.permissions,
    adminPermissions: a.adminPermissions,
    subadmin: a.subadmin,
  };
}

export const env = (db: FakeD1): Bindings => ({ DB: asD1(db), PEPPER: "p".repeat(48) });
export const d1 = (db: FakeD1) => asD1(db);
export const one = <T = Record<string, unknown>>(db: FakeD1, sql: string, ...p: unknown[]): T =>
  ({ ...(db.raw.prepare(sql).get(...(p as never[])) as object) }) as T;
export const all = <T = Record<string, unknown>>(db: FakeD1, sql: string, ...p: unknown[]): T[] =>
  db.raw
    .prepare(sql)
    .all(...(p as never[]))
    .map((r) => ({ ...(r as object) })) as T[];
export const count = (db: FakeD1, sql: string, ...p: unknown[]): number =>
  Number((db.raw.prepare(`SELECT count(*) AS n FROM (${sql})`).get(...(p as never[])) as { n: number }).n);

/** Fundador + banco já migrado. */
export function world() {
  const db = newDb();
  const founder = seedPlayer(db, { founder: true, role: "ADMIN", nick: "fundador" });
  return { db, founder };
}

export function grantDefault(db: FakeD1, code: string, enabled = true) {
  db.raw
    .prepare("UPDATE admin_permission_defaults SET enabled = ? WHERE permission_code = ?")
    .run(enabled ? 1 : 0, code);
}
export function override(db: FakeD1, playerId: number, code: string, effect: "ALLOW" | "DENY") {
  db.raw
    .prepare(
      "INSERT INTO admin_permission_overrides (player_id, permission_code, effect, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
    )
    .run(playerId, code, effect, T0, T0);
}
export function leader(db: FakeD1, divisionId: number, playerId: number, perms: string[] = []) {
  db.raw
    .prepare("INSERT INTO division_subadmins (division_id, player_id, assigned_at) VALUES (?, ?, ?)")
    .run(divisionId, playerId, T0);
  const id = Number(
    (
      db.raw
        .prepare("SELECT id FROM division_subadmins WHERE division_id=? AND player_id=?")
        .get(divisionId, playerId) as { id: number }
    ).id,
  );
  for (const p of perms)
    db.raw.prepare("INSERT INTO division_subadmin_permission_grants VALUES (?, ?, 1, NULL, ?, ?)").run(id, p, T0, T0);
  return id;
}
export { queryFirst, sqlf };
