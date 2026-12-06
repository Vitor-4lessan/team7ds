-- Integridade no próprio banco: guarda, capacidade, histórico imutável, outbox e sementes.

-- ---------------------------------------------------------------------------
-- Guarda: a primeira instrução de todo lote que muda estado insere aqui.
-- Se a pré-condição for falsa, o CHECK (ok = 1) falha e o D1 desfaz o lote inteiro.
-- ---------------------------------------------------------------------------
CREATE TRIGGER guard_clean AFTER INSERT ON guard
BEGIN
  DELETE FROM guard;
END;
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Capacidade e estado das divisões
-- ---------------------------------------------------------------------------
CREATE TRIGGER players_division_check_insert BEFORE INSERT ON players
WHEN NEW.division_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'DIVISION_MEMBER_REQUIRED')
    WHERE NEW.member_status NOT IN ('ACTIVE', 'INACTIVE');
  SELECT RAISE(ABORT, 'DIVISION_INACTIVE')
    WHERE (SELECT active FROM divisions WHERE id = NEW.division_id) = 0;
  SELECT RAISE(ABORT, 'DIVISION_FULL')
    WHERE (SELECT count(*) FROM players WHERE division_id = NEW.division_id)
        >= (SELECT capacity FROM divisions WHERE id = NEW.division_id);
END;
--> statement-breakpoint

CREATE TRIGGER players_division_check_update BEFORE UPDATE OF division_id ON players
WHEN NEW.division_id IS NOT NULL AND NEW.division_id IS NOT OLD.division_id
BEGIN
  SELECT RAISE(ABORT, 'DIVISION_MEMBER_REQUIRED')
    WHERE NEW.member_status NOT IN ('ACTIVE', 'INACTIVE');
  SELECT RAISE(ABORT, 'DIVISION_INACTIVE')
    WHERE (SELECT active FROM divisions WHERE id = NEW.division_id) = 0;
  SELECT RAISE(ABORT, 'DIVISION_FULL')
    WHERE (SELECT count(*) FROM players WHERE division_id = NEW.division_id)
        >= (SELECT capacity FROM divisions WHERE id = NEW.division_id);
END;
--> statement-breakpoint

CREATE TRIGGER divisions_capacity_check BEFORE UPDATE OF capacity ON divisions
WHEN NEW.capacity < (SELECT count(*) FROM players WHERE division_id = NEW.id)
BEGIN
  SELECT RAISE(ABORT, 'CAPACITY_BELOW_MEMBERS');
END;
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Histórico imutável: sem DELETE e sem UPDATE, exceto anular player_id/actor_id
-- (efeito da exclusão de uma conta).
-- ---------------------------------------------------------------------------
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
  OR (NEW.player_id IS NOT OLD.player_id AND NEW.player_id IS NOT NULL)
  OR (NEW.actor_id IS NOT OLD.actor_id AND NEW.actor_id IS NOT NULL)
BEGIN
  SELECT RAISE(ABORT, 'EVENTS_IMMUTABLE');
END;
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Outbox (planilha): todo evento (menos SHEET_*) e toda mudança que altera uma
-- linha da planilha enfileira um item, sem duplicar enquanto houver um PENDING.
-- ---------------------------------------------------------------------------
CREATE TRIGGER events_enqueue AFTER INSERT ON events
WHEN NEW.type NOT LIKE 'SHEET\_%' ESCAPE '\'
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
  whatsapp_name, whatsapp_number, role, application_status, application_decided_at,
  application_decided_by, member_status, member_since, integration_status, division_id
ON players
BEGIN
  INSERT OR IGNORE INTO outbox (kind, ref, dedupe_key, status, tries, next_try_at)
  VALUES ('ROW', printf('7DS-C%04d', NEW.id), 'row:' || printf('7DS-C%04d', NEW.id), 'PENDING', 0,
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

CREATE TRIGGER divisions_enqueue_rename AFTER UPDATE OF name ON divisions
BEGIN
  INSERT OR IGNORE INTO outbox (kind, ref, dedupe_key, status, tries, next_try_at)
  SELECT 'ROW', printf('7DS-C%04d', p.id), 'row:' || printf('7DS-C%04d', p.id), 'PENDING', 0,
         CAST(strftime('%s', 'now') AS INTEGER) * 1000
  FROM players p WHERE p.division_id = NEW.id;
END;
--> statement-breakpoint

CREATE TRIGGER slots_enqueue_rename AFTER UPDATE OF name ON slots
BEGIN
  INSERT OR IGNORE INTO outbox (kind, ref, dedupe_key, status, tries, next_try_at)
  SELECT 'ROW', printf('7DS-C%04d', a.player_id), 'row:' || printf('7DS-C%04d', a.player_id), 'PENDING', 0,
         CAST(strftime('%s', 'now') AS INTEGER) * 1000
  FROM attempts a WHERE a.slot_id = NEW.id AND a.state = 'ASSIGNED';
END;
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Sementes: as 10 vagas fixas e a linha única de configurações
-- (recrutamento FECHADO; links oficiais copiados do README.md).
-- ---------------------------------------------------------------------------
INSERT INTO slots (kind, position, name, invite_url, sort_order, enabled, state) VALUES
  ('WHATSAPP', 1, 'Grupo de Avaliação 1', NULL, 1, 1, 'AVAILABLE'),
  ('WHATSAPP', 2, 'Grupo de Avaliação 2', NULL, 2, 1, 'AVAILABLE'),
  ('WHATSAPP', 3, 'Grupo de Avaliação 3', NULL, 3, 1, 'AVAILABLE'),
  ('WHATSAPP', 4, 'Grupo de Avaliação 4', NULL, 4, 1, 'AVAILABLE'),
  ('WHATSAPP', 5, 'Grupo de Avaliação 5', NULL, 5, 1, 'AVAILABLE'),
  ('DISCORD', 1, 'Avaliação Discord 1', NULL, 1, 1, 'AVAILABLE'),
  ('DISCORD', 2, 'Avaliação Discord 2', NULL, 2, 1, 'AVAILABLE'),
  ('DISCORD', 3, 'Avaliação Discord 3', NULL, 3, 1, 'AVAILABLE'),
  ('DISCORD', 4, 'Avaliação Discord 4', NULL, 4, 1, 'AVAILABLE'),
  ('DISCORD', 5, 'Avaliação Discord 5', NULL, 5, 1, 'AVAILABLE');
--> statement-breakpoint

INSERT INTO settings (
  id, recruitment_open, admin_can_toggle, whatsapp_enabled, discord_enabled,
  discord_invite_url, whatsapp_community_url, welcome_enabled, admin_visible_fields
) VALUES (
  1, 0, 1, 1, 1,
  'https://discord.gg/qfExskmNHA',
  'https://chat.whatsapp.com/IwGVMwis7TO42GHUQnNp3x',
  0, '[]'
);
