-- Notificações push (navegador): um aparelho = uma inscrição. O texto enviado é sempre genérico (sem dados pessoais).
CREATE TABLE `push_subscriptions` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `player_id` integer NOT NULL,
  `endpoint` text NOT NULL,
  `p256dh` text NOT NULL,
  `auth` text NOT NULL,
  `created_at` integer NOT NULL,
  `last_ok_at` integer,
  `fail_count` integer DEFAULT 0 NOT NULL,
  FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade,
  CONSTRAINT "push_endpoint_len_ck" CHECK(length("endpoint") <= 600)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `push_subscriptions_endpoint_unique` ON `push_subscriptions` (`endpoint`);
--> statement-breakpoint
CREATE INDEX `push_subscriptions_player_idx` ON `push_subscriptions` (`player_id`);
--> statement-breakpoint
-- Cursores do envio: só o que surgir DEPOIS desta migração gera push (o histórico antigo não dispara nada).
CREATE TABLE `push_state` (
  `id` integer PRIMARY KEY NOT NULL,
  `last_recipient_rowid` integer DEFAULT 0 NOT NULL,
  `last_event_id` integer DEFAULT 0 NOT NULL,
  CONSTRAINT "push_state_single_ck" CHECK("id" = 1)
);
--> statement-breakpoint
INSERT INTO `push_state` (id, last_recipient_rowid, last_event_id)
  VALUES (1, COALESCE((SELECT max(rowid) FROM notification_recipients), 0), COALESCE((SELECT max(id) FROM events), 0));
