// Matriz "evento -> quem recebe" (spec 8.4). Pura: só descreve; o SQL do destinatário é montado em service.ts.
import type { AdminPermission, NotificationType, SubadminPermission } from "../../../shared/constants";

export interface RecipientRule {
  /** O Fundador (ativo) recebe sempre. */
  founder: true;
  /** Administrador ativo recebe quando esta permissão estiver efetivamente ligada para ele (exceção > padrão). */
  admin: AdminPermission | null;
  /** Subadmin da divisão do aviso, com este grant ligado (só se o aviso tiver divisão). */
  subadmin: SubadminPermission | null;
}

export const NOTIFICATION_RULES: Record<NotificationType, RecipientRule> = {
  APPLICATION_RECEIVED: { founder: true, admin: "decideApplications", subadmin: null },
  APPLICATION_AWAITING_DECISION: { founder: true, admin: "decideApplications", subadmin: null },
  EVALUATION_AWAITING_RESULT: { founder: true, admin: "registerEvaluationResults", subadmin: null },
  SLOT_WAITING_RELEASE: { founder: true, admin: "manageRecruitmentSlots", subadmin: null },
  APPROVED_WITHOUT_DIVISION: { founder: true, admin: "assignMembersToDivisions", subadmin: null },
  DIVISION_WITHOUT_LEADER: { founder: true, admin: "viewDivisionManagement", subadmin: null },
  DIVISION_LEADERSHIP_REVIEW_DUE: {
    founder: true,
    admin: "viewDivisionManagement",
    subadmin: "resolveDivisionNotifications",
  },
  BAN_REQUESTED: { founder: true, admin: "reviewBanRequests", subadmin: null },
  TRANSFER_REQUESTED: { founder: true, admin: "assignMembersToDivisions", subadmin: null },
  DISCORD_JOB_FAILED: { founder: true, admin: "viewDiscordStatus", subadmin: null },
  SHEET_SYNC_FAILED: { founder: true, admin: "viewSheetStatus", subadmin: null },
  DISCORD_IDENTITY_PENDING: { founder: true, admin: "viewDiscordStatus", subadmin: null },
};

/** Quem pode RESOLVER (não basta receber): Administrador precisa de resolveNotifications; Subadmin, do grant da divisão. */
export const RESOLVE_ADMIN_PERMISSION: AdminPermission = "resolveNotifications";
export const VIEW_ADMIN_PERMISSION: AdminPermission = "viewNotifications";
export const RESOLVE_SUBADMIN_PERMISSION: SubadminPermission = "resolveDivisionNotifications";

/** Caminho interno de destino: sempre começa com uma barra e nunca é um endereço externo. */
export function safeTargetPath(path: string): string {
  if (!path.startsWith("/") || path.startsWith("//") || /[\s\\]/.test(path))
    throw new Error("caminho de destino inválido");
  return path;
}
