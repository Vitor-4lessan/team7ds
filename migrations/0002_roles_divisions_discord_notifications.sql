-- 0002: papéis (Fundador / Administrador / Subadmin), permissões individuais, flags, vínculo Discord,
-- fila Discord, notificações, espera de divisão, pedidos de banimento e planilha com 3 abas.
--
-- ATENÇÃO (D1 aplica chaves estrangeiras sempre): `DROP TABLE players` executa um DELETE implícito que dispara
-- ON DELETE CASCADE (attempts, sessions) e ON DELETE SET NULL (events). Por isso os filhos são copiados para
-- tabelas de backup (`_mig_bk_*`) e restaurados depois da reconstrução. Nada é perdido; as tabelas de backup são
-- apagadas no fim. Permissões de Administrador/Subadmin NÃO são populadas: tudo começa desligado.

-- 1. Gatilhos que citam players/outbox (precisam sair antes da reconstrução; são recriados no fim) -------------
DROP TRIGGER IF EXISTS divisions_capacity_check;
--> statement-breakpoint
DROP TRIGGER IF EXISTS events_no_delete;
--> statement-breakpoint
DROP TRIGGER IF EXISTS events_no_update;
--> statement-breakpoint
DROP TRIGGER IF EXISTS events_enqueue;
--> statement-breakpoint
DROP TRIGGER IF EXISTS attempts_enqueue_insert;
--> statement-breakpoint
DROP TRIGGER IF EXISTS attempts_enqueue_update;
--> statement-breakpoint
DROP TRIGGER IF EXISTS divisions_enqueue_rename;
--> statement-breakpoint
DROP TRIGGER IF EXISTS slots_enqueue_rename;
--> statement-breakpoint
DROP TRIGGER IF EXISTS players_division_check_insert;
--> statement-breakpoint
DROP TRIGGER IF EXISTS players_division_check_update;
--> statement-breakpoint
DROP TRIGGER IF EXISTS players_enqueue_insert;
--> statement-breakpoint
DROP TRIGGER IF EXISTS players_enqueue_update;
--> statement-breakpoint

-- 2. Backup dos filhos de players ------------------------------------------------------------------------------
CREATE TABLE _mig_bk_attempts AS SELECT * FROM attempts;
--> statement-breakpoint
CREATE TABLE _mig_bk_sessions AS SELECT * FROM sessions;
--> statement-breakpoint
CREATE TABLE _mig_bk_events AS SELECT id, player_id, actor_id FROM events;
--> statement-breakpoint

-- 3. players novo: role só PLAYER/ADMIN, Fundador único, flags e vínculo Discord ---------------------------------
CREATE TABLE `players_new` (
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
  `in_game_clan` integer DEFAULT 0 NOT NULL,
  `whatsapp_joined` integer DEFAULT 0 NOT NULL,
  `discord_joined` integer DEFAULT 0 NOT NULL,
  `game_tag_applied` integer DEFAULT 0 NOT NULL,
  `discord_user_id` text,
  `discord_linked_at` integer,
  `discord_sync_status` text DEFAULT 'NOT_LINKED' NOT NULL,
  `discord_synced_at` integer,
  FOREIGN KEY (`division_id`) REFERENCES `divisions`(`id`) ON UPDATE no action ON DELETE restrict,
  CONSTRAINT "players_game_platform_ck" CHECK("game_platform" IN ('PC','MOBILE','BOTH')),
  CONSTRAINT "players_comm_platform_ck" CHECK("comm_platform" IN ('WHATSAPP','DISCORD','BOTH')),
  CONSTRAINT "players_role_ck" CHECK("role" IN ('PLAYER','ADMIN')),
  CONSTRAINT "players_application_ck" CHECK("application_status" IN ('PENDING','APPROVED','REJECTED')),
  CONSTRAINT "players_member_ck" CHECK("member_status" IN ('NOT_MEMBER','ACTIVE','INACTIVE','BANNED')),
  CONSTRAINT "players_integration_ck" CHECK("integration_status" IN ('NOT_APPLICABLE','PENDING','CONFIRMED')),
  CONSTRAINT "players_founder_ck" CHECK("is_founder" IN (0,1) AND ("is_founder" = 0 OR "role" = 'ADMIN')),
  CONSTRAINT "players_flags_ck" CHECK("in_game_clan" IN (0,1) AND "whatsapp_joined" IN (0,1) AND "discord_joined" IN (0,1) AND "game_tag_applied" IN (0,1)),
  CONSTRAINT "players_discord_id_ck" CHECK("discord_user_id" IS NULL OR (length("discord_user_id") BETWEEN 17 AND 20 AND "discord_user_id" NOT GLOB '*[^0-9]*')),
  CONSTRAINT "players_discord_sync_ck" CHECK("discord_sync_status" IN ('NOT_LINKED','PENDING','SYNCED','FAILED','UNLINK_PENDING'))
);
--> statement-breakpoint
INSERT INTO players_new (id, uid, nick, name, age, game_platform, comm_platform, discord_display, discord_username,
  whatsapp_name, whatsapp_number, auth_salt, auth_hash, role, is_founder, application_status, application_decided_at,
  application_decided_by, member_status, member_since, integration_status, division_id, notices_seen_at, created_at)
SELECT id, uid, nick, name, age, game_platform, comm_platform, discord_display, discord_username,
  whatsapp_name, whatsapp_number, auth_salt, auth_hash,
  CASE WHEN role = 'PLAYER' THEN 'PLAYER' ELSE 'ADMIN' END,
  CASE WHEN is_founder = 1 AND id = (SELECT min(id) FROM players WHERE is_founder = 1) THEN 1 ELSE 0 END,
  application_status, application_decided_at, application_decided_by, member_status, member_since,
  integration_status, division_id, notices_seen_at, created_at
FROM players;
--> statement-breakpoint
DROP TABLE players;
--> statement-breakpoint
ALTER TABLE players_new RENAME TO players;
--> statement-breakpoint
CREATE UNIQUE INDEX `players_uid_unique` ON `players` (`uid`);
--> statement-breakpoint
CREATE INDEX `players_application_idx` ON `players` (`application_status`,`created_at`);
--> statement-breakpoint
CREATE INDEX `players_member_status_idx` ON `players` (`member_status`);
--> statement-breakpoint
CREATE INDEX `players_division_idx` ON `players` (`division_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `players_one_founder` ON `players` (`is_founder`) WHERE `is_founder` = 1;
--> statement-breakpoint
CREATE UNIQUE INDEX `players_discord_user_unique` ON `players` (`discord_user_id`) WHERE `discord_user_id` IS NOT NULL;
--> statement-breakpoint

-- 4. Restauração dos filhos (OR IGNORE: se o banco não tiver apagado em cascata, nada duplica) -----------------
INSERT OR IGNORE INTO attempts SELECT * FROM _mig_bk_attempts;
--> statement-breakpoint
INSERT OR IGNORE INTO sessions SELECT * FROM _mig_bk_sessions;
--> statement-breakpoint
UPDATE events
   SET player_id = (SELECT b.player_id FROM _mig_bk_events b WHERE b.id = events.id),
       actor_id  = (SELECT b.actor_id  FROM _mig_bk_events b WHERE b.id = events.id)
 WHERE id IN (SELECT id FROM _mig_bk_events WHERE player_id IS NOT NULL OR actor_id IS NOT NULL)
   AND (player_id IS NULL OR actor_id IS NULL);
--> statement-breakpoint
DROP TABLE _mig_bk_attempts;
--> statement-breakpoint
DROP TABLE _mig_bk_sessions;
--> statement-breakpoint
DROP TABLE _mig_bk_events;
--> statement-breakpoint

-- 5. outbox da planilha: agora também com linhas de DIVISÃO (nenhuma tabela depende dela) ---------------------
CREATE TABLE `outbox_new` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `kind` text NOT NULL,
  `ref` text NOT NULL,
  `dedupe_key` text NOT NULL,
  `status` text DEFAULT 'PENDING' NOT NULL,
  `tries` integer DEFAULT 0 NOT NULL,
  `next_try_at` integer NOT NULL,
  `last_error` text,
  `sent_at` integer,
  CONSTRAINT "outbox_kind_ck" CHECK("kind" IN ('ROW','EVENT','DIVISION')),
  CONSTRAINT "outbox_status_ck" CHECK("status" IN ('PENDING','SENT','FAILED'))
);
--> statement-breakpoint
INSERT INTO outbox_new (id, kind, ref, dedupe_key, status, tries, next_try_at, last_error, sent_at)
  SELECT id, kind, ref, dedupe_key, status, tries, next_try_at, last_error, sent_at FROM outbox;
--> statement-breakpoint
DROP TABLE outbox;
--> statement-breakpoint
ALTER TABLE outbox_new RENAME TO outbox;
--> statement-breakpoint
CREATE UNIQUE INDEX `outbox_pending_dedupe` ON `outbox` (`dedupe_key`) WHERE "status" = 'PENDING';
--> statement-breakpoint
CREATE INDEX `outbox_due_idx` ON `outbox` (`status`,`next_try_at`);
--> statement-breakpoint

-- 6. Colunas novas em tabelas existentes -------------------------------------------------------------------------
ALTER TABLE divisions ADD COLUMN `auto_allocation_enabled` integer DEFAULT 0 NOT NULL CHECK(`auto_allocation_enabled` IN (0,1));
--> statement-breakpoint
ALTER TABLE divisions ADD COLUMN `auto_allocation_order` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE divisions ADD COLUMN `leadership_review_triggered_at` integer;
--> statement-breakpoint
ALTER TABLE divisions ADD COLUMN `leadership_review_state` text DEFAULT 'IDLE' NOT NULL CHECK(`leadership_review_state` IN ('IDLE','DUE','DONE'));
--> statement-breakpoint
ALTER TABLE divisions ADD COLUMN `leadership_review_baseline_at` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE divisions SET auto_allocation_order = id;
--> statement-breakpoint
ALTER TABLE attempts ADD COLUMN `was_server_member_before` integer CHECK(`was_server_member_before` IS NULL OR `was_server_member_before` IN (0,1));
--> statement-breakpoint
ALTER TABLE events ADD COLUMN `division_id` integer;
--> statement-breakpoint
CREATE INDEX `events_division_idx` ON `events` (`division_id`,`id`);
--> statement-breakpoint
ALTER TABLE settings DROP COLUMN `admin_can_toggle`;
--> statement-breakpoint
ALTER TABLE settings ADD COLUMN `auto_allocation_enabled` integer DEFAULT 1 NOT NULL CHECK(`auto_allocation_enabled` IN (0,1));
--> statement-breakpoint
ALTER TABLE settings ADD COLUMN `discord_sync_enabled` integer DEFAULT 1 NOT NULL CHECK(`discord_sync_enabled` IN (0,1));
--> statement-breakpoint
ALTER TABLE settings ADD COLUMN `msg_server_welcome_enabled` integer DEFAULT 1 NOT NULL CHECK(`msg_server_welcome_enabled` IN (0,1));
--> statement-breakpoint
ALTER TABLE settings ADD COLUMN `msg_clan_welcome_enabled` integer DEFAULT 1 NOT NULL CHECK(`msg_clan_welcome_enabled` IN (0,1));
--> statement-breakpoint
ALTER TABLE settings ADD COLUMN `msg_division_welcome_enabled` integer DEFAULT 1 NOT NULL CHECK(`msg_division_welcome_enabled` IN (0,1));
--> statement-breakpoint
ALTER TABLE settings ADD COLUMN `msg_admin_notice_enabled` integer DEFAULT 1 NOT NULL CHECK(`msg_admin_notice_enabled` IN (0,1));
--> statement-breakpoint
ALTER TABLE settings ADD COLUMN `msg_subadmin_notice_enabled` integer DEFAULT 1 NOT NULL CHECK(`msg_subadmin_notice_enabled` IN (0,1));
--> statement-breakpoint
ALTER TABLE settings ADD COLUMN `registration_notice_enabled` integer DEFAULT 1 NOT NULL CHECK(`registration_notice_enabled` IN (0,1));
--> statement-breakpoint
ALTER TABLE settings ADD COLUMN `tech_log_enabled` integer DEFAULT 1 NOT NULL CHECK(`tech_log_enabled` IN (0,1));
--> statement-breakpoint

-- 7. Permissões ---------------------------------------------------------------------------------------------------
CREATE TABLE `admin_permission_defaults` (
  `permission_code` text PRIMARY KEY NOT NULL,
  `enabled` integer DEFAULT 0 NOT NULL,
  `updated_by` integer,
  `updated_at` integer,
  FOREIGN KEY (`updated_by`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE set null,
  CONSTRAINT "apd_code_ck" CHECK("permission_code" IN ('viewDashboard','viewApplications','decideApplications','viewEvaluations','registerEvaluationResults','authorizeRetakes','manageRecruitmentSlots','toggleRecruitment','viewMembers','changeMemberStatus','manageMemberFlags','assignMembersToDivisions','reviewBanRequests','viewMemberHistory','viewGlobalHistory','viewDivisionManagement','manageDivisionCapacity','manageDivisionActivation','manageIntegrations','retryDiscordJobs','viewDiscordStatus','viewSheetStatus','retrySheetSync','viewNotifications','resolveNotifications')),
  CONSTRAINT "apd_enabled_ck" CHECK("enabled" IN (0,1))
);
--> statement-breakpoint
INSERT INTO admin_permission_defaults (permission_code, enabled) VALUES
  ('viewDashboard', 0),
  ('viewApplications', 0),
  ('decideApplications', 0),
  ('viewEvaluations', 0),
  ('registerEvaluationResults', 0),
  ('authorizeRetakes', 0),
  ('manageRecruitmentSlots', 0),
  ('toggleRecruitment', 0),
  ('viewMembers', 0),
  ('changeMemberStatus', 0),
  ('manageMemberFlags', 0),
  ('assignMembersToDivisions', 0),
  ('reviewBanRequests', 0),
  ('viewMemberHistory', 0),
  ('viewGlobalHistory', 0),
  ('viewDivisionManagement', 0),
  ('manageDivisionCapacity', 0),
  ('manageDivisionActivation', 0),
  ('manageIntegrations', 0),
  ('retryDiscordJobs', 0),
  ('viewDiscordStatus', 0),
  ('viewSheetStatus', 0),
  ('retrySheetSync', 0),
  ('viewNotifications', 0),
  ('resolveNotifications', 0);
--> statement-breakpoint
CREATE TABLE `admin_permission_overrides` (
  `player_id` integer NOT NULL,
  `permission_code` text NOT NULL,
  `effect` text NOT NULL,
  `granted_by` integer,
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL,
  PRIMARY KEY (`player_id`, `permission_code`),
  FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade,
  FOREIGN KEY (`granted_by`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE set null,
  CONSTRAINT "apo_code_ck" CHECK("permission_code" IN ('viewDashboard','viewApplications','decideApplications','viewEvaluations','registerEvaluationResults','authorizeRetakes','manageRecruitmentSlots','toggleRecruitment','viewMembers','changeMemberStatus','manageMemberFlags','assignMembersToDivisions','reviewBanRequests','viewMemberHistory','viewGlobalHistory','viewDivisionManagement','manageDivisionCapacity','manageDivisionActivation','manageIntegrations','retryDiscordJobs','viewDiscordStatus','viewSheetStatus','retrySheetSync','viewNotifications','resolveNotifications')),
  CONSTRAINT "apo_effect_ck" CHECK("effect" IN ('ALLOW','DENY'))
);
--> statement-breakpoint
CREATE TABLE `division_subadmins` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `division_id` integer NOT NULL,
  `player_id` integer NOT NULL,
  `assigned_by` integer,
  `assigned_at` integer NOT NULL,
  `active` integer DEFAULT 1 NOT NULL,
  `removed_at` integer,
  `removed_by` integer,
  FOREIGN KEY (`division_id`) REFERENCES `divisions`(`id`) ON UPDATE no action ON DELETE restrict,
  FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade,
  FOREIGN KEY (`assigned_by`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE set null,
  CONSTRAINT "ds_active_ck" CHECK("active" IN (0,1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `division_subadmins_unique` ON `division_subadmins` (`division_id`,`player_id`);
--> statement-breakpoint
CREATE INDEX `division_subadmins_player_idx` ON `division_subadmins` (`player_id`,`active`);
--> statement-breakpoint
CREATE TABLE `division_subadmin_permission_grants` (
  `division_subadmin_id` integer NOT NULL,
  `permission_code` text NOT NULL,
  `enabled` integer DEFAULT 0 NOT NULL,
  `granted_by` integer,
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL,
  PRIMARY KEY (`division_subadmin_id`, `permission_code`),
  FOREIGN KEY (`division_subadmin_id`) REFERENCES `division_subadmins`(`id`) ON UPDATE no action ON DELETE cascade,
  FOREIGN KEY (`granted_by`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE set null,
  CONSTRAINT "dsg_code_ck" CHECK("permission_code" IN ('viewDivisionMembers','viewDivisionMemberDetails','changeDivisionMemberStatus','manageDivisionMemberFlags','requestMemberBan','viewDivisionMemberHistory','viewOwnDivisionHistory','requestMemberTransfer','resolveDivisionNotifications')),
  CONSTRAINT "dsg_enabled_ck" CHECK("enabled" IN (0,1))
);
--> statement-breakpoint

-- 8. Vínculo Discord ------------------------------------------------------------------------------------------------
CREATE TABLE `discord_link_codes` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `player_id` integer NOT NULL,
  `code_hash` text NOT NULL,
  `expires_at` integer NOT NULL,
  `used_at` integer,
  `invalidated_at` integer,
  `created_at` integer NOT NULL,
  FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `discord_link_codes_hash_unique` ON `discord_link_codes` (`code_hash`);
--> statement-breakpoint
CREATE UNIQUE INDEX `discord_link_codes_one_active` ON `discord_link_codes` (`player_id`) WHERE `used_at` IS NULL AND `invalidated_at` IS NULL;
--> statement-breakpoint

-- 9. Espera de divisão, pedidos de banimento, cursor de rodízio -----------------------------------------------------
CREATE TABLE `division_waitlist` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `player_id` integer NOT NULL,
  `reason` text NOT NULL,
  `state` text DEFAULT 'WAITING' NOT NULL,
  `created_at` integer NOT NULL,
  `resolved_at` integer,
  `division_id` integer,
  FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade,
  FOREIGN KEY (`division_id`) REFERENCES `divisions`(`id`) ON UPDATE no action ON DELETE set null,
  CONSTRAINT "dw_reason_ck" CHECK("reason" IN ('NEW_APPROVAL','REASSIGNMENT')),
  CONSTRAINT "dw_state_ck" CHECK("state" IN ('WAITING','ASSIGNED','CANCELLED'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `division_waitlist_one_active` ON `division_waitlist` (`player_id`) WHERE `state` = 'WAITING';
--> statement-breakpoint
CREATE INDEX `division_waitlist_fifo_idx` ON `division_waitlist` (`state`,`created_at`,`id`);
--> statement-breakpoint
CREATE TABLE `division_allocation_state` (
  `id` integer PRIMARY KEY NOT NULL,
  `last_division_id` integer,
  CONSTRAINT "das_single_ck" CHECK("id" = 1)
);
--> statement-breakpoint
INSERT INTO division_allocation_state (id, last_division_id) VALUES (1, NULL);
--> statement-breakpoint
CREATE TABLE `ban_requests` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `target_player_id` integer NOT NULL,
  `requested_by` integer,
  `division_id` integer,
  `reason` text NOT NULL,
  `status` text DEFAULT 'PENDING' NOT NULL,
  `reviewed_by` integer,
  `reviewed_at` integer,
  `review_note` text,
  `created_at` integer NOT NULL,
  FOREIGN KEY (`target_player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade,
  FOREIGN KEY (`requested_by`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE set null,
  FOREIGN KEY (`division_id`) REFERENCES `divisions`(`id`) ON UPDATE no action ON DELETE set null,
  FOREIGN KEY (`reviewed_by`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE set null,
  CONSTRAINT "br_status_ck" CHECK("status" IN ('PENDING','APPROVED','REJECTED','CANCELLED')),
  CONSTRAINT "br_reason_ck" CHECK(length("reason") BETWEEN 5 AND 500)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ban_requests_one_pending` ON `ban_requests` (`target_player_id`) WHERE `status` = 'PENDING';
--> statement-breakpoint
CREATE INDEX `ban_requests_status_idx` ON `ban_requests` (`status`,`id`);
--> statement-breakpoint

-- 10. Notificações (acionáveis; NÃO substituem eventos) ------------------------------------------------------------
CREATE TABLE `notifications` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `event_id` integer,
  `type` text NOT NULL,
  `title` text NOT NULL,
  `summary` text NOT NULL,
  `scope` text NOT NULL,
  `subject_player_id` integer,
  `division_id` integer,
  `target_path` text NOT NULL,
  `dedupe_key` text NOT NULL,
  `created_at` integer NOT NULL,
  `expires_at` integer,
  FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE set null,
  FOREIGN KEY (`subject_player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade,
  FOREIGN KEY (`division_id`) REFERENCES `divisions`(`id`) ON UPDATE no action ON DELETE set null,
  CONSTRAINT "notif_type_ck" CHECK("type" IN ('APPLICATION_RECEIVED','APPLICATION_AWAITING_DECISION','EVALUATION_AWAITING_RESULT','SLOT_WAITING_RELEASE','APPROVED_WITHOUT_DIVISION','DIVISION_WITHOUT_LEADER','DIVISION_LEADERSHIP_REVIEW_DUE','BAN_REQUESTED','TRANSFER_REQUESTED','DISCORD_JOB_FAILED','SHEET_SYNC_FAILED','DISCORD_IDENTITY_PENDING')),
  CONSTRAINT "notif_scope_ck" CHECK("scope" IN ('GLOBAL','DIVISION','PLAYER')),
  CONSTRAINT "notif_path_ck" CHECK("target_path" LIKE '/%' AND "target_path" NOT LIKE '//%')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notifications_dedupe_unique` ON `notifications` (`dedupe_key`);
--> statement-breakpoint
CREATE TABLE `notification_recipients` (
  `notification_id` integer NOT NULL,
  `recipient_player_id` integer NOT NULL,
  `created_at` integer NOT NULL,
  `read_at` integer,
  `resolved_at` integer,
  `resolution_note` text,
  PRIMARY KEY (`notification_id`, `recipient_player_id`),
  FOREIGN KEY (`notification_id`) REFERENCES `notifications`(`id`) ON UPDATE no action ON DELETE cascade,
  FOREIGN KEY (`recipient_player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `notification_recipients_inbox_idx` ON `notification_recipients` (`recipient_player_id`,`resolved_at`,`read_at`,`created_at`);
--> statement-breakpoint

-- 11. Fila Discord (separada da outbox da planilha) e heartbeat do bot -------------------------------------------
CREATE TABLE `discord_outbox` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `kind` text NOT NULL,
  `player_id` integer,
  `event_id` integer,
  `payload` text DEFAULT '{}' NOT NULL,
  `dedupe_key` text NOT NULL,
  `status` text DEFAULT 'PENDING' NOT NULL,
  `tries` integer DEFAULT 0 NOT NULL,
  `next_try_at` integer NOT NULL,
  `not_before_at` integer NOT NULL,
  `locked_until` integer DEFAULT 0 NOT NULL,
  `lease_token` text,
  `locked_by` text,
  `sequence_key` text,
  `last_error_code` text,
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL,
  `sent_at` integer,
  FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade,
  FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE set null,
  CONSTRAINT "dob_kind_ck" CHECK("kind" IN ('RECONCILE_MEMBER','SEND_MESSAGE','KICK_RECRUITMENT_GUEST','REGISTRATION_NOTICE','ADMIN_ROLE_NOTICE','SUBADMIN_ROLE_NOTICE')),
  CONSTRAINT "dob_status_ck" CHECK("status" IN ('PENDING','PROCESSING','SENT','FAILED','DEAD')),
  CONSTRAINT "dob_payload_ck" CHECK(json_valid("payload") AND length("payload") <= 1000)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `discord_outbox_active_dedupe` ON `discord_outbox` (`dedupe_key`) WHERE `status` IN ('PENDING','PROCESSING');
--> statement-breakpoint
CREATE INDEX `discord_outbox_due_idx` ON `discord_outbox` (`status`,`not_before_at`,`next_try_at`,`id`);
--> statement-breakpoint
CREATE INDEX `discord_outbox_player_idx` ON `discord_outbox` (`player_id`,`status`);
--> statement-breakpoint
CREATE TABLE `bot_heartbeat` (
  `id` integer PRIMARY KEY NOT NULL,
  `started_at` integer,
  `last_seen_at` integer,
  `version` text,
  `state` text,
  `guild_id` text,
  `last_role_sync_at` integer,
  `last_admin_notice_at` integer,
  `last_error_code` text,
  CONSTRAINT "bh_single_ck" CHECK("id" = 1),
  CONSTRAINT "bh_state_ck" CHECK("state" IS NULL OR "state" IN ('READY','DEGRADED','STOPPING'))
);
--> statement-breakpoint
INSERT INTO bot_heartbeat (id) VALUES (1);
--> statement-breakpoint

-- 12. Gatilhos de integridade -----------------------------------------------------------------------------------------
CREATE TRIGGER players_division_check_insert BEFORE INSERT ON players
WHEN NEW.division_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'DIVISION_MEMBER_REQUIRED') WHERE NEW.member_status NOT IN ('ACTIVE', 'INACTIVE');
  SELECT RAISE(ABORT, 'DIVISION_INACTIVE') WHERE (SELECT active FROM divisions WHERE id = NEW.division_id) = 0;
  SELECT RAISE(ABORT, 'DIVISION_FULL')
    WHERE (SELECT count(*) FROM players WHERE division_id = NEW.division_id)
        >= (SELECT capacity FROM divisions WHERE id = NEW.division_id);
END;
--> statement-breakpoint
CREATE TRIGGER players_division_check_update BEFORE UPDATE OF division_id ON players
WHEN NEW.division_id IS NOT NULL AND NEW.division_id IS NOT OLD.division_id
BEGIN
  SELECT RAISE(ABORT, 'DIVISION_MEMBER_REQUIRED') WHERE NEW.member_status NOT IN ('ACTIVE', 'INACTIVE');
  SELECT RAISE(ABORT, 'DIVISION_INACTIVE') WHERE (SELECT active FROM divisions WHERE id = NEW.division_id) = 0;
  SELECT RAISE(ABORT, 'DIVISION_FULL')
    WHERE (SELECT count(*) FROM players WHERE division_id = NEW.division_id)
        >= (SELECT capacity FROM divisions WHERE id = NEW.division_id);
END;
--> statement-breakpoint
CREATE TRIGGER players_status_division_check BEFORE UPDATE OF member_status ON players
WHEN NEW.division_id IS NOT NULL AND NEW.member_status NOT IN ('ACTIVE', 'INACTIVE')
BEGIN
  SELECT RAISE(ABORT, 'DIVISION_MEMBER_REQUIRED');
END;
--> statement-breakpoint
CREATE TRIGGER players_founder_protect BEFORE UPDATE OF is_founder ON players
WHEN OLD.is_founder = 1 AND NEW.is_founder = 0
BEGIN
  SELECT RAISE(ABORT, 'FOUNDER_PROTECTED');
END;
--> statement-breakpoint
CREATE TRIGGER players_founder_status_protect BEFORE UPDATE OF member_status ON players
WHEN OLD.is_founder = 1 AND NEW.member_status IN ('BANNED', 'INACTIVE')
BEGIN
  SELECT RAISE(ABORT, 'FOUNDER_PROTECTED');
END;
--> statement-breakpoint
CREATE TRIGGER players_role_revokes_overrides AFTER UPDATE OF role ON players
WHEN NEW.role <> 'ADMIN'
BEGIN
  DELETE FROM admin_permission_overrides WHERE player_id = NEW.id;
END;
--> statement-breakpoint
CREATE TRIGGER players_discord_clear_on_unlink AFTER UPDATE OF discord_user_id ON players
WHEN NEW.discord_user_id IS NULL AND OLD.discord_user_id IS NOT NULL
BEGIN
  UPDATE players SET discord_linked_at = NULL WHERE id = NEW.id;
END;
--> statement-breakpoint
CREATE TRIGGER divisions_capacity_check BEFORE UPDATE OF capacity ON divisions
WHEN NEW.capacity < (SELECT count(*) FROM players WHERE division_id = NEW.id)
BEGIN
  SELECT RAISE(ABORT, 'CAPACITY_BELOW_MEMBERS');
END;
--> statement-breakpoint
CREATE TRIGGER divisions_order_default AFTER INSERT ON divisions
WHEN NEW.auto_allocation_order = 0
BEGIN
  UPDATE divisions SET auto_allocation_order = NEW.id WHERE id = NEW.id;
END;
--> statement-breakpoint
CREATE TRIGGER division_subadmins_limit_insert BEFORE INSERT ON division_subadmins
WHEN NEW.active = 1
BEGIN
  SELECT RAISE(ABORT, 'LEADER_LIMIT')
    WHERE (SELECT count(*) FROM division_subadmins WHERE division_id = NEW.division_id AND active = 1) >= 2;
  SELECT RAISE(ABORT, 'DIVISION_INACTIVE') WHERE (SELECT active FROM divisions WHERE id = NEW.division_id) = 0;
  SELECT RAISE(ABORT, 'LEADER_NOT_ELIGIBLE') WHERE (SELECT member_status FROM players WHERE id = NEW.player_id) = 'BANNED';
END;
--> statement-breakpoint
CREATE TRIGGER division_subadmins_limit_update BEFORE UPDATE OF active ON division_subadmins
WHEN NEW.active = 1 AND OLD.active = 0
BEGIN
  SELECT RAISE(ABORT, 'LEADER_LIMIT')
    WHERE (SELECT count(*) FROM division_subadmins WHERE division_id = NEW.division_id AND active = 1) >= 2;
  SELECT RAISE(ABORT, 'DIVISION_INACTIVE') WHERE (SELECT active FROM divisions WHERE id = NEW.division_id) = 0;
  SELECT RAISE(ABORT, 'LEADER_NOT_ELIGIBLE') WHERE (SELECT member_status FROM players WHERE id = NEW.player_id) = 'BANNED';
END;
--> statement-breakpoint
CREATE TRIGGER division_subadmins_grants_cleanup AFTER UPDATE OF active ON division_subadmins
WHEN NEW.active = 0
BEGIN
  DELETE FROM division_subadmin_permission_grants WHERE division_subadmin_id = NEW.id;
END;
--> statement-breakpoint
CREATE TRIGGER admin_overrides_admin_only BEFORE INSERT ON admin_permission_overrides
WHEN (SELECT role FROM players WHERE id = NEW.player_id) <> 'ADMIN' OR (SELECT is_founder FROM players WHERE id = NEW.player_id) = 1
BEGIN
  SELECT RAISE(ABORT, 'NOT_A_PLAIN_ADMIN');
END;
--> statement-breakpoint
CREATE TRIGGER division_waitlist_insert_check BEFORE INSERT ON division_waitlist
WHEN NEW.state = 'WAITING'
BEGIN
  SELECT RAISE(ABORT, 'ALREADY_HAS_DIVISION') WHERE (SELECT division_id FROM players WHERE id = NEW.player_id) IS NOT NULL;
  SELECT RAISE(ABORT, 'WAITLIST_NOT_ELIGIBLE') WHERE (SELECT member_status FROM players WHERE id = NEW.player_id) = 'BANNED';
END;
--> statement-breakpoint
CREATE TRIGGER ban_requests_final_immutable BEFORE UPDATE ON ban_requests
WHEN OLD.status <> 'PENDING'
BEGIN
  SELECT RAISE(ABORT, 'BAN_REQUEST_FINAL');
END;
--> statement-breakpoint
CREATE TRIGGER ban_requests_no_self_review BEFORE UPDATE OF status ON ban_requests
WHEN NEW.status IN ('APPROVED', 'REJECTED') AND NEW.reviewed_by IS NOT NULL AND NEW.reviewed_by = OLD.requested_by
 AND (SELECT is_founder FROM players WHERE id = NEW.reviewed_by) = 0
BEGIN
  SELECT RAISE(ABORT, 'SELF_REVIEW');
END;
--> statement-breakpoint
CREATE TRIGGER events_no_delete BEFORE DELETE ON events
BEGIN
  SELECT RAISE(ABORT, 'EVENTS_IMMUTABLE');
END;
--> statement-breakpoint
CREATE TRIGGER events_no_update BEFORE UPDATE ON events
WHEN NEW.id IS NOT OLD.id
  OR NEW.at IS NOT OLD.at
  OR NEW.type IS NOT OLD.type
  OR NEW.scope IS NOT OLD.scope
  OR NEW.subject_code IS NOT OLD.subject_code
  OR NEW.player_visible IS NOT OLD.player_visible
  OR NEW.detail IS NOT OLD.detail
  OR NEW.note IS NOT OLD.note
  OR NEW.division_id IS NOT OLD.division_id
  OR (NEW.player_id IS NOT OLD.player_id AND NEW.player_id IS NOT NULL)
  OR (NEW.actor_id IS NOT OLD.actor_id AND NEW.actor_id IS NOT NULL)
BEGIN
  SELECT RAISE(ABORT, 'EVENTS_IMMUTABLE');
END;
--> statement-breakpoint

-- 13. Outbox da planilha (ROW = aba Membros, DIVISION = aba Divisões, EVENT = aba Histórico) ------------------------
CREATE TRIGGER events_enqueue AFTER INSERT ON events
WHEN NEW.type NOT LIKE 'SHEET\_%' ESCAPE '\' AND NEW.type NOT LIKE 'DISCORD\_SYNC\_%' ESCAPE '\' AND NEW.type NOT LIKE 'DISCORD\_JOB\_%' ESCAPE '\'
BEGIN
  INSERT OR IGNORE INTO outbox (kind, ref, dedupe_key, status, tries, next_try_at)
  VALUES ('EVENT', CAST(NEW.id AS TEXT), 'evt:' || NEW.id, 'PENDING', 0, NEW.at);
END;
--> statement-breakpoint
CREATE TRIGGER players_enqueue_insert AFTER INSERT ON players
BEGIN
  INSERT OR IGNORE INTO outbox (kind, ref, dedupe_key, status, tries, next_try_at)
  VALUES ('ROW', printf('7DS-C%04d', NEW.id), 'row:' || printf('7DS-C%04d', NEW.id), 'PENDING', 0,
          CAST(strftime('%s', 'now') AS INTEGER) * 1000);
END;
--> statement-breakpoint
CREATE TRIGGER players_enqueue_update AFTER UPDATE OF
  nick, name, age, game_platform, comm_platform, discord_display, discord_username,
  whatsapp_name, whatsapp_number, role, is_founder, application_status, application_decided_at,
  application_decided_by, member_status, member_since, integration_status, division_id,
  in_game_clan, whatsapp_joined, discord_joined, game_tag_applied
ON players
BEGIN
  INSERT OR IGNORE INTO outbox (kind, ref, dedupe_key, status, tries, next_try_at)
  VALUES ('ROW', printf('7DS-C%04d', NEW.id), 'row:' || printf('7DS-C%04d', NEW.id), 'PENDING', 0,
          CAST(strftime('%s', 'now') AS INTEGER) * 1000);
END;
--> statement-breakpoint
CREATE TRIGGER players_division_enqueue AFTER UPDATE OF division_id ON players
WHEN NEW.division_id IS NOT OLD.division_id
BEGIN
  INSERT OR IGNORE INTO outbox (kind, ref, dedupe_key, status, tries, next_try_at)
  SELECT 'DIVISION', CAST(d.id AS TEXT), 'div:' || d.id, 'PENDING', 0, CAST(strftime('%s', 'now') AS INTEGER) * 1000
  FROM divisions d WHERE d.id IN (OLD.division_id, NEW.division_id);
END;
--> statement-breakpoint
CREATE TRIGGER players_division_enqueue_insert AFTER INSERT ON players
WHEN NEW.division_id IS NOT NULL
BEGIN
  INSERT OR IGNORE INTO outbox (kind, ref, dedupe_key, status, tries, next_try_at)
  VALUES ('DIVISION', CAST(NEW.division_id AS TEXT), 'div:' || NEW.division_id, 'PENDING', 0,
          CAST(strftime('%s', 'now') AS INTEGER) * 1000);
END;
--> statement-breakpoint
CREATE TRIGGER attempts_enqueue_insert AFTER INSERT ON attempts
BEGIN
  INSERT OR IGNORE INTO outbox (kind, ref, dedupe_key, status, tries, next_try_at)
  VALUES ('ROW', printf('7DS-C%04d', NEW.player_id), 'row:' || printf('7DS-C%04d', NEW.player_id), 'PENDING', 0,
          CAST(strftime('%s', 'now') AS INTEGER) * 1000);
END;
--> statement-breakpoint
CREATE TRIGGER attempts_enqueue_update AFTER UPDATE ON attempts
BEGIN
  INSERT OR IGNORE INTO outbox (kind, ref, dedupe_key, status, tries, next_try_at)
  VALUES ('ROW', printf('7DS-C%04d', NEW.player_id), 'row:' || printf('7DS-C%04d', NEW.player_id), 'PENDING', 0,
          CAST(strftime('%s', 'now') AS INTEGER) * 1000);
END;
--> statement-breakpoint
CREATE TRIGGER divisions_enqueue_insert AFTER INSERT ON divisions
BEGIN
  INSERT OR IGNORE INTO outbox (kind, ref, dedupe_key, status, tries, next_try_at)
  VALUES ('DIVISION', CAST(NEW.id AS TEXT), 'div:' || NEW.id, 'PENDING', 0, CAST(strftime('%s', 'now') AS INTEGER) * 1000);
END;
--> statement-breakpoint
CREATE TRIGGER divisions_enqueue_update AFTER UPDATE OF name, capacity, active, auto_allocation_enabled,
  auto_allocation_order, leadership_review_state ON divisions
BEGIN
  INSERT OR IGNORE INTO outbox (kind, ref, dedupe_key, status, tries, next_try_at)
  VALUES ('DIVISION', CAST(NEW.id AS TEXT), 'div:' || NEW.id, 'PENDING', 0, CAST(strftime('%s', 'now') AS INTEGER) * 1000);
END;
--> statement-breakpoint
CREATE TRIGGER divisions_enqueue_rename AFTER UPDATE OF name ON divisions
BEGIN
  INSERT OR IGNORE INTO outbox (kind, ref, dedupe_key, status, tries, next_try_at)
  SELECT 'ROW', printf('7DS-C%04d', p.id), 'row:' || printf('7DS-C%04d', p.id), 'PENDING', 0,
         CAST(strftime('%s', 'now') AS INTEGER) * 1000
  FROM players p WHERE p.division_id = NEW.id;
END;
--> statement-breakpoint
CREATE TRIGGER division_subadmins_enqueue_insert AFTER INSERT ON division_subadmins
BEGIN
  INSERT OR IGNORE INTO outbox (kind, ref, dedupe_key, status, tries, next_try_at)
  VALUES ('DIVISION', CAST(NEW.division_id AS TEXT), 'div:' || NEW.division_id, 'PENDING', 0, CAST(strftime('%s', 'now') AS INTEGER) * 1000);
  INSERT OR IGNORE INTO outbox (kind, ref, dedupe_key, status, tries, next_try_at)
  VALUES ('ROW', printf('7DS-C%04d', NEW.player_id), 'row:' || printf('7DS-C%04d', NEW.player_id), 'PENDING', 0, CAST(strftime('%s', 'now') AS INTEGER) * 1000);
END;
--> statement-breakpoint
CREATE TRIGGER division_subadmins_enqueue_update AFTER UPDATE OF active ON division_subadmins
BEGIN
  INSERT OR IGNORE INTO outbox (kind, ref, dedupe_key, status, tries, next_try_at)
  VALUES ('DIVISION', CAST(NEW.division_id AS TEXT), 'div:' || NEW.division_id, 'PENDING', 0, CAST(strftime('%s', 'now') AS INTEGER) * 1000);
  INSERT OR IGNORE INTO outbox (kind, ref, dedupe_key, status, tries, next_try_at)
  VALUES ('ROW', printf('7DS-C%04d', NEW.player_id), 'row:' || printf('7DS-C%04d', NEW.player_id), 'PENDING', 0, CAST(strftime('%s', 'now') AS INTEGER) * 1000);
END;
--> statement-breakpoint
CREATE TRIGGER division_waitlist_enqueue_insert AFTER INSERT ON division_waitlist
BEGIN
  INSERT OR IGNORE INTO outbox (kind, ref, dedupe_key, status, tries, next_try_at)
  VALUES ('ROW', printf('7DS-C%04d', NEW.player_id), 'row:' || printf('7DS-C%04d', NEW.player_id), 'PENDING', 0, CAST(strftime('%s', 'now') AS INTEGER) * 1000);
  INSERT OR IGNORE INTO outbox (kind, ref, dedupe_key, status, tries, next_try_at)
  SELECT 'DIVISION', CAST(d.id AS TEXT), 'div:' || d.id, 'PENDING', 0, CAST(strftime('%s', 'now') AS INTEGER) * 1000 FROM divisions d;
END;
--> statement-breakpoint
CREATE TRIGGER division_waitlist_enqueue_update AFTER UPDATE OF state ON division_waitlist
BEGIN
  INSERT OR IGNORE INTO outbox (kind, ref, dedupe_key, status, tries, next_try_at)
  VALUES ('ROW', printf('7DS-C%04d', NEW.player_id), 'row:' || printf('7DS-C%04d', NEW.player_id), 'PENDING', 0, CAST(strftime('%s', 'now') AS INTEGER) * 1000);
  INSERT OR IGNORE INTO outbox (kind, ref, dedupe_key, status, tries, next_try_at)
  SELECT 'DIVISION', CAST(d.id AS TEXT), 'div:' || d.id, 'PENDING', 0, CAST(strftime('%s', 'now') AS INTEGER) * 1000 FROM divisions d;
END;
--> statement-breakpoint
CREATE TRIGGER slots_enqueue_rename AFTER UPDATE OF name ON slots
BEGIN
  INSERT OR IGNORE INTO outbox (kind, ref, dedupe_key, status, tries, next_try_at)
  SELECT 'ROW', printf('7DS-C%04d', a.player_id), 'row:' || printf('7DS-C%04d', a.player_id), 'PENDING', 0,
         CAST(strftime('%s', 'now') AS INTEGER) * 1000
  FROM attempts a WHERE a.slot_id = NEW.id AND a.state = 'ASSIGNED';
END;
