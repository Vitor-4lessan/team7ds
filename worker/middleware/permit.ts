import type { Context, MiddlewareHandler } from "hono";
import type { AdminPermission, PermissionName, SubadminPermission } from "../../shared/constants";
import type { AppEnv, AuthContext } from "../env";
import { timingSafeEqual } from "../lib/crypto";
import { ApiError } from "../lib/http-error";
import { hasAdmin, type Principal, scopeFor, type Scope } from "../lib/permissions";

export type PermitLevel = "public" | "session" | "staff" | "founder" | "bot";

/**
 * Requisito de uma rota de equipe: basta UMA das permissões listadas (Administrador, global) ou UMA das de Subadmin
 * (em qualquer divisão; o escopo exato por divisão é conferido no serviço). O Fundador sempre passa.
 */
export interface Requirement {
  admin?: readonly AdminPermission[];
  subadmin?: readonly SubadminPermission[];
}

export type PermitHandler = MiddlewareHandler<AppEnv> & { permitLevel: PermitLevel; permitRequires?: Requirement };

/**
 * Toda rota declara a permissão com `permit(...)`; rota sem declaração é barrada por um teste que percorre todas as
 * rotas registradas. Rota "staff" SEM requisito é recusada no teste (a menos que esteja na lista de exceções documentada).
 */
export function permit(level: PermitLevel, requires?: Requirement): PermitHandler {
  const handler: MiddlewareHandler<AppEnv> = async (c, next) => {
    switch (level) {
      case "public":
        break;
      case "session":
        requireAuth(c);
        break;
      case "staff": {
        const a = requireAuth(c);
        if (!a.isStaff) throw new ApiError("FORBIDDEN");
        if (!meetsRequirement(a, requires)) throw new ApiError("FORBIDDEN");
        break;
      }
      case "founder": {
        const a = requireAuth(c);
        if (!a.isFounder) throw new ApiError("FORBIDDEN");
        break;
      }
      case "bot": {
        const expected = c.env.BOT_API_KEY;
        const header = c.req.header("authorization") ?? "";
        const m = /^Bearer\s+(.+)$/i.exec(header);
        if (!expected || !m || !timingSafeEqual(m[1] ?? "", expected)) throw new ApiError("FORBIDDEN");
        break;
      }
    }
    await next();
  };
  return Object.assign(handler, { permitLevel: level, ...(requires ? { permitRequires: requires } : {}) });
}

export function meetsRequirement(a: AuthContext, req: Requirement | undefined): boolean {
  if (a.isFounder) return true;
  if (!req) return true;
  if (req.admin?.some((p) => a.adminPermissions.includes(p))) return true;
  if (req.subadmin?.some((p) => a.subadmin.some((s) => s.permissions.includes(p)))) return true;
  return false;
}

export function requireAuth(c: Context<AppEnv>): AuthContext {
  const a = c.get("auth");
  if (!a) throw new ApiError("UNAUTHENTICATED");
  return a;
}

/** Permissão fina de Administrador (o Fundador passa). `founder` só vale para o Fundador. */
export function requirePermission(c: Context<AppEnv>, name: PermissionName): AuthContext {
  const a = requireAuth(c);
  if (name === "founder" ? !a.isFounder : !hasAdmin(principal(a), name)) throw new ApiError("FORBIDDEN");
  return a;
}

export function principal(a: AuthContext): Principal {
  return { isFounder: a.isFounder, adminPermissions: a.adminPermissions, subadmin: a.subadmin };
}

/** Escopo (todas as divisões ou só algumas) de uma capacidade com versão de Administrador e de Subadmin. */
export function scopeOf(a: AuthContext, admin: AdminPermission | null, sub: SubadminPermission | null): Scope {
  return scopeFor(principal(a), admin, sub);
}
