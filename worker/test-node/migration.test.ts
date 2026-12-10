import { describe, expect, it } from "vitest";
import { FakeD1, applyMigrations, migrationFiles, newDb } from "./d1-shim";
import { ADMIN_PERMISSIONS } from "../../shared/constants";

const T = 1_790_000_000_000;
const q = (db: FakeD1, s: string) =>
  db.raw
    .prepare(s)
    .all()
    .map((r) => ({ ...(r as object) })) as Array<Record<string, any>>;

const ATT =
  "SELECT id, player_id, number, platform, state, slot_id, queued_at, assigned_at, joined_marked_at, result_at, result_by FROM attempts";

function legacy(): FakeD1 {
  const db = new FakeD1();
  applyMigrations(db, (f) => f < "0002");
  db.exec(`
    INSERT INTO divisions (name, capacity) VALUES ('1ª', 30), ('2ª', 30);
    INSERT INTO players (id, uid, nick, name, age, game_platform, comm_platform, auth_salt, auth_hash, role, is_founder, application_status, member_status, member_since, integration_status, division_id, created_at) VALUES
     (1,'10000001','fund','F',30,'PC','DISCORD','s','h','MODERATOR',1,'APPROVED','ACTIVE',${T},'CONFIRMED',NULL,${T}),
     (2,'10000002','mod2','M2',25,'PC','DISCORD','s','h','MODERATOR',0,'APPROVED','ACTIVE',${T},'CONFIRMED',1,${T}),
     (3,'10000003','adm3','A3',22,'MOBILE','WHATSAPP','s','h','ADMIN',0,'APPROVED','ACTIVE',${T},'CONFIRMED',1,${T}),
     (4,'10000004','jog4','J4',20,'PC','BOTH','s','h','PLAYER',0,'APPROVED','ACTIVE',${T},'PENDING',2,${T}),
     (5,'10000005','jog5','J5',20,'PC','DISCORD','s','h','PLAYER',0,'PENDING','NOT_MEMBER',NULL,'NOT_APPLICABLE',NULL,${T}),
     (6,'10000006','dup6','F2',20,'PC','DISCORD','s','h','MODERATOR',1,'APPROVED','ACTIVE',${T},'CONFIRMED',NULL,${T});
    INSERT INTO attempts (id, player_id, number, platform, state, slot_id, queued_at, assigned_at, result_at, result_by) VALUES
     (1,4,1,'DISCORD','APPROVED',1,${T},${T},${T},2), (2,5,1,'DISCORD','QUEUED',NULL,${T},NULL,NULL,NULL);
    INSERT INTO sessions (id_hash, player_id, created_at, last_seen_at) VALUES ('h1',1,${T},${T}),('h2',4,${T},${T});
    INSERT INTO events (at,type,scope,actor_id,player_id,subject_code,player_visible) VALUES
     (${T},'APPLICATION_RECEIVED','APPLICATION',NULL,4,'7DS-C0004',1),(${T},'APPLICATION_APPROVED','APPLICATION',1,4,'7DS-C0004',1),(${T},'SETTINGS_CHANGED','SYSTEM',1,NULL,NULL,0);
  `);
  return db;
}

describe("migração 0002 sobre um banco legado (SQLite real, FKs ligadas)", () => {
  it("existem as migrações em ordem", () => {
    expect(migrationFiles().map((f) => f.slice(0, 4))).toEqual(["0000", "0001", "0002", "0003", "0004", "0005"]);
  });
  it("0004 recria a fila do Discord sem perder tarefas e aceita os tipos novos", () => {
    const db = new FakeD1();
    applyMigrations(db, (f) => f < "0004");
    db.exec(
      `INSERT INTO discord_outbox (kind, payload, dedupe_key, status, next_try_at, not_before_at, created_at, updated_at)
       VALUES ('SEND_MESSAGE', '{}', 'a', 'PENDING', 1, 1, 1, 1), ('SEND_MESSAGE', '{}', 'b', 'SENT', 1, 1, 1, 1)`,
    );
    expect(() =>
      db.exec(
        `INSERT INTO discord_outbox (kind, payload, dedupe_key, next_try_at, not_before_at, created_at, updated_at) VALUES ('DIVISION_CREATE', '{}', 'x', 1, 1, 1, 1)`,
      ),
    ).toThrow(); // antes: tipo desconhecido
    applyMigrations(db, (f) => f === "0004_discord_division_structure.sql" || f.startsWith("0004"));
    expect(q(db, "SELECT dedupe_key, status FROM discord_outbox ORDER BY id")).toEqual([
      { dedupe_key: "a", status: "PENDING" },
      { dedupe_key: "b", status: "SENT" },
    ]);
    db.exec(
      `INSERT INTO discord_outbox (kind, payload, dedupe_key, next_try_at, not_before_at, created_at, updated_at) VALUES ('DIVISION_CREATE', '{}', 'x', 1, 1, 1, 1), ('DIVISION_DELETE', '{}', 'y', 1, 1, 1, 1)`,
    );
    // o dedupe de tarefas ativas continua valendo
    expect(() =>
      db.exec(
        `INSERT INTO discord_outbox (kind, payload, dedupe_key, next_try_at, not_before_at, created_at, updated_at) VALUES ('DIVISION_CREATE', '{}', 'x', 1, 1, 1, 1)`,
      ),
    ).toThrow();
    expect(q(db, "SELECT count(*) AS n FROM discord_divisions")[0]!.n).toBe(0);
  });
  it("não perde jogadores, tentativas, sessões nem a ligação dos eventos (DROP TABLE faria CASCADE/SET NULL)", () => {
    const db = legacy();
    const before = {
      att: q(db, ATT),
      ses: q(db, "SELECT * FROM sessions"),
      ev: q(db, "SELECT id, player_id, actor_id FROM events"),
    };
    applyMigrations(db, (f) => f >= "0002");
    expect(q(db, ATT)).toEqual(before.att);
    expect(q(db, "SELECT * FROM sessions")).toEqual(before.ses);
    expect(q(db, "SELECT id, player_id, actor_id FROM events")).toEqual(before.ev);
    expect(q(db, "SELECT count(*) n FROM players")[0]!.n).toBe(6);
    expect(q(db, "PRAGMA foreign_key_check")).toEqual([]);
    expect(q(db, "PRAGMA integrity_check")[0]!.integrity_check).toBe("ok");
  });
  it("MODERATOR vira ADMIN SEM nenhuma permissão; exatamente um Fundador sobrevive; divisões antigas não ligam a distribuição automática", () => {
    const db = legacy();
    applyMigrations(db, (f) => f >= "0002");
    expect(
      q(db, "SELECT id, role, is_founder f FROM players ORDER BY id").map((r) => `${r.id}:${r.role}:${r.f}`),
    ).toEqual(["1:ADMIN:1", "2:ADMIN:0", "3:ADMIN:0", "4:PLAYER:0", "5:PLAYER:0", "6:ADMIN:0"]);
    expect(q(db, "SELECT count(*) n FROM admin_permission_defaults WHERE enabled = 1")[0]!.n).toBe(0);
    expect(q(db, "SELECT count(*) n FROM admin_permission_defaults")[0]!.n).toBe(ADMIN_PERMISSIONS.length);
    expect(q(db, "SELECT count(*) n FROM admin_permission_overrides")[0]!.n).toBe(0);
    expect(q(db, "SELECT count(*) n FROM division_subadmins")[0]!.n).toBe(0);
    expect(
      q(db, "SELECT auto_allocation_enabled a, auto_allocation_order o FROM divisions ORDER BY id").map(
        (r) => `${r.a}:${r.o}`,
      ),
    ).toEqual(["0:1", "0:2"]);
  });
  it("flags, vínculo e demais colunas novas começam vazios/falsos", () => {
    const db = legacy();
    applyMigrations(db, (f) => f >= "0002");
    expect(
      q(
        db,
        "SELECT count(*) n FROM players WHERE in_game_clan + whatsapp_joined + discord_joined + game_tag_applied > 0 OR discord_user_id IS NOT NULL",
      )[0]!.n,
    ).toBe(0);
  });
  it("migração é aplicável do zero também (banco novo)", () => {
    const db = newDb();
    expect(q(db, "SELECT count(*) n FROM admin_permission_defaults")[0]!.n).toBe(ADMIN_PERMISSIONS.length);
    expect(q(db, "SELECT count(*) n FROM players")[0]!.n).toBe(0);
  });
  it("catálogo do SQL = catálogo do TypeScript (CHECK fechado)", () => {
    const db = newDb();
    for (const code of ADMIN_PERMISSIONS)
      expect(q(db, `SELECT 1 FROM admin_permission_defaults WHERE permission_code='${code}'`)).toHaveLength(1);
  });
  it("planilha: a outbox aceita DIVISION e os gatilhos geram linhas de divisão/membro/evento", () => {
    const db = newDb();
    db.exec(`INSERT INTO divisions (name, capacity) VALUES ('A', 10)`);
    expect(q(db, "SELECT kind FROM outbox WHERE kind='DIVISION'")).toHaveLength(1);
    expect(() =>
      db.raw.exec(`INSERT INTO outbox (kind, ref, dedupe_key, next_try_at) VALUES ('OUTRO','x','x',0)`),
    ).toThrow();
  });
  it("eventos técnicos (SHEET_/DISCORD_SYNC_/DISCORD_JOB_) não vão para o histórico da planilha", () => {
    const db = newDb();
    for (const t of ["SHEET_FAILED", "DISCORD_SYNC_FAILED", "DISCORD_JOB_DEAD", "PERMISSION_GRANTED"])
      db.exec(`INSERT INTO events (at,type,scope,player_visible) VALUES (1,'${t}','SYSTEM',0)`);
    expect(q(db, "SELECT ref FROM outbox WHERE kind='EVENT'")).toHaveLength(1);
  });
  it("exclusão de conta (script do Fundador) não deixa linhas órfãs nas tabelas novas", () => {
    const db = newDb();
    db.exec(`INSERT INTO players (id,uid,nick,name,age,game_platform,comm_platform,auth_salt,auth_hash,role,is_founder,application_status,member_status,created_at)
             VALUES (1,'10000001','f','F',30,'PC','DISCORD','s','h','ADMIN',1,'APPROVED','ACTIVE',1),(2,'10000002','a','A',30,'PC','DISCORD','s','h','ADMIN',0,'APPROVED','ACTIVE',1)`);
    db.exec(`INSERT INTO admin_permission_overrides VALUES (2,'viewMembers','ALLOW',1,1,1)`);
    db.exec(`INSERT INTO discord_link_codes (player_id, code_hash, expires_at, created_at) VALUES (2,'h',1,1)`);
    db.exec(`DELETE FROM players WHERE id = 2`);
    expect(q(db, "SELECT count(*) n FROM admin_permission_overrides")[0]!.n).toBe(0);
    expect(q(db, "SELECT count(*) n FROM discord_link_codes")[0]!.n).toBe(0);
    expect(q(db, "PRAGMA foreign_key_check")).toEqual([]);
  });
});
