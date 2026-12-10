-- Estrutura de divisão criada pelo bot (categoria, canais e cargos) + novos tipos de tarefa na fila do Discord.
-- O SQLite não altera CHECK: a tabela é recriada com a lista nova de tipos (nenhuma outra tabela aponta para ela).
CREATE TABLE `discord_outbox_new` (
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
  CONSTRAINT "dob_kind_ck" CHECK("kind" IN ('RECONCILE_MEMBER','SEND_MESSAGE','KICK_RECRUITMENT_GUEST','REGISTRATION_NOTICE','ADMIN_ROLE_NOTICE','SUBADMIN_ROLE_NOTICE','DIVISION_CREATE','DIVISION_DELETE')),
  CONSTRAINT "dob_status_ck" CHECK("status" IN ('PENDING','PROCESSING','SENT','FAILED','DEAD')),
  CONSTRAINT "dob_payload_ck" CHECK(json_valid("payload") AND length("payload") <= 1000)
);
--> statement-breakpoint
INSERT INTO `discord_outbox_new` (id, kind, player_id, event_id, payload, dedupe_key, status, tries, next_try_at, not_before_at, locked_until, lease_token, locked_by, sequence_key, last_error_code, created_at, updated_at, sent_at)
  SELECT id, kind, player_id, event_id, payload, dedupe_key, status, tries, next_try_at, not_before_at, locked_until, lease_token, locked_by, sequence_key, last_error_code, created_at, updated_at, sent_at FROM `discord_outbox`;
--> statement-breakpoint
DROP TABLE `discord_outbox`;
--> statement-breakpoint
ALTER TABLE `discord_outbox_new` RENAME TO `discord_outbox`;
--> statement-breakpoint
CREATE UNIQUE INDEX `discord_outbox_active_dedupe` ON `discord_outbox` (`dedupe_key`) WHERE `status` IN ('PENDING','PROCESSING');
--> statement-breakpoint
CREATE INDEX `discord_outbox_due_idx` ON `discord_outbox` (`status`,`not_before_at`,`next_try_at`,`id`);
--> statement-breakpoint
CREATE INDEX `discord_outbox_player_idx` ON `discord_outbox` (`player_id`,`status`);
--> statement-breakpoint
-- IDs criados pelo bot para cada divisão (sem chave estrangeira: a linha só some quando o bot confirma a exclusão no Discord).
CREATE TABLE `discord_divisions` (
  `division_id` integer PRIMARY KEY NOT NULL,
  `category_id` text NOT NULL,
  `chat_channel_id` text NOT NULL,
  `voice_channel_id` text NOT NULL,
  `member_role_id` text NOT NULL,
  `subadmin_role_id` text NOT NULL,
  `created_at` integer NOT NULL
);
