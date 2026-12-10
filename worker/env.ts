import type { AdminPermission, PermissionName, Role } from "../shared/constants";
import type { SubadminAssignment } from "./lib/permissions";
import type { players } from "./db/schema";

export interface Bindings {
  DB: D1Database;
  /** Segredo do servidor; nunca vai ao banco. */
  PEPPER: string;
  /** Endereço do aplicativo da Web do Apps Script (segredo). Ausente = planilha não configurada. */
  SHEETS_WEBAPP_URL?: string;
  SHEETS_HMAC_SECRET?: string;
  BOT_API_KEY?: string;
  /** Notificações push (VAPID). Ausentes = push desligado (o site funciona igual). */
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
}

export type PlayerRow = typeof players.$inferSelect;

export interface AuthContext {
  player: PlayerRow;
  sessionHash: string;
  /** Cargo efetivo: `role` só vale com membro ACTIVE. */
  role: Role;
  isFounder: boolean;
  /** Fundador, Administrador ativo ou Subadmin ativo (decide a sessão curta e o menu de gestão). */
  isStaff: boolean;
  /** Permissões efetivas de Administrador (o Fundador recebe todas) + a marca `founder`. */
  permissions: PermissionName[];
  adminPermissions: AdminPermission[];
  /** Designações de Subadmin ativas, cada uma com os grants ligados daquela divisão. */
  subadmin: SubadminAssignment[];
}

export interface Variables {
  requestId: string;
  auth: AuthContext | null;
  errorCode?: string;
}

export type AppEnv = { Bindings: Bindings; Variables: Variables };
