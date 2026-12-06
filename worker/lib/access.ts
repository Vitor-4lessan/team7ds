// Carrega os fatos de permissão de uma conta (1 chamada ao D1) e monta o `Principal` do pedido.
import { SUBADMIN_PERMISSIONS } from "../../shared/constants";
import { queryMany } from "../db/raw";
import { sqlf } from "../db/sqlf";
import {
  effectiveAdminPermissions,
  effectiveFounder,
  effectiveRole,
  effectiveSubadmin,
  permissionNames,
  type PermissionFacts,
  type SubadminAssignment,
} from "./permissions";
import type { OverrideEffect } from "../../shared/constants";

export interface AccessSnapshot {
  role: ReturnType<typeof effectiveRole>;
  isFounder: boolean;
  adminPermissions: ReturnType<typeof effectiveAdminPermissions>;
  subadmin: SubadminAssignment[];
  permissions: ReturnType<typeof permissionNames>;
  isStaff: boolean;
}

interface PlayerLike {
  id: number;
  role: string;
  memberStatus: string;
  isFounder: number;
}

/** Uma única chamada ao D1 (batch): padrões, exceções e designações de Subadmin. Só carrega o que o cargo precisa. */
export async function loadAccess(d1: D1Database, p: PlayerLike): Promise<AccessSnapshot> {
  const needsAdmin = p.role === "ADMIN" && p.isFounder !== 1 && p.memberStatus === "ACTIVE";
  const [defaults, overrides, subs] = await queryMany(d1, [
    needsAdmin ? sqlf`SELECT permission_code AS code, enabled FROM admin_permission_defaults` : sqlf`SELECT 1 WHERE 0`,
    needsAdmin
      ? sqlf`SELECT permission_code AS code, effect FROM admin_permission_overrides WHERE player_id = ${p.id}`
      : sqlf`SELECT 1 WHERE 0`,
    p.memberStatus === "ACTIVE"
      ? sqlf`SELECT ds.id AS assignment_id, ds.division_id, d.name AS division_name, g.permission_code AS code
             FROM division_subadmins ds
             JOIN divisions d ON d.id = ds.division_id
             LEFT JOIN division_subadmin_permission_grants g ON g.division_subadmin_id = ds.id AND g.enabled = 1
             WHERE ds.player_id = ${p.id} AND ds.active = 1
             ORDER BY ds.division_id`
      : sqlf`SELECT 1 WHERE 0`,
  ]);

  const byAssignment = new Map<number, SubadminAssignment>();
  for (const r of subs ?? []) {
    if (typeof r["assignment_id"] !== "number") continue;
    const id = r["assignment_id"] as number;
    let a = byAssignment.get(id);
    if (!a) {
      a = {
        assignmentId: id,
        divisionId: r["division_id"] as number,
        divisionName: String(r["division_name"]),
        permissions: [],
      };
      byAssignment.set(id, a);
    }
    const code = r["code"];
    if (typeof code === "string" && (SUBADMIN_PERMISSIONS as readonly string[]).includes(code))
      a.permissions.push(code as (typeof SUBADMIN_PERMISSIONS)[number]);
  }

  const facts: PermissionFacts = {
    role: p.role,
    memberStatus: p.memberStatus,
    isFounder: effectiveFounder(p),
    adminDefaults: new Map(
      (defaults ?? []).filter((r) => "code" in r).map((r) => [String(r["code"]), r["enabled"] === 1]),
    ),
    adminOverrides: new Map(
      (overrides ?? []).filter((r) => "code" in r).map((r) => [String(r["code"]), r["effect"] as OverrideEffect]),
    ),
    subadmin: [...byAssignment.values()],
  };
  const adminPermissions = effectiveAdminPermissions(facts);
  const subadmin = effectiveSubadmin(facts);
  return {
    role: effectiveRole(p),
    isFounder: facts.isFounder,
    adminPermissions,
    subadmin,
    permissions: permissionNames(facts),
    isStaff: facts.isFounder || (p.role === "ADMIN" && p.memberStatus === "ACTIVE") || subadmin.length > 0,
  };
}
