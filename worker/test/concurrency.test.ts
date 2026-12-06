import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { fillSlots } from "../modules/evaluation/fill";
import { one, register, rows, setSlotLinks, setupFounder, slotId, sql } from "./helpers";

const statuses = (rs: Array<{ status: number }>) => rs.map((r) => r.status).sort();

describe("concorrência: exatamente um vence, os outros recebem 409", () => {
  it("a mesma aprovação de cadastro", async () => {
    const f = await setupFounder();
    const p = await register("10000003");
    const results = await Promise.all(
      Array.from({ length: 6 }, () => f.client.post(`/api/staff/players/${p.id}/application`, { decision: "APPROVE" })),
    );
    expect(statuses(results)).toEqual([200, 409, 409, 409, 409, 409]);
    expect(results.filter((r) => r.status === 409).every((r) => r.json.error.code === "STATE_CHANGED")).toBe(true);
    expect(await rows("SELECT id FROM attempts WHERE player_id = ?", p.id)).toHaveLength(1);
    expect(await rows("SELECT type FROM events WHERE type = 'APPLICATION_APPROVED'")).toHaveLength(1);
  });

  it("o mesmo resultado de teste", async () => {
    const f = await setupFounder();
    await setSlotLinks([["WHATSAPP", 1]]);
    const p = await register("10000003");
    await f.client.post(`/api/staff/players/${p.id}/application`, { decision: "APPROVE" });
    const attempt = (await p.client.get("/api/me")).json.evaluation.attemptId;
    const results = await Promise.all(
      (["APPROVED", "REJECTED", "ABSENT", "APPROVED"] as const).map((result) =>
        f.client.post(`/api/staff/attempts/${attempt}/result`, { result }),
      ),
    );
    expect(statuses(results)).toEqual([200, 409, 409, 409]);
    expect(await rows("SELECT type FROM events WHERE type LIKE 'RESULT_%'")).toHaveLength(1);
    expect((await rows("SELECT type FROM events WHERE type = 'MEMBER_CREATED'")).length).toBeLessThanOrEqual(1);
  });

  it("a mesma liberação de vaga", async () => {
    const f = await setupFounder();
    await setSlotLinks([["DISCORD", 1]]);
    const p = await register("10000003", { comm: "DISCORD" });
    await f.client.post(`/api/staff/players/${p.id}/application`, { decision: "APPROVE" });
    const attempt = (await p.client.get("/api/me")).json.evaluation.attemptId;
    await f.client.post(`/api/staff/attempts/${attempt}/result`, { result: "REJECTED" });
    const sid = await slotId("DISCORD", 1);
    const results = await Promise.all(
      Array.from({ length: 5 }, () => f.client.post(`/api/manage/slots/${sid}/release`)),
    );
    expect(statuses(results)).toEqual([200, 409, 409, 409, 409]);
    expect(await rows("SELECT id FROM events WHERE type = 'SLOT_RELEASED'")).toHaveLength(1);
  });

  it("várias execuções de fillSlots para a mesma vaga: nunca duas pessoas", async () => {
    const f = await setupFounder();
    const people = [];
    for (let i = 0; i < 4; i++) people.push(await register(`3000000${i}`));
    for (const p of people) await f.client.post(`/api/staff/players/${p.id}/application`, { decision: "APPROVE" });
    // Todos na fila, nenhuma vaga com link.
    expect(await rows("SELECT id FROM attempts WHERE state = 'QUEUED'")).toHaveLength(4);
    await setSlotLinks([["WHATSAPP", 1]]);
    const filled = await Promise.all(Array.from({ length: 6 }, () => fillSlots(env.DB, "WHATSAPP")));
    expect(filled.reduce((a, b) => a + b, 0)).toBe(1);
    const assigned = await rows<{ slot_id: number; player_id: number }>(
      "SELECT slot_id, player_id FROM attempts WHERE state = 'ASSIGNED'",
    );
    expect(assigned).toHaveLength(1);
    // A cabeça da fila (quem espera há mais tempo) é quem recebeu a vaga.
    expect(assigned[0]!.player_id).toBe(people[0]!.id);
    expect(await rows("SELECT id FROM attempts WHERE state = 'QUEUED'")).toHaveLength(3);
  });

  it("vários candidatos e várias vagas: cada vaga recebe uma pessoa, na ordem de espera", async () => {
    const f = await setupFounder();
    const people = [];
    for (let i = 0; i < 7; i++) people.push(await register(`4000000${i}`));
    for (const p of people) await f.client.post(`/api/staff/players/${p.id}/application`, { decision: "APPROVE" });
    await setSlotLinks([
      ["WHATSAPP", 1],
      ["WHATSAPP", 2],
      ["WHATSAPP", 3],
      ["WHATSAPP", 4],
      ["WHATSAPP", 5],
    ]);
    await Promise.all(Array.from({ length: 4 }, () => fillSlots(env.DB, "WHATSAPP")));
    const assigned = await rows<{ slot_id: number; player_id: number }>(
      "SELECT slot_id, player_id FROM attempts WHERE state = 'ASSIGNED' ORDER BY player_id",
    );
    expect(assigned).toHaveLength(5);
    expect(new Set(assigned.map((a) => a.slot_id)).size).toBe(5);
    expect(assigned.map((a) => a.player_id)).toEqual(people.slice(0, 5).map((p) => p.id));
    expect(await rows("SELECT id FROM slots WHERE kind='WHATSAPP' AND state = 'OCCUPIED'")).toHaveLength(5);
  });

  it("várias movimentações para uma divisão com 1 vaga: uma vence, a outra é CAPACITY_EXCEEDED e nada muda", async () => {
    const f = await setupFounder();
    const a = await register("10000002");
    const b = await register("10000003");
    await sql("UPDATE players SET member_status='ACTIVE' WHERE id IN (?, ?)", a.id, b.id);
    const div = (await f.client.post("/api/manage/divisions", { name: "Alfa", capacity: 1 })).json;
    const results = await Promise.all([
      f.client.post("/api/manage/divisions/move", { toDivisionId: div.id, playerIds: [a.id] }),
      f.client.post("/api/manage/divisions/move", { toDivisionId: div.id, playerIds: [b.id] }),
    ]);
    expect(statuses(results)).toEqual([200, 409]);
    expect(results.find((r) => r.status === 409)!.json.error.code).toBe("CAPACITY_EXCEEDED");
    expect((await one("SELECT count(*) AS n FROM players WHERE division_id = ?", div.id)).n).toBe(1);
  });

  it("o mesmo cadastro enviado várias vezes ao mesmo tempo: uma conta só", async () => {
    await setupFounder();
    const { applyBody, Client } = await import("./helpers");
    const body = await applyBody("10000050");
    const results = await Promise.all(
      Array.from({ length: 5 }, (_, i) => new Client(`203.0.113.${100 + i}`).post("/api/applications", body)),
    );
    expect(statuses(results)).toEqual([201, 409, 409, 409, 409]);
    expect(results.filter((r) => r.status === 409).every((r) => r.json.error.code === "UID_TAKEN")).toBe(true);
    expect(await rows("SELECT id FROM players WHERE uid = '10000050'")).toHaveLength(1);
  });
});
