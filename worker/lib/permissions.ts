// Motor de permissões: funções PURAS (sem banco), usadas pelo middleware e testadas isoladamente.
//
// Modelo (spec 3):
//  - Fundador: bypass integral (is_founder = 1 e membro ACTIVE).
//  - Administrador: padrão global (admin_permission_defaults) + exceção individual (ALLOW/DENY). Tudo começa DESLIGADO.
//  - Subadmin: designação por divisão (division_subadmins) + grants por pessoa/divisão. Tudo começa DESLIGADO.
//  - Conta que não é membro ACTIVE (inativa, banida, não membro) perde TODOS os poderes, sem apagar as configurações.
import {
  ADMIN_PERMISSIONS,
  type AdminPermission,
  type OverrideEffect,
  type PermissionName,
  type Role,
  SUBADMIN_PERMISSIONS,
  type SubadminPermission,
} from "../../shared/constants";

export interface PermissionFacts {
  role: string;
  memberStatus: string;
  isFounder: boolean;
  /** código -> ligado? (padrão global dos Administradores) */
  adminDefaults: ReadonlyMap<string, boolean>;
  /** código -> efeito da exceção individual */
  adminOverrides: ReadonlyMap<string, OverrideEffect>;
  /** designações ativas de Subadmin, com os grants ligados */
  subadmin: ReadonlyArray<SubadminAssignment>;
}

export interface SubadminAssignment {
  assignmentId: number;
  divisionId: number;
  divisionName: string;
  permissions: SubadminPermission[];
}

export const isAdminPermission = (v: string): v is AdminPermission =>
  (ADMIN_PERMISSIONS as readonly string[]).includes(v);
export const isSubadminPermission = (v: string): v is SubadminPermission =>
  (SUBADMIN_PERMISSIONS as readonly string[]).includes(v);

const isActive = (f: Pick<PermissionFacts, "memberStatus">) => f.memberStatus === "ACTIVE";

/** Cargo efetivo no site: só vale com membro ACTIVE; inativo/banido vira PLAYER sem apagar o cargo. */
export function effectiveRole(p: { role: string; memberStatus: string }): Role {
  return p.memberStatus === "ACTIVE" && p.role === "ADMIN" ? "ADMIN" : "PLAYER";
}

export function effectiveFounder(p: { isFounder: number | boolean; memberStatus: string }): boolean {
  return (p.isFounder === 1 || p.isFounder === true) && p.memberStatus === "ACTIVE";
}

/** Permissões efetivas do Administrador. O Fundador recebe todas, sem precisar ativá-las. */
export function effectiveAdminPermissions(f: PermissionFacts): AdminPermission[] {
  if (!isActive(f)) return [];
  if (f.isFounder) return [...ADMIN_PERMISSIONS];
  if (f.role !== "ADMIN") return [];
  return ADMIN_PERMISSIONS.filter((code) => {
    const override = f.adminOverrides.get(code);
    if (override === "ALLOW") return true;
    if (override === "DENY") return false;
    return f.adminDefaults.get(code) === true; // sem exceção: herda o padrão global (começa desligado)
  });
}

/** Designações de Subadmin que valem agora (conta ACTIVE). */
export function effectiveSubadmin(f: PermissionFacts): SubadminAssignment[] {
  if (!isActive(f)) return [];
  return f.subadmin.map((a) => ({ ...a, permissions: a.permissions.filter(isSubadminPermission) }));
}

export function permissionNames(f: PermissionFacts): PermissionName[] {
  const list: PermissionName[] = effectiveAdminPermissions(f);
  if (f.isFounder && isActive(f)) list.push("founder");
  return list;
}

/** Quem enxerga o quê: Fundador e Admin com a permissão veem tudo; Subadmin só as divisões em que tem o grant. */
export type Scope = { all: true } | { all: false; divisionIds: number[] };

export interface Principal {
  isFounder: boolean;
  adminPermissions: ReadonlyArray<AdminPermission>;
  subadmin: ReadonlyArray<SubadminAssignment>;
}

export function hasAdmin(p: Principal, perm: AdminPermission): boolean {
  return p.isFounder || p.adminPermissions.includes(perm);
}

export function hasSubadminIn(p: Principal, divisionId: number, perm: SubadminPermission): boolean {
  return p.subadmin.some((a) => a.divisionId === divisionId && a.permissions.includes(perm));
}

/** Escopo de uma capacidade que existe nas duas camadas (ex.: ver membros). */
export function scopeFor(p: Principal, admin: AdminPermission | null, sub: SubadminPermission | null): Scope {
  if (p.isFounder || (admin !== null && p.adminPermissions.includes(admin))) return { all: true };
  if (sub === null) return { all: false, divisionIds: [] };
  return {
    all: false,
    divisionIds: p.subadmin.filter((a) => a.permissions.includes(sub)).map((a) => a.divisionId),
  };
}

export const scopeIsEmpty = (s: Scope) => !s.all && s.divisionIds.length === 0;
export const scopeIncludes = (s: Scope, divisionId: number | null) =>
  s.all || (divisionId !== null && s.divisionIds.includes(divisionId));

/** Existe algum poder administrativo? (decide se a pessoa é "equipe" para a sessão curta e o menu). */
export function isStaffPrincipal(p: Principal): boolean {
  return p.isFounder || p.adminPermissions.length > 0 || p.subadmin.length > 0;
}
