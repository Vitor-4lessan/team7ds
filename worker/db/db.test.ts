import { env } from "cloudflare:workers";
import { sql } from "drizzle-orm";
import { sqlf } from "./sqlf";
import { describe, expect, it } from "vitest";
import { getDb, guardStmt, runBatch, schema } from "./client";
import { ApiError } from "../lib/http-error";

const db = () => getDb(env.DB);

async function addPlayer(uid: string, extra: Partial<typeof schema.players.$inferInsert> = {}) {
  await db()
    .insert(schema.players)
    .values({
      uid,
      nick: `nick${uid}`,
      name: "Nome",
      age: 20,
      gamePlatform: "PC",
      commPlatform: "WHATSAPP",
      authSalt: "s",
      authHash: "h",
      createdAt: Date.now(),
      ...extra,
    });
  const row = await db()
    .select()
    .from(schema.players)
    .where(sql`uid = ${uid}`)
    .get();
  return row!;
}

describe("banco: migrações e sementes", () => {
  it("cria as 10 vagas e a linha única de configurações (recrutamento fechado)", async () => {
    const slots = await db().select().from(schema.slots);
    expect(slots).toHaveLength(10);
    expect(slots.filter((s) => s.kind === "WHATSAPP")).toHaveLength(5);
    expect(slots.every((s) => s.state === "AVAILABLE" && s.enabled === 1 && s.inviteUrl === null)).toBe(true);
    const s = await db().select().from(schema.settings).get();
    expect(s?.recruitmentOpen).toBe(0);
    expect(s?.discordInviteUrl).toBe("https://discord.gg/qfExskmNHA");
    expect(s?.whatsappCommunityUrl).toBe("https://chat.whatsapp.com/IwGVMwis7TO42GHUQnNp3x");
    expect(s?.adminVisibleFields).toBe("[]");
  });
});

describe("banco: guarda e lote atômico", () => {
  it("o lote desfaz tudo quando a guarda falha", async () => {
    const p = await addPlayer("10000001");
    await expect(
      runBatch(env.DB, [
        guardStmt(sqlf`(SELECT nick FROM players WHERE id = ${p.id}) = 'outro'`),
        sqlf`UPDATE players SET nick = 'mudou' WHERE id = ${p.id}`,
      ]),
    ).rejects.toMatchObject({ code: "STATE_CHANGED" });
    const after = await db()
      .select()
      .from(schema.players)
      .where(sql`id = ${p.id}`)
      .get();
    expect(after?.nick).toBe("nick10000001");
  });

  it("aplica o lote quando a guarda passa e a tabela guard continua vazia", async () => {
    const p = await addPlayer("10000002");
    await runBatch(env.DB, [
      guardStmt(sqlf`(SELECT nick FROM players WHERE id = ${p.id}) = 'nick10000002'`),
      sqlf`UPDATE players SET nick = 'mudou' WHERE id = ${p.id}`,
    ]);
    const after = await db()
      .select()
      .from(schema.players)
      .where(sql`id = ${p.id}`)
      .get();
    expect(after?.nick).toBe("mudou");
    expect((await db().select().from(schema.guard)).length).toBe(0);
  });
});

describe("banco: integridade", () => {
  it("UID repetido vira UID_TAKEN", async () => {
    await addPlayer("10000003");
    await expect(
      runBatch(env.DB, [
        sqlf`INSERT INTO players (uid, nick, name, age, game_platform, comm_platform, auth_salt, auth_hash, created_at)
             VALUES ('10000003', 'x1', 'Nome', 20, 'PC', 'WHATSAPP', 's', 'h', 1)`,
      ]),
    ).rejects.toMatchObject({ code: "UID_TAKEN" });
  });

  it("gatilhos de capacidade: transferência em grupo é tudo ou nada", async () => {
    await db().insert(schema.divisions).values({ name: "Alfa", capacity: 1 });
    const d = await db().select().from(schema.divisions).get();
    const a = await addPlayer("10000004", { memberStatus: "ACTIVE" });
    const b = await addPlayer("10000005", { memberStatus: "ACTIVE" });
    await expect(
      runBatch(env.DB, [sqlf`UPDATE players SET division_id = ${d!.id} WHERE id IN (${a.id}, ${b.id})`]),
    ).rejects.toMatchObject({ code: "CAPACITY_EXCEEDED" });
    const rows = await db().select().from(schema.players);
    expect(rows.every((r) => r.divisionId === null)).toBe(true);
  });

  it("histórico é imutável, mas aceita anular player_id", async () => {
    const p = await addPlayer("10000006");
    await db()
      .insert(schema.events)
      .values({ at: 1, type: "APPLICATION_RECEIVED", scope: "APPLICATION", playerId: p.id });
    await expect(env.DB.prepare("DELETE FROM events").run()).rejects.toThrow(/EVENTS_IMMUTABLE/);
    await expect(env.DB.prepare("UPDATE events SET type = 'X'").run()).rejects.toThrow(/EVENTS_IMMUTABLE/);
    await env.DB.prepare("DELETE FROM players WHERE id = ?").bind(p.id).run();
    const ev = await db().select().from(schema.events).get();
    expect(ev?.playerId).toBeNull();
  });

  it("ApiError é preservado pelo mapa de erros", () => {
    expect(new ApiError("NOT_FOUND").status).toBe(404);
  });
});
