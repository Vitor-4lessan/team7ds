// Concessão de permissões: EXCLUSIVO do Fundador. Ninguém altera as próprias permissões nem as de outra pessoa da equipe por aqui.
import {
  ADMIN_PERMISSIONS,
  type AdminPermission,
  type OverrideChoice,
  SUBADMIN_PERMISSIONS,
  type SubadminPermission,
} from "../../../shared/constants";
import type { AdminPersonPermissions, PermissionsOverview, SubadminAssignmentView } from "../../../shared/api-types";
import { playerCode } from "../../../shared/code";
import { guardStmt, queryAll, queryFirst, runBatch } from "../../db/raw";
import { type Frag, sqlf } from "../../db/sqlf";
import type { AuthContext } from "../../env";
import { eventFor, forPlayerId, systemEvent } from "../../lib/events";
import { ApiError } from "../../lib/http-error";
import { now } from "../../lib/time";

const founderOnly = (a: AuthContext) => {
  if (!a.isFounder) throw new ApiError("FORBIDDEN");
};

export async function overview(d1: D1Database, a: AuthContext): Promise<PermissionsOverview> {
  founderOnly(a);
  const defaults = await queryAll<{ permission_code: string; enabled: number }>(
    d1,
    sqlf`SELECT permission_code, enabled FROM admin_permission_defaults`,
  );
  const defMap = new Map(defaults.map((d) => [d.permission_code, d.enabled === 1]));
  const admins = await queryAll<{ id: number; nick: string }>(
    d1,
    sqlf`SELECT id, nick FROM players WHERE role = 'ADMIN' AND is_founder = 0 AND member_status = 'ACTIVE' ORDER BY id`,
  );
  const overrides = await queryAll<{ player_id: number; permission_code: string; effect: string }>(
    d1,
    sqlf`SELECT player_id, permission_code, effect FROM admin_permission_overrides`,
  );
  const adminViews: AdminPersonPermissions[] = admins.map((p) => {
    const mine = new Map(overrides.filter((o) => o.player_id === p.id).map((o) => [o.permission_code, o.effect]));
    const choices = {} as Record<AdminPermission, OverrideChoice>;
    const effective: AdminPermission[] = [];
    for (const code of ADMIN_PERMISSIONS) {
      const eff = mine.get(code);
      choices[code] = eff === "ALLOW" ? "ALLOW" : eff === "DENY" ? "DENY" : "INHERIT";
      if (eff === "ALLOW" || (eff === undefined && defMap.get(code) === true)) effective.push(code);
    }
    return { player: { id: p.id, code: playerCode(p.id), nick: p.nick }, overrides: choices, effective };
  });
  const subs = await queryAll<{
    id: number;
    division_id: number;
    division_name: string;
    player_id: number;
    nick: string;
    perms: string | null;
  }>(
    d1,
    sqlf`SELECT ds.id, ds.division_id, d.name AS division_name, p.id AS player_id, p.nick,
                (SELECT group_concat(g.permission_code) FROM division_subadmin_permission_grants g WHERE g.division_subadmin_id = ds.id AND g.enabled = 1) AS perms
         FROM division_subadmins ds JOIN divisions d ON d.id = ds.division_id JOIN players p ON p.id = ds.player_id
         WHERE ds.active = 1 ORDER BY ds.division_id, ds.id`,
  );
  const subViews: SubadminAssignmentView[] = subs.map((s) => ({
    assignmentId: s.id,
    division: { id: s.division_id, name: s.division_name },
    player: { id: s.player_id, code: playerCode(s.player_id), nick: s.nick },
    permissions: (s.perms ? s.perms.split(",") : []) as SubadminPermission[],
  }));
  return {
    defaults: ADMIN_PERMISSIONS.map((code) => ({ code, defaultEnabled: defMap.get(code) === true })),
    admins: adminViews,
    subadmins: subViews,
  };
}

/** Padrão global dos Administradores (uma permissão por vez; confirmação crítica fica no front-end e é registrada aqui). */
export async function setDefault(
  d1: D1Database,
  a: AuthContext,
  code: AdminPermission,
  enabled: boolean,
): Promise<void> {
  founderOnly(a);
  const cur = await queryFirst<{ enabled: number }>(
    d1,
    sqlf`SELECT enabled FROM admin_permission_defaults WHERE permission_code = ${code}`,
  );
  if (!cur) throw new ApiError("VALIDATION_FAILED", { message: "Permissão desconhecida." });
  if ((cur.enabled === 1) === enabled) return;
  const at = now();
  await runBatch(d1, [
    guardStmt(sqlf`(SELECT enabled FROM admin_permission_defaults WHERE permission_code = ${code}) = ${cur.enabled}`),
    sqlf`UPDATE admin_permission_defaults SET enabled = ${enabled ? 1 : 0}, updated_by = ${a.player.id}, updated_at = ${at} WHERE permission_code = ${code}`,
    systemEvent({
      type: "PERMISSION_DEFAULT_CHANGED",
      at,
      actorId: a.player.id,
      detail: { permission: code, before: cur.enabled, after: enabled ? 1 : 0 },
    }),
  ]);
}

/** Exceção individual de um Administrador: INHERIT apaga a exceção; ALLOW/DENY prevalecem sobre o padrão global. */
export async function setOverride(
  d1: D1Database,
  a: AuthContext,
  playerId: number,
  code: AdminPermission,
  choice: OverrideChoice,
): Promise<void> {
  founderOnly(a);
  if (playerId === a.player.id) throw new ApiError("FORBIDDEN", { message: "O Fundador já tem acesso integral." });
  const p = await queryFirst<{ role: string; is_founder: number; member_status: string }>(
    d1,
    sqlf`SELECT role, is_founder, member_status FROM players WHERE id = ${playerId}`,
  );
  if (!p) throw new ApiError("NOT_FOUND");
  if (p.role !== "ADMIN" || p.is_founder === 1)
    throw new ApiError("CONFLICT", { message: "Só Administradores têm exceções de permissão." });
  const cur = await queryFirst<{ effect: string }>(
    d1,
    sqlf`SELECT effect FROM admin_permission_overrides WHERE player_id = ${playerId} AND permission_code = ${code}`,
  );
  const before: OverrideChoice = cur ? (cur.effect as OverrideChoice) : "INHERIT";
  if (before === choice) return;
  const at = now();
  const stmts: Frag[] = [guardStmt(sqlf`(SELECT role FROM players WHERE id = ${playerId}) = 'ADMIN'`)];
  if (choice === "INHERIT")
    stmts.push(
      sqlf`DELETE FROM admin_permission_overrides WHERE player_id = ${playerId} AND permission_code = ${code}`,
    );
  else
    stmts.push(
      sqlf`INSERT INTO admin_permission_overrides (player_id, permission_code, effect, granted_by, created_at, updated_at)
           VALUES (${playerId}, ${code}, ${choice}, ${a.player.id}, ${at}, ${at})
           ON CONFLICT (player_id, permission_code) DO UPDATE SET effect = ${choice}, granted_by = ${a.player.id}, updated_at = ${at}`,
    );
  stmts.push(
    eventFor(
      {
        type: choice === "ALLOW" ? "PERMISSION_GRANTED" : "PERMISSION_REVOKED",
        at,
        actorId: a.player.id,
        detail: { permission: code, before, after: choice },
      },
      forPlayerId(playerId),
    ),
  );
  await runBatch(d1, stmts);
}

/** Grants de Subadmin POR pessoa e divisão (a mesma pessoa pode ter conjuntos diferentes em divisões diferentes). */
export async function setSubadminPermission(
  d1: D1Database,
  a: AuthContext,
  assignmentId: number,
  code: SubadminPermission,
  enabled: boolean,
): Promise<void> {
  founderOnly(a);
  if (!(SUBADMIN_PERMISSIONS as readonly string[]).includes(code)) throw new ApiError("VALIDATION_FAILED");
  const ds = await queryFirst<{ id: number; player_id: number; division_id: number }>(
    d1,
    sqlf`SELECT id, player_id, division_id FROM division_subadmins WHERE id = ${assignmentId} AND active = 1`,
  );
  if (!ds) throw new ApiError("NOT_FOUND");
  const cur = await queryFirst<{ enabled: number }>(
    d1,
    sqlf`SELECT enabled FROM division_subadmin_permission_grants WHERE division_subadmin_id = ${assignmentId} AND permission_code = ${code}`,
  );
  if ((cur?.enabled === 1) === enabled) return;
  const at = now();
  await runBatch(d1, [
    guardStmt(sqlf`(SELECT active FROM division_subadmins WHERE id = ${assignmentId}) = 1`),
    sqlf`INSERT INTO division_subadmin_permission_grants (division_subadmin_id, permission_code, enabled, granted_by, created_at, updated_at)
         VALUES (${assignmentId}, ${code}, ${enabled ? 1 : 0}, ${a.player.id}, ${at}, ${at})
         ON CONFLICT (division_subadmin_id, permission_code) DO UPDATE SET enabled = ${enabled ? 1 : 0}, granted_by = ${a.player.id}, updated_at = ${at}`,
    eventFor(
      {
        type: "SUBADMIN_PERMISSION_CHANGED",
        at,
        actorId: a.player.id,
        divisionId: ds.division_id,
        detail: { permission: code, before: cur?.enabled ?? 0, after: enabled ? 1 : 0 },
      },
      forPlayerId(ds.player_id),
    ),
  ]);
}
