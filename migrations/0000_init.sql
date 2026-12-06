CREATE TABLE `attempts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`player_id` integer NOT NULL,
	`number` integer NOT NULL,
	`platform` text,
	`state` text NOT NULL,
	`slot_id` integer,
	`queued_at` integer,
	`assigned_at` integer,
	`joined_marked_at` integer,
	`result_at` integer,
	`result_by` integer,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`slot_id`) REFERENCES `slots`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "attempts_state_ck" CHECK("attempts"."state" IN ('CHOOSE_PLATFORM','QUEUED','ASSIGNED','APPROVED','REJECTED','ABSENT')),
	CONSTRAINT "attempts_platform_ck" CHECK("attempts"."platform" IS NULL OR "attempts"."platform" IN ('WHATSAPP','DISCORD'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `attempts_player_number_unique` ON `attempts` (`player_id`,`number`);--> statement-breakpoint
CREATE UNIQUE INDEX `attempts_one_active_per_player` ON `attempts` (`player_id`) WHERE "attempts"."state" IN ('CHOOSE_PLATFORM','QUEUED','ASSIGNED');--> statement-breakpoint
CREATE UNIQUE INDEX `attempts_one_assigned_per_slot` ON `attempts` (`slot_id`) WHERE "attempts"."state" = 'ASSIGNED';--> statement-breakpoint
CREATE INDEX `attempts_queue_idx` ON `attempts` (`platform`,`state`,`queued_at`);--> statement-breakpoint
CREATE TABLE `divisions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`capacity` integer DEFAULT 30 NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	CONSTRAINT "divisions_capacity_ck" CHECK("divisions"."capacity" BETWEEN 1 AND 100),
	CONSTRAINT "divisions_active_ck" CHECK("divisions"."active" IN (0,1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `divisions_name_unique` ON `divisions` (lower("name"));--> statement-breakpoint
CREATE TABLE `events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`at` integer NOT NULL,
	`type` text NOT NULL,
	`scope` text NOT NULL,
	`actor_id` integer,
	`player_id` integer,
	`subject_code` text,
	`player_visible` integer DEFAULT 0 NOT NULL,
	`detail` text,
	`note` text,
	FOREIGN KEY (`actor_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "events_scope_ck" CHECK("events"."scope" IN ('APPLICATION','EVALUATION','MEMBER','SYSTEM'))
);
--> statement-breakpoint
CREATE INDEX `events_player_idx` ON `events` (`player_id`,`id`);--> statement-breakpoint
CREATE INDEX `events_scope_idx` ON `events` (`scope`,`id`);--> statement-breakpoint
CREATE TABLE `guard` (
	`ok` integer NOT NULL,
	CONSTRAINT "guard_ok_ck" CHECK("guard"."ok" = 1)
);
--> statement-breakpoint
CREATE TABLE `outbox` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`ref` text NOT NULL,
	`dedupe_key` text NOT NULL,
	`status` text DEFAULT 'PENDING' NOT NULL,
	`tries` integer DEFAULT 0 NOT NULL,
	`next_try_at` integer NOT NULL,
	`last_error` text,
	`sent_at` integer,
	CONSTRAINT "outbox_kind_ck" CHECK("outbox"."kind" IN ('ROW','EVENT')),
	CONSTRAINT "outbox_status_ck" CHECK("outbox"."status" IN ('PENDING','SENT','FAILED'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `outbox_pending_dedupe` ON `outbox` (`dedupe_key`) WHERE "outbox"."status" = 'PENDING';--> statement-breakpoint
CREATE INDEX `outbox_due_idx` ON `outbox` (`status`,`next_try_at`);--> statement-breakpoint
CREATE TABLE `players` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`uid` text NOT NULL,
	`nick` text NOT NULL,
	`name` text NOT NULL,
	`age` integer NOT NULL,
	`game_platform` text NOT NULL,
	`comm_platform` text NOT NULL,
	`discord_display` text,
	`discord_username` text,
	`whatsapp_name` text,
	`whatsapp_number` text,
	`auth_salt` text NOT NULL,
	`auth_hash` text NOT NULL,
	`role` text DEFAULT 'PLAYER' NOT NULL,
	`is_founder` integer DEFAULT 0 NOT NULL,
	`application_status` text DEFAULT 'PENDING' NOT NULL,
	`application_decided_at` integer,
	`application_decided_by` integer,
	`member_status` text DEFAULT 'NOT_MEMBER' NOT NULL,
	`member_since` integer,
	`integration_status` text DEFAULT 'NOT_APPLICABLE' NOT NULL,
	`division_id` integer,
	`notices_seen_at` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`division_id`) REFERENCES `divisions`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "players_game_platform_ck" CHECK("players"."game_platform" IN ('PC','MOBILE','BOTH')),
	CONSTRAINT "players_comm_platform_ck" CHECK("players"."comm_platform" IN ('WHATSAPP','DISCORD','BOTH')),
	CONSTRAINT "players_role_ck" CHECK("players"."role" IN ('PLAYER','ADMIN','MODERATOR')),
	CONSTRAINT "players_application_ck" CHECK("players"."application_status" IN ('PENDING','APPROVED','REJECTED')),
	CONSTRAINT "players_member_ck" CHECK("players"."member_status" IN ('NOT_MEMBER','ACTIVE','INACTIVE','BANNED')),
	CONSTRAINT "players_integration_ck" CHECK("players"."integration_status" IN ('NOT_APPLICABLE','PENDING','CONFIRMED')),
	CONSTRAINT "players_founder_ck" CHECK("players"."is_founder" IN (0,1) AND ("players"."is_founder" = 0 OR "players"."role" = 'MODERATOR'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `players_uid_unique` ON `players` (`uid`);--> statement-breakpoint
CREATE INDEX `players_application_idx` ON `players` (`application_status`,`created_at`);--> statement-breakpoint
CREATE INDEX `players_member_status_idx` ON `players` (`member_status`);--> statement-breakpoint
CREATE INDEX `players_division_idx` ON `players` (`division_id`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`id_hash` text PRIMARY KEY NOT NULL,
	`player_id` integer NOT NULL,
	`created_at` integer NOT NULL,
	`last_seen_at` integer NOT NULL,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `sessions_player_idx` ON `sessions` (`player_id`);--> statement-breakpoint
CREATE TABLE `settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`recruitment_open` integer DEFAULT 0 NOT NULL,
	`admin_can_toggle` integer DEFAULT 1 NOT NULL,
	`whatsapp_enabled` integer DEFAULT 1 NOT NULL,
	`discord_enabled` integer DEFAULT 1 NOT NULL,
	`discord_invite_url` text NOT NULL,
	`whatsapp_community_url` text NOT NULL,
	`welcome_enabled` integer DEFAULT 0 NOT NULL,
	`welcome_channel_id` text,
	`welcome_text` text,
	`welcome_last_result` text,
	`welcome_last_at` integer,
	`admin_visible_fields` text DEFAULT '[]' NOT NULL,
	`sheet_last_ok_at` integer,
	`updated_at` integer,
	`updated_by` integer,
	CONSTRAINT "settings_single_row_ck" CHECK("settings"."id" = 1),
	CONSTRAINT "settings_welcome_result_ck" CHECK("settings"."welcome_last_result" IS NULL OR "settings"."welcome_last_result" IN ('SENT','FAILED'))
);
--> statement-breakpoint
CREATE TABLE `slots` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`position` integer NOT NULL,
	`name` text NOT NULL,
	`invite_url` text,
	`sort_order` integer NOT NULL,
	`enabled` integer DEFAULT 1 NOT NULL,
	`state` text DEFAULT 'AVAILABLE' NOT NULL,
	CONSTRAINT "slots_kind_ck" CHECK("slots"."kind" IN ('WHATSAPP','DISCORD')),
	CONSTRAINT "slots_position_ck" CHECK("slots"."position" BETWEEN 1 AND 5),
	CONSTRAINT "slots_state_ck" CHECK("slots"."state" IN ('AVAILABLE','OCCUPIED','WAITING_RELEASE')),
	CONSTRAINT "slots_enabled_ck" CHECK("slots"."enabled" IN (0,1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `slots_kind_position_unique` ON `slots` (`kind`,`position`);--> statement-breakpoint
CREATE TABLE `throttle` (
	`key` text PRIMARY KEY NOT NULL,
	`fails` integer DEFAULT 0 NOT NULL,
	`window_start` integer NOT NULL,
	`locked_until` integer DEFAULT 0 NOT NULL
);
