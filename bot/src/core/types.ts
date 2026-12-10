// Contratos entre o bot e a API do site. O bot NUNCA decide regra de negócio: executa o que a API manda.
export type RoleKey = "COMMUNITY" | "CLAN" | "ADMINS" | `DIVISION:${number}` | `SUBADMIN:${number}`;

export type DiscordErrorCode =
  | "MISSING_PERMISSIONS"
  | "UNKNOWN_MEMBER"
  | "UNKNOWN_ROLE"
  | "UNKNOWN_CHANNEL"
  | "ROLE_HIERARCHY"
  | "RATE_LIMITED"
  | "NETWORK"
  | "CONFIG_MISSING"
  | "IDENTITY_UNRESOLVED"
  | "DISCORD_API"
  | "UNKNOWN";

export type JobKind =
  | "RECONCILE_MEMBER"
  | "SEND_MESSAGE"
  | "KICK_RECRUITMENT_GUEST"
  | "REGISTRATION_NOTICE"
  | "ADMIN_ROLE_NOTICE"
  | "SUBADMIN_ROLE_NOTICE"
  | "DIVISION_CREATE"
  | "DIVISION_DELETE";

export interface LeasedJob {
  id: number;
  kind: JobKind;
  leaseToken: string;
  attempt: number;
  payload: Record<string, unknown>;
  data: Record<string, unknown>;
}

/** IDs criados pelo bot para uma divisão (ficam no D1; o bot carrega ao iniciar e atualiza ao criar/apagar). */
export interface DivisionStructure {
  categoryId: string;
  chatChannelId: string;
  voiceChannelId: string;
  memberRoleId: string;
  subadminRoleId: string;
}

export type BotEvent =
  | { type: "ROLE_GAINED"; discordUserId: string; roleKey: string }
  | { type: "RECRUITMENT_STARTED"; discordUserId: string; hadCommunityRole: boolean }
  | { type: "MEMBER_LEFT"; discordUserId: string };

export type ApiResult<T> = { ok: true; value: T } | { ok: false; status: number; message?: string };

export class DiscordError extends Error {
  // Sem "parameter properties": o Node executa este arquivo com remoção de tipos (sem transformação).
  readonly code: DiscordErrorCode;
  constructor(code: DiscordErrorCode, message?: string) {
    super(message ?? code);
    this.code = code;
  }
}
