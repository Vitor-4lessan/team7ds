// Aplica as migrações REAIS num SQLite isolado (node:sqlite, o mesmo motor do D1), do zero e sobre um banco legado,
// e confere integridade, chaves estrangeiras, catálogos e invariantes. Sem dependências instaladas.
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const dir = path.resolve(import.meta.dirname, "../migrations");
const files = readdirSync(dir)
  .filter((f) => f.endsWith(".sql"))
  .sort();
const checks = [];
const ok = (name, pass, detail = "") => checks.push({ name, pass: Boolean(pass), detail });
const apply = (db, only = () => true) => {
  for (const f of files.filter(only)) {
    db.exec("BEGIN");
    try {
      for (const chunk of readFileSync(path.join(dir, f), "utf8").split("--> statement-breakpoint"))
        if (chunk.trim()) db.exec(chunk);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw new Error(`${f}: ${e.message}`);
    }
  }
};
const q = (db, s) =>
  db
    .prepare(s)
    .all()
    .map((r) => ({ ...r }));
const open = () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  return db;
};

try {
  // 1. banco novo
  const db = open();
  apply(db);
  ok("migrações aplicam do zero", true, files.join(", "));
  ok("integrity_check", q(db, "PRAGMA integrity_check")[0].integrity_check === "ok");
  ok("foreign_key_check vazio", q(db, "PRAGMA foreign_key_check").length === 0);
  const tables = new Set(q(db, "SELECT name FROM sqlite_master WHERE type='table'").map((r) => r.name));
  for (const t of [
    "players",
    "divisions",
    "admin_permission_defaults",
    "admin_permission_overrides",
    "division_subadmins",
    "division_subadmin_permission_grants",
    "discord_link_codes",
    "division_waitlist",
    "division_allocation_state",
    "ban_requests",
    "notifications",
    "notification_recipients",
    "discord_outbox",
    "bot_heartbeat",
    "outbox",
    "events",
  ])
    ok(`tabela ${t}`, tables.has(t));
  ok("nenhuma tabela de backup restante", ![...tables].some((t) => t.startsWith("_mig_bk")));
  ok(
    "padrões de permissão todos DESLIGADOS",
    q(db, "SELECT count(*) n FROM admin_permission_defaults WHERE enabled=1")[0].n === 0,
  );
  ok(
    "nenhuma exceção/grant semeado",
    q(
      db,
      "SELECT (SELECT count(*) FROM admin_permission_overrides)+(SELECT count(*) FROM division_subadmin_permission_grants) n",
    )[0].n === 0,
  );
  const ddl = q(db, "SELECT sql FROM sqlite_master WHERE name='players'")[0].sql;
  ok("players.role aceita só PLAYER/ADMIN", /role"? IN \('PLAYER','ADMIN'\)/.test(ddl) && !/MODERATOR/.test(ddl));
  ok(
    "um único Fundador (índice parcial)",
    q(db, "SELECT 1 FROM sqlite_master WHERE name='players_one_founder'").length === 1,
  );

  // 2. legado: dados preservados
  const old = open();
  apply(old, (f) => f < "0002");
  const T = 1790000000000;
  old.exec(`INSERT INTO players (id,uid,nick,name,age,game_platform,comm_platform,auth_salt,auth_hash,role,is_founder,application_status,member_status,created_at) VALUES
    (1,'10000001','f','F',30,'PC','DISCORD','s','h','MODERATOR',1,'APPROVED','ACTIVE',${T}),(2,'10000002','m','M',20,'PC','DISCORD','s','h','MODERATOR',0,'APPROVED','ACTIVE',${T}),
    (3,'10000003','j','J',20,'PC','DISCORD','s','h','PLAYER',0,'PENDING','NOT_MEMBER',${T});
    INSERT INTO attempts (player_id, number, platform, state, queued_at) VALUES (3,1,'DISCORD','QUEUED',${T});
    INSERT INTO sessions (id_hash, player_id, created_at, last_seen_at) VALUES ('a',1,${T},${T}),('b',3,${T},${T});
    INSERT INTO events (at,type,scope,actor_id,player_id,subject_code,player_visible) VALUES (${T},'APPLICATION_RECEIVED','APPLICATION',1,3,'7DS-C0003',1);`);
  apply(old, (f) => f >= "0002");
  const n = (t) => q(old, `SELECT count(*) n FROM ${t}`)[0].n;
  ok("legado: jogadores preservados", n("players") === 3);
  ok("legado: tentativas preservadas (sem perda por CASCADE)", n("attempts") === 1);
  ok("legado: sessões preservadas", n("sessions") === 2);
  ok(
    "legado: vínculo dos eventos preservado",
    q(old, "SELECT player_id, actor_id FROM events")[0].player_id === 3 &&
      q(old, "SELECT actor_id FROM events")[0].actor_id === 1,
  );
  ok(
    "legado: MODERATOR -> ADMIN sem permissões",
    q(old, "SELECT role FROM players WHERE id=2")[0].role === "ADMIN" && n("admin_permission_overrides") === 0,
  );
  ok("legado: foreign_key_check vazio", q(old, "PRAGMA foreign_key_check").length === 0);
  ok("legado: integrity_check", q(old, "PRAGMA integrity_check")[0].integrity_check === "ok");
} catch (e) {
  ok("execução das migrações", false, String(e.message));
}
const failed = checks.filter((c) => !c.pass);
console.log(JSON.stringify({ ok: failed.length === 0, total: checks.length, failed: failed.length, checks }, null, 2));
process.exit(failed.length ? 1 : 0);
