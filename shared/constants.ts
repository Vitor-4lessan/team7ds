// Códigos e limites compartilhados entre o site e a API.
// Nomes técnicos em inglês; os textos em português ficam no front-end (fase futura).

export const APPLICATION_STATUSES = ["PENDING", "APPROVED", "REJECTED"] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const ATTEMPT_STATES = ["CHOOSE_PLATFORM", "QUEUED", "ASSIGNED", "APPROVED", "REJECTED", "ABSENT"] as const;
export type AttemptState = (typeof ATTEMPT_STATES)[number];
export const ACTIVE_ATTEMPT_STATES = ["CHOOSE_PLATFORM", "QUEUED", "ASSIGNED"] as const;

export const MEMBER_STATUSES = ["NOT_MEMBER", "ACTIVE", "INACTIVE", "BANNED"] as const;
export type MemberStatus = (typeof MEMBER_STATUSES)[number];

export const INTEGRATION_STATUSES = ["NOT_APPLICABLE", "PENDING", "CONFIRMED"] as const;
export type IntegrationStatus = (typeof INTEGRATION_STATUSES)[number];

export const SLOT_STATES = ["AVAILABLE", "OCCUPIED", "WAITING_RELEASE"] as const;
export type SlotState = (typeof SLOT_STATES)[number];

export const SHEET_STATUSES = ["SYNCED", "PENDING", "FAILED", "NOT_CONFIGURED"] as const;
export type SheetStatus = (typeof SHEET_STATUSES)[number];

/** Nível de autorização NO SITE (não é cargo do Discord). Subadmin é designação por divisão, nunca um role. */
export const ROLES = ["PLAYER", "ADMIN"] as const;
export type Role = (typeof ROLES)[number];

export const GAME_PLATFORMS = ["PC", "MOBILE", "BOTH"] as const;
export type GamePlatform = (typeof GAME_PLATFORMS)[number];

export const COMM_PLATFORMS = ["WHATSAPP", "DISCORD", "BOTH"] as const;
export type CommPlatform = (typeof COMM_PLATFORMS)[number];

/** Plataforma de teste: uma só, nunca "BOTH". */
export const EVAL_PLATFORMS = ["WHATSAPP", "DISCORD"] as const;
export type EvalPlatform = (typeof EVAL_PLATFORMS)[number];

export const PLAYER_FILTERS = ["PENDING_APPLICATION", "AWAITING_RESULT", "QUEUED", "ALL"] as const;
export type PlayerFilter = (typeof PLAYER_FILTERS)[number];

export const EVENT_SCOPES = ["APPLICATION", "EVALUATION", "MEMBER", "SYSTEM"] as const;
export type EventScope = (typeof EVENT_SCOPES)[number];

export const EVENT_TYPES = [
  "APPLICATION_RECEIVED",
  "APPLICATION_APPROVED",
  "APPLICATION_REJECTED",
  "APPLICATION_REOPENED",
  "RECRUITMENT_OPENED",
  "RECRUITMENT_PAUSED",
  "PLATFORM_CHOSEN",
  "QUEUED",
  "SLOT_ASSIGNED",
  "RESULT_APPROVED",
  "RESULT_REJECTED",
  "RESULT_ABSENT",
  "ATTEMPT_AUTHORIZED",
  "DISCORD_JOINED_MARKED",
  "SLOT_WAITING_RELEASE",
  "SLOT_RELEASED",
  "MEMBER_CREATED",
  "INTEGRATION_CONFIRMED",
  "MEMBER_STATUS_CHANGED",
  "ROLE_CHANGED",
  "DIVISION_CHANGED",
  "SETTINGS_CHANGED",
  "WELCOME_RESULT",
  "SHEET_FAILED",
  "SHEET_RECOVERED",
  "PERMISSION_GRANTED",
  "PERMISSION_REVOKED",
  "PERMISSION_DEFAULT_CHANGED",
  "SUBADMIN_ASSIGNED",
  "SUBADMIN_REMOVED",
  "SUBADMIN_PERMISSION_CHANGED",
  "FLAGS_CHANGED",
  "BAN_REQUESTED",
  "BAN_APPROVED",
  "BAN_REJECTED",
  "TRANSFER_REQUESTED",
  "DIVISION_WAITLISTED",
  "DIVISION_ALLOCATED",
  "DIVISION_DEACTIVATED",
  "DIVISION_LEADERSHIP_REVIEW_DUE",
  "DIVISION_LEADERSHIP_REVIEW_REARMED",
  "DISCORD_LINKED",
  "DISCORD_UNLINKED",
  "CONTACT_ADDED",
  "DISCORD_CHANGED",
  "DISCORD_SYNC_QUEUED",
  "DISCORD_SYNC_SUCCEEDED",
  "DISCORD_SYNC_FAILED",
  "DISCORD_JOB_DEAD",
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

/** Escopo e visibilidade ao jogador de cada tipo de evento (arquitetura do back-end, 6.6). */
export const EVENT_META: Record<EventType, { scope: EventScope; playerVisible: boolean }> = {
  APPLICATION_RECEIVED: { scope: "APPLICATION", playerVisible: true },
  APPLICATION_APPROVED: { scope: "APPLICATION", playerVisible: true },
  APPLICATION_REJECTED: { scope: "APPLICATION", playerVisible: true },
  APPLICATION_REOPENED: { scope: "APPLICATION", playerVisible: true },
  RECRUITMENT_OPENED: { scope: "APPLICATION", playerVisible: false },
  RECRUITMENT_PAUSED: { scope: "APPLICATION", playerVisible: false },
  PLATFORM_CHOSEN: { scope: "EVALUATION", playerVisible: true },
  QUEUED: { scope: "EVALUATION", playerVisible: true },
  SLOT_ASSIGNED: { scope: "EVALUATION", playerVisible: true },
  RESULT_APPROVED: { scope: "EVALUATION", playerVisible: true },
  RESULT_REJECTED: { scope: "EVALUATION", playerVisible: true },
  RESULT_ABSENT: { scope: "EVALUATION", playerVisible: true },
  ATTEMPT_AUTHORIZED: { scope: "EVALUATION", playerVisible: true },
  DISCORD_JOINED_MARKED: { scope: "EVALUATION", playerVisible: false },
  SLOT_WAITING_RELEASE: { scope: "EVALUATION", playerVisible: false },
  SLOT_RELEASED: { scope: "EVALUATION", playerVisible: false },
  MEMBER_CREATED: { scope: "MEMBER", playerVisible: true },
  INTEGRATION_CONFIRMED: { scope: "MEMBER", playerVisible: true },
  MEMBER_STATUS_CHANGED: { scope: "MEMBER", playerVisible: true },
  ROLE_CHANGED: { scope: "MEMBER", playerVisible: true },
  DIVISION_CHANGED: { scope: "MEMBER", playerVisible: true },
  SETTINGS_CHANGED: { scope: "SYSTEM", playerVisible: false },
  WELCOME_RESULT: { scope: "SYSTEM", playerVisible: false },
  SHEET_FAILED: { scope: "SYSTEM", playerVisible: false },
  SHEET_RECOVERED: { scope: "SYSTEM", playerVisible: false },
  PERMISSION_GRANTED: { scope: "SYSTEM", playerVisible: false },
  PERMISSION_REVOKED: { scope: "SYSTEM", playerVisible: false },
  PERMISSION_DEFAULT_CHANGED: { scope: "SYSTEM", playerVisible: false },
  SUBADMIN_ASSIGNED: { scope: "MEMBER", playerVisible: true },
  SUBADMIN_REMOVED: { scope: "MEMBER", playerVisible: true },
  SUBADMIN_PERMISSION_CHANGED: { scope: "MEMBER", playerVisible: false },
  FLAGS_CHANGED: { scope: "MEMBER", playerVisible: false },
  BAN_REQUESTED: { scope: "MEMBER", playerVisible: false },
  BAN_APPROVED: { scope: "MEMBER", playerVisible: false },
  BAN_REJECTED: { scope: "MEMBER", playerVisible: false },
  TRANSFER_REQUESTED: { scope: "MEMBER", playerVisible: false },
  DIVISION_WAITLISTED: { scope: "MEMBER", playerVisible: true },
  DIVISION_ALLOCATED: { scope: "MEMBER", playerVisible: true },
  DIVISION_DEACTIVATED: { scope: "SYSTEM", playerVisible: false },
  DIVISION_LEADERSHIP_REVIEW_DUE: { scope: "SYSTEM", playerVisible: false },
  DIVISION_LEADERSHIP_REVIEW_REARMED: { scope: "SYSTEM", playerVisible: false },
  DISCORD_LINKED: { scope: "MEMBER", playerVisible: true },
  DISCORD_UNLINKED: { scope: "MEMBER", playerVisible: true },
  CONTACT_ADDED: { scope: "MEMBER", playerVisible: true },
  DISCORD_CHANGED: { scope: "MEMBER", playerVisible: true },
  DISCORD_SYNC_QUEUED: { scope: "SYSTEM", playerVisible: false },
  DISCORD_SYNC_SUCCEEDED: { scope: "SYSTEM", playerVisible: false },
  DISCORD_SYNC_FAILED: { scope: "SYSTEM", playerVisible: false },
  DISCORD_JOB_DEAD: { scope: "SYSTEM", playerVisible: false },
};

// ---------------------------------------------------------------------------
// Permissões (catálogo fechado). Tudo começa DESLIGADO; só o Fundador concede.
// ---------------------------------------------------------------------------

/** Permissões do Administrador: padrão global + exceção individual (INHERIT / ALLOW / DENY). */
export const ADMIN_PERMISSIONS = [
  "viewDashboard",
  "viewApplications",
  "decideApplications",
  "viewEvaluations",
  "registerEvaluationResults",
  "authorizeRetakes",
  "manageRecruitmentSlots",
  "toggleRecruitment",
  "viewMembers",
  "changeMemberStatus",
  "manageMemberFlags",
  "assignMembersToDivisions",
  "reviewBanRequests",
  "viewMemberHistory",
  "viewGlobalHistory",
  "viewDivisionManagement",
  "manageDivisionCapacity",
  "manageDivisionActivation",
  "manageIntegrations",
  "retryDiscordJobs",
  "viewDiscordStatus",
  "viewSheetStatus",
  "retrySheetSync",
  "viewNotifications",
  "resolveNotifications",
] as const;
export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number];

/** Permissões do Subadmin: concedidas por pessoa E por divisão. */
export const SUBADMIN_PERMISSIONS = [
  "viewDivisionMembers",
  "viewDivisionMemberDetails",
  "changeDivisionMemberStatus",
  "manageDivisionMemberFlags",
  "requestMemberBan",
  "viewDivisionMemberHistory",
  "viewOwnDivisionHistory",
  "requestMemberTransfer",
  "resolveDivisionNotifications",
] as const;
export type SubadminPermission = (typeof SUBADMIN_PERMISSIONS)[number];

/** `founder` é a marca do Fundador (acesso integral e telas exclusivas); nunca é uma permissão concedível. */
export const PERMISSIONS = [...ADMIN_PERMISSIONS, "founder"] as const;
export type PermissionName = (typeof PERMISSIONS)[number];

export const OVERRIDE_EFFECTS = ["ALLOW", "DENY"] as const;
export type OverrideEffect = (typeof OVERRIDE_EFFECTS)[number];
/** Estado mostrado ao Fundador na tela de permissões (INHERIT = sem exceção). */
export const OVERRIDE_CHOICES = ["INHERIT", "ALLOW", "DENY"] as const;
export type OverrideChoice = (typeof OVERRIDE_CHOICES)[number];

/** Permissões que pedem confirmação extra do Fundador ao serem concedidas. */
export const CRITICAL_ADMIN_PERMISSIONS: readonly AdminPermission[] = [
  "reviewBanRequests",
  "changeMemberStatus",
  "assignMembersToDivisions",
  "manageDivisionActivation",
  "manageIntegrations",
];

// ---------------------------------------------------------------------------
// Novos estados (nunca misturar: memberStatus, applicationStatus, attempt.state, fila, flags e cargos são coisas diferentes)
// ---------------------------------------------------------------------------

export const MEMBER_FLAGS = ["inGameClan", "whatsappJoined", "discordJoined", "gameTagApplied"] as const;
export type MemberFlag = (typeof MEMBER_FLAGS)[number];

export const BAN_REQUEST_STATUSES = ["PENDING", "APPROVED", "REJECTED", "CANCELLED"] as const;
export type BanRequestStatus = (typeof BAN_REQUEST_STATUSES)[number];

export const WAITLIST_REASONS = ["NEW_APPROVAL", "REASSIGNMENT"] as const;
export type WaitlistReason = (typeof WAITLIST_REASONS)[number];
export const WAITLIST_STATES = ["WAITING", "ASSIGNED", "CANCELLED"] as const;
export type WaitlistState = (typeof WAITLIST_STATES)[number];

export const LEADERSHIP_REVIEW_STATES = ["IDLE", "DUE", "DONE"] as const;
export type LeadershipReviewState = (typeof LEADERSHIP_REVIEW_STATES)[number];

export const DISCORD_SYNC_STATUSES = ["NOT_LINKED", "PENDING", "SYNCED", "FAILED", "UNLINK_PENDING"] as const;
export type DiscordSyncStatus = (typeof DISCORD_SYNC_STATUSES)[number];

export const DISCORD_JOB_KINDS = [
  "RECONCILE_MEMBER",
  "SEND_MESSAGE",
  "KICK_RECRUITMENT_GUEST",
  "REGISTRATION_NOTICE",
  "ADMIN_ROLE_NOTICE",
  "SUBADMIN_ROLE_NOTICE",
  "DIVISION_CREATE",
  "DIVISION_DELETE",
] as const;
export type DiscordJobKind = (typeof DISCORD_JOB_KINDS)[number];

export const DISCORD_JOB_STATUSES = ["PENDING", "PROCESSING", "SENT", "FAILED", "DEAD"] as const;
export type DiscordJobStatus = (typeof DISCORD_JOB_STATUSES)[number];

/** Modelos de mensagem automática (o texto fica no bot; o D1 guarda só o modelo). */
export const MESSAGE_TEMPLATES = [
  "SERVER_WELCOME",
  "CLAN_WELCOME",
  "CLAN_WELCOME_2",
  "DIVISION_WELCOME",
  "SUBADMIN_CHAT_NOTICE",
] as const;
export type MessageTemplate = (typeof MESSAGE_TEMPLATES)[number];

/** Códigos de erro que o bot pode informar (nunca texto livre). */
export const DISCORD_ERROR_CODES = [
  "MISSING_PERMISSIONS",
  "UNKNOWN_MEMBER",
  "UNKNOWN_ROLE",
  "UNKNOWN_CHANNEL",
  "ROLE_HIERARCHY",
  "RATE_LIMITED",
  "NETWORK",
  "CONFIG_MISSING",
  "IDENTITY_UNRESOLVED",
  "DISCORD_API",
  "UNKNOWN",
] as const;
export type DiscordErrorCode = (typeof DISCORD_ERROR_CODES)[number];
/** Erros que não adianta repetir: a tarefa vai para DEAD e avisa a equipe. */
export const PERMANENT_DISCORD_ERRORS: readonly DiscordErrorCode[] = [
  "MISSING_PERMISSIONS",
  "UNKNOWN_ROLE",
  "UNKNOWN_CHANNEL",
  "ROLE_HIERARCHY",
  "CONFIG_MISSING",
];

export const NOTIFICATION_TYPES = [
  "APPLICATION_RECEIVED",
  "APPLICATION_AWAITING_DECISION",
  "EVALUATION_AWAITING_RESULT",
  "SLOT_WAITING_RELEASE",
  "APPROVED_WITHOUT_DIVISION",
  "DIVISION_WITHOUT_LEADER",
  "DIVISION_LEADERSHIP_REVIEW_DUE",
  "BAN_REQUESTED",
  "TRANSFER_REQUESTED",
  "DISCORD_JOB_FAILED",
  "SHEET_SYNC_FAILED",
  "DISCORD_IDENTITY_PENDING",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const NOTIFICATION_TABS = ["PENDING", "READ", "RESOLVED"] as const;
export type NotificationTab = (typeof NOTIFICATION_TABS)[number];

/** Alfabeto do código de vínculo: sem I, O, 0, 1 (não se confundem na digitação). */
export const LINK_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Regras de divisão (spec 4.3 e 5). */
export const DIVISION_RULES = {
  maxLeaders: 2,
  leadershipReviewEntries: 15,
  leadershipReviewWindowDays: 7,
} as const;

/** Grupos de campos do cadastro que o Fundador pode liberar ao Administrador. */
export const ADMIN_FIELDS = ["name", "age", "discord", "whatsapp"] as const;
export type AdminField = (typeof ADMIN_FIELDS)[number];

export const OUTBOX_STATUSES = ["PENDING", "SENT", "FAILED"] as const;
export type OutboxStatus = (typeof OUTBOX_STATUSES)[number];

// ---------------------------------------------------------------------------
// Limites e formatos
// ---------------------------------------------------------------------------

/** UID global do Blood Strike: 8 a 12 dígitos, como texto (confirmado pelo Fundador; arquitetura do back-end, seção 10). */
export const UID_REGEX = /^[0-9]{8,12}$/;

export const LIMITS = {
  passwordMin: 8,
  passwordMax: 128,
  ageMin: 16,
  ageMax: 99,
  nameMin: 2,
  nameMax: 60,
  nickMin: 3,
  nickMax: 12,
  discordMin: 2,
  discordMax: 32,
  whatsappNameMin: 2,
  whatsappNameMax: 60,
  whatsappNumberMin: 10,
  whatsappNumberMax: 15,
  noteMax: 500,
  slotNameMin: 2,
  slotNameMax: 40,
  divisionNameMin: 2,
  divisionNameMax: 40,
  divisionCapacityMin: 1,
  divisionCapacityMax: 100,
  divisionCapacityDefault: 30,
  pageDefault: 25,
  pageMax: 50,
  moveMax: 80, // o D1 aceita no máximo 100 parâmetros por consulta
  banReasonMin: 5,
  banReasonMax: 500,
  linkCodeLength: 8,
  linkCodeTtlMs: 10 * 60 * 1000,
  linkCodeMaxPerHour: 5,
  linkCodeMaxWrongPerHour: 10,
  botJobBatch: 10,
  botLeaseMs: 2 * 60 * 1000,
  notificationPageMax: 50,
  bodyMaxBytes: 16 * 1024,
  bodyReadTimeoutMs: 10_000, // 10 s — protege contra corpo enviado lentamente
} as const;

/** Domínios aceitos para links de convite e links oficiais. */
export const ALLOWED_LINK_HOSTS = ["chat.whatsapp.com", "discord.gg", "discord.com"] as const;

export const KDF_ITERATIONS = 600_000;
export const KDF_SALT_PREFIX = "team7ds:v1:";
export const KEY_LENGTH_CHARS = 43; // 32 bytes em base64url, sem preenchimento

export const SLOTS_PER_PLATFORM = 5;
