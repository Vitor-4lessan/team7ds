import { sql } from "drizzle-orm";
import { check, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

// Datas: inteiros (milissegundos UTC). O código público 7DS-C0001 não é coluna.

export const players = sqliteTable(
  "players",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    uid: text("uid").notNull(),
    nick: text("nick").notNull(),
    name: text("name").notNull(),
    age: integer("age").notNull(),
    gamePlatform: text("game_platform").notNull(),
    commPlatform: text("comm_platform").notNull(),
    discordDisplay: text("discord_display"),
    discordUsername: text("discord_username"),
    whatsappName: text("whatsapp_name"),
    whatsappNumber: text("whatsapp_number"),
    authSalt: text("auth_salt").notNull(),
    authHash: text("auth_hash").notNull(),
    role: text("role").notNull().default("PLAYER"),
    isFounder: integer("is_founder").notNull().default(0),
    applicationStatus: text("application_status").notNull().default("PENDING"),
    applicationDecidedAt: integer("application_decided_at"),
    applicationDecidedBy: integer("application_decided_by"),
    memberStatus: text("member_status").notNull().default("NOT_MEMBER"),
    memberSince: integer("member_since"),
    integrationStatus: text("integration_status").notNull().default("NOT_APPLICABLE"),
    divisionId: integer("division_id").references(() => divisions.id, { onDelete: "restrict" }),
    noticesSeenAt: integer("notices_seen_at").notNull().default(0),
    createdAt: integer("created_at").notNull(),
    inGameClan: integer("in_game_clan").notNull().default(0),
    whatsappJoined: integer("whatsapp_joined").notNull().default(0),
    discordJoined: integer("discord_joined").notNull().default(0),
    gameTagApplied: integer("game_tag_applied").notNull().default(0),
    discordUserId: text("discord_user_id"),
    discordLinkedAt: integer("discord_linked_at"),
    discordSyncStatus: text("discord_sync_status").notNull().default("NOT_LINKED"),
    discordSyncedAt: integer("discord_synced_at"),
  },
  (t) => [
    uniqueIndex("players_uid_unique").on(t.uid),
    uniqueIndex("players_one_founder")
      .on(t.isFounder)
      .where(sql`${t.isFounder} = 1`),
    uniqueIndex("players_discord_user_unique")
      .on(t.discordUserId)
      .where(sql`${t.discordUserId} IS NOT NULL`),
    index("players_application_idx").on(t.applicationStatus, t.createdAt),
    index("players_member_status_idx").on(t.memberStatus),
    index("players_division_idx").on(t.divisionId),
    check("players_game_platform_ck", sql`${t.gamePlatform} IN ('PC','MOBILE','BOTH')`),
    check("players_comm_platform_ck", sql`${t.commPlatform} IN ('WHATSAPP','DISCORD','BOTH')`),
    check("players_role_ck", sql`${t.role} IN ('PLAYER','ADMIN')`),
    check("players_application_ck", sql`${t.applicationStatus} IN ('PENDING','APPROVED','REJECTED')`),
    check("players_member_ck", sql`${t.memberStatus} IN ('NOT_MEMBER','ACTIVE','INACTIVE','BANNED')`),
    check("players_integration_ck", sql`${t.integrationStatus} IN ('NOT_APPLICABLE','PENDING','CONFIRMED')`),
    check("players_founder_ck", sql`${t.isFounder} IN (0,1) AND (${t.isFounder} = 0 OR ${t.role} = 'ADMIN')`),
  ],
);

export const divisions = sqliteTable(
  "divisions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    capacity: integer("capacity").notNull().default(30),
    active: integer("active").notNull().default(1),
    autoAllocationEnabled: integer("auto_allocation_enabled").notNull().default(0),
    autoAllocationOrder: integer("auto_allocation_order").notNull().default(0),
    leadershipReviewTriggeredAt: integer("leadership_review_triggered_at"),
    leadershipReviewState: text("leadership_review_state").notNull().default("IDLE"),
    leadershipReviewBaselineAt: integer("leadership_review_baseline_at").notNull().default(0),
  },
  (t) => [
    uniqueIndex("divisions_name_unique").on(sql`lower(${t.name})`),
    check("divisions_capacity_ck", sql`${t.capacity} BETWEEN 1 AND 100`),
    check("divisions_active_ck", sql`${t.active} IN (0,1)`),
  ],
);

export const slots = sqliteTable(
  "slots",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    kind: text("kind").notNull(),
    position: integer("position").notNull(),
    name: text("name").notNull(),
    inviteUrl: text("invite_url"),
    sortOrder: integer("sort_order").notNull(),
    enabled: integer("enabled").notNull().default(1),
    state: text("state").notNull().default("AVAILABLE"),
  },
  (t) => [
    uniqueIndex("slots_kind_position_unique").on(t.kind, t.position),
    check("slots_kind_ck", sql`${t.kind} IN ('WHATSAPP','DISCORD')`),
    check("slots_position_ck", sql`${t.position} BETWEEN 1 AND 5`),
    check("slots_state_ck", sql`${t.state} IN ('AVAILABLE','OCCUPIED','WAITING_RELEASE')`),
    check("slots_enabled_ck", sql`${t.enabled} IN (0,1)`),
  ],
);

export const attempts = sqliteTable(
  "attempts",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    playerId: integer("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    platform: text("platform"),
    state: text("state").notNull(),
    slotId: integer("slot_id").references(() => slots.id, { onDelete: "restrict" }),
    queuedAt: integer("queued_at"),
    assignedAt: integer("assigned_at"),
    joinedMarkedAt: integer("joined_marked_at"),
    resultAt: integer("result_at"),
    resultBy: integer("result_by"),
  },
  (t) => [
    uniqueIndex("attempts_player_number_unique").on(t.playerId, t.number),
    // Uma tentativa ativa por jogador.
    uniqueIndex("attempts_one_active_per_player")
      .on(t.playerId)
      .where(sql`${t.state} IN ('CHOOSE_PLATFORM','QUEUED','ASSIGNED')`),
    // Uma pessoa por vaga.
    uniqueIndex("attempts_one_assigned_per_slot")
      .on(t.slotId)
      .where(sql`${t.state} = 'ASSIGNED'`),
    index("attempts_queue_idx").on(t.platform, t.state, t.queuedAt),
    check(
      "attempts_state_ck",
      sql`${t.state} IN ('CHOOSE_PLATFORM','QUEUED','ASSIGNED','APPROVED','REJECTED','ABSENT')`,
    ),
    check("attempts_platform_ck", sql`${t.platform} IS NULL OR ${t.platform} IN ('WHATSAPP','DISCORD')`),
  ],
);

export const settings = sqliteTable(
  "settings",
  {
    id: integer("id").primaryKey(),
    recruitmentOpen: integer("recruitment_open").notNull().default(0),
    autoAllocationEnabled: integer("auto_allocation_enabled").notNull().default(1),
    discordSyncEnabled: integer("discord_sync_enabled").notNull().default(1),
    msgServerWelcomeEnabled: integer("msg_server_welcome_enabled").notNull().default(1),
    msgClanWelcomeEnabled: integer("msg_clan_welcome_enabled").notNull().default(1),
    msgDivisionWelcomeEnabled: integer("msg_division_welcome_enabled").notNull().default(1),
    msgAdminNoticeEnabled: integer("msg_admin_notice_enabled").notNull().default(1),
    msgSubadminNoticeEnabled: integer("msg_subadmin_notice_enabled").notNull().default(1),
    registrationNoticeEnabled: integer("registration_notice_enabled").notNull().default(1),
    techLogEnabled: integer("tech_log_enabled").notNull().default(1),
    whatsappEnabled: integer("whatsapp_enabled").notNull().default(1),
    discordEnabled: integer("discord_enabled").notNull().default(1),
    discordInviteUrl: text("discord_invite_url").notNull(),
    whatsappCommunityUrl: text("whatsapp_community_url").notNull(),
    welcomeEnabled: integer("welcome_enabled").notNull().default(0),
    welcomeChannelId: text("welcome_channel_id"),
    welcomeText: text("welcome_text"),
    welcomeLastResult: text("welcome_last_result"),
    welcomeLastAt: integer("welcome_last_at"),
    adminVisibleFields: text("admin_visible_fields").notNull().default("[]"),
    sheetLastOkAt: integer("sheet_last_ok_at"),
    updatedAt: integer("updated_at"),
    updatedBy: integer("updated_by"),
  },
  (t) => [
    check("settings_single_row_ck", sql`${t.id} = 1`),
    check(
      "settings_welcome_result_ck",
      sql`${t.welcomeLastResult} IS NULL OR ${t.welcomeLastResult} IN ('SENT','FAILED')`,
    ),
  ],
);

export const events = sqliteTable(
  "events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    at: integer("at").notNull(),
    type: text("type").notNull(),
    scope: text("scope").notNull(),
    actorId: integer("actor_id").references(() => players.id, { onDelete: "set null" }),
    playerId: integer("player_id").references(() => players.id, { onDelete: "set null" }),
    subjectCode: text("subject_code"),
    playerVisible: integer("player_visible").notNull().default(0),
    detail: text("detail"),
    note: text("note"),
    divisionId: integer("division_id"),
  },
  (t) => [
    index("events_division_idx").on(t.divisionId, t.id),
    index("events_player_idx").on(t.playerId, t.id),
    index("events_scope_idx").on(t.scope, t.id),
    index("events_type_division_at_idx").on(t.type, t.divisionId, t.at),
    check("events_scope_ck", sql`${t.scope} IN ('APPLICATION','EVALUATION','MEMBER','SYSTEM')`),
  ],
);

export const outbox = sqliteTable(
  "outbox",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    kind: text("kind").notNull(),
    ref: text("ref").notNull(),
    dedupeKey: text("dedupe_key").notNull(),
    status: text("status").notNull().default("PENDING"),
    tries: integer("tries").notNull().default(0),
    nextTryAt: integer("next_try_at").notNull(),
    lastError: text("last_error"),
    sentAt: integer("sent_at"),
  },
  (t) => [
    uniqueIndex("outbox_pending_dedupe")
      .on(t.dedupeKey)
      .where(sql`${t.status} = 'PENDING'`),
    index("outbox_due_idx").on(t.status, t.nextTryAt),
    check("outbox_kind_ck", sql`${t.kind} IN ('ROW','EVENT')`),
    check("outbox_status_ck", sql`${t.status} IN ('PENDING','SENT','FAILED')`),
  ],
);

export const sessions = sqliteTable(
  "sessions",
  {
    idHash: text("id_hash").primaryKey(),
    playerId: integer("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    createdAt: integer("created_at").notNull(),
    lastSeenAt: integer("last_seen_at").notNull(),
  },
  (t) => [index("sessions_player_idx").on(t.playerId)],
);

export const throttle = sqliteTable("throttle", {
  key: text("key").primaryKey(),
  fails: integer("fails").notNull().default(0),
  windowStart: integer("window_start").notNull(),
  lockedUntil: integer("locked_until").notNull().default(0),
});

/** Tabela de guarda: sempre vazia (gatilho apaga a linha logo após a inserção). */
export const guard = sqliteTable(
  "guard",
  {
    ok: integer("ok").notNull(),
  },
  (t) => [check("guard_ok_ck", sql`${t.ok} = 1`)],
);

// ---------------------------------------------------------------------------
// Tabelas da migração 0002 (papéis, permissões, Discord, notificações, espera de divisão, banimento)
// ---------------------------------------------------------------------------

export const adminPermissionDefaults = sqliteTable("admin_permission_defaults", {
  permissionCode: text("permission_code").primaryKey(),
  enabled: integer("enabled").notNull().default(0),
  updatedBy: integer("updated_by").references(() => players.id, { onDelete: "set null" }),
  updatedAt: integer("updated_at"),
});

export const adminPermissionOverrides = sqliteTable(
  "admin_permission_overrides",
  {
    playerId: integer("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    permissionCode: text("permission_code").notNull(),
    effect: text("effect").notNull(),
    grantedBy: integer("granted_by").references(() => players.id, { onDelete: "set null" }),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.playerId, t.permissionCode] })],
);

export const divisionSubadmins = sqliteTable(
  "division_subadmins",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    divisionId: integer("division_id")
      .notNull()
      .references(() => divisions.id, { onDelete: "restrict" }),
    playerId: integer("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    assignedBy: integer("assigned_by").references(() => players.id, { onDelete: "set null" }),
    assignedAt: integer("assigned_at").notNull(),
    active: integer("active").notNull().default(1),
    removedAt: integer("removed_at"),
    removedBy: integer("removed_by"),
  },
  (t) => [
    uniqueIndex("division_subadmins_unique").on(t.divisionId, t.playerId),
    index("division_subadmins_player_idx").on(t.playerId, t.active),
  ],
);

export const divisionSubadminPermissionGrants = sqliteTable(
  "division_subadmin_permission_grants",
  {
    divisionSubadminId: integer("division_subadmin_id")
      .notNull()
      .references(() => divisionSubadmins.id, { onDelete: "cascade" }),
    permissionCode: text("permission_code").notNull(),
    enabled: integer("enabled").notNull().default(0),
    grantedBy: integer("granted_by").references(() => players.id, { onDelete: "set null" }),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.divisionSubadminId, t.permissionCode] })],
);

export const discordLinkCodes = sqliteTable("discord_link_codes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  playerId: integer("player_id")
    .notNull()
    .references(() => players.id, { onDelete: "cascade" }),
  codeHash: text("code_hash").notNull(),
  expiresAt: integer("expires_at").notNull(),
  usedAt: integer("used_at"),
  invalidatedAt: integer("invalidated_at"),
  createdAt: integer("created_at").notNull(),
});

export const divisionWaitlist = sqliteTable("division_waitlist", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  playerId: integer("player_id")
    .notNull()
    .references(() => players.id, { onDelete: "cascade" }),
  reason: text("reason").notNull(),
  state: text("state").notNull().default("WAITING"),
  createdAt: integer("created_at").notNull(),
  resolvedAt: integer("resolved_at"),
  divisionId: integer("division_id").references(() => divisions.id, { onDelete: "set null" }),
});

export const divisionAllocationState = sqliteTable("division_allocation_state", {
  id: integer("id").primaryKey(),
  lastDivisionId: integer("last_division_id"),
});

export const banRequests = sqliteTable("ban_requests", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  targetPlayerId: integer("target_player_id")
    .notNull()
    .references(() => players.id, { onDelete: "cascade" }),
  requestedBy: integer("requested_by").references(() => players.id, { onDelete: "set null" }),
  divisionId: integer("division_id").references(() => divisions.id, { onDelete: "set null" }),
  reason: text("reason").notNull(),
  status: text("status").notNull().default("PENDING"),
  reviewedBy: integer("reviewed_by").references(() => players.id, { onDelete: "set null" }),
  reviewedAt: integer("reviewed_at"),
  reviewNote: text("review_note"),
  createdAt: integer("created_at").notNull(),
});

export const notifications = sqliteTable("notifications", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  eventId: integer("event_id").references(() => events.id, { onDelete: "set null" }),
  type: text("type").notNull(),
  title: text("title").notNull(),
  summary: text("summary").notNull(),
  scope: text("scope").notNull(),
  subjectPlayerId: integer("subject_player_id").references(() => players.id, { onDelete: "cascade" }),
  divisionId: integer("division_id").references(() => divisions.id, { onDelete: "set null" }),
  targetPath: text("target_path").notNull(),
  dedupeKey: text("dedupe_key").notNull(),
  createdAt: integer("created_at").notNull(),
  expiresAt: integer("expires_at"),
});

export const notificationRecipients = sqliteTable(
  "notification_recipients",
  {
    notificationId: integer("notification_id")
      .notNull()
      .references(() => notifications.id, { onDelete: "cascade" }),
    recipientPlayerId: integer("recipient_player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    createdAt: integer("created_at").notNull(),
    readAt: integer("read_at"),
    resolvedAt: integer("resolved_at"),
    resolutionNote: text("resolution_note"),
  },
  (t) => [primaryKey({ columns: [t.notificationId, t.recipientPlayerId] })],
);

export const discordOutbox = sqliteTable("discord_outbox", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  kind: text("kind").notNull(),
  playerId: integer("player_id").references(() => players.id, { onDelete: "cascade" }),
  eventId: integer("event_id").references(() => events.id, { onDelete: "set null" }),
  payload: text("payload").notNull().default("{}"),
  dedupeKey: text("dedupe_key").notNull(),
  status: text("status").notNull().default("PENDING"),
  tries: integer("tries").notNull().default(0),
  nextTryAt: integer("next_try_at").notNull(),
  notBeforeAt: integer("not_before_at").notNull(),
  lockedUntil: integer("locked_until").notNull().default(0),
  leaseToken: text("lease_token"),
  lockedBy: text("locked_by"),
  sequenceKey: text("sequence_key"),
  lastErrorCode: text("last_error_code"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
  sentAt: integer("sent_at"),
});

export const discordDivisions = sqliteTable("discord_divisions", {
  divisionId: integer("division_id").primaryKey(),
  categoryId: text("category_id").notNull(),
  chatChannelId: text("chat_channel_id").notNull(),
  voiceChannelId: text("voice_channel_id").notNull(),
  memberRoleId: text("member_role_id").notNull(),
  subadminRoleId: text("subadmin_role_id").notNull(),
  createdAt: integer("created_at").notNull(),
});

export const botHeartbeat = sqliteTable("bot_heartbeat", {
  id: integer("id").primaryKey(),
  startedAt: integer("started_at"),
  lastSeenAt: integer("last_seen_at"),
  version: text("version"),
  state: text("state"),
  guildId: text("guild_id"),
  lastRoleSyncAt: integer("last_role_sync_at"),
  lastAdminNoticeAt: integer("last_admin_notice_at"),
  lastErrorCode: text("last_error_code"),
});
