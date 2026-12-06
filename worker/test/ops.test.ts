import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import deletePlayerSql from "../../scripts/delete-player.sql?raw";
import { login, one, openRecruitment, register, rows, setSlotLinks, setupFounder, sql } from "./helpers";

// Comando da seção 11 (virar o Fundador), com o UID trocado.
const BECOME_FOUNDER = (uid: string) =>
  `UPDATE players SET role='ADMIN', is_founder=1, member_status='ACTIVE', application_status='APPROVED', integration_status='CONFIRMED', member_since=strftime('%s','now')*1000 WHERE uid='${uid}' AND NOT EXISTS (SELECT 1 FROM players WHERE is_founder=1);`;

describe("operações do Fundador (seção 11)", () => {
  it("virar o Fundador: funciona uma única vez", async () => {
    await openRecruitment();
    await register("10000001");
    await register("10000002");
    const first = await env.DB.prepare(BECOME_FOUNDER("10000001")).run();
    expect(first.meta.changes).toBeGreaterThanOrEqual(1);
    const second = await env.DB.prepare(BECOME_FOUNDER("10000002")).run();
    expect(second.meta.changes).toBe(0);
    expect((await one("SELECT count(*) AS n FROM players WHERE is_founder = 1")).n).toBe(1);
    const c = await login("10000001");
    const me = (await c.get("/api/me")).json;
    expect(me).toMatchObject({ role: "ADMIN", isFounder: true });
    expect(me.permissions).toContain("founder");
    expect((await c.get("/api/founder/settings")).status).toBe(200);
  });

  it("excluir uma conta: a vaga vai para 'Aguardando liberação', o histórico fica sem vínculo e a pessoa pode se cadastrar de novo", async () => {
    const f = await setupFounder();
    await setSlotLinks([["WHATSAPP", 1]]);
    const p = await register("10000003");
    await f.client.post(`/api/staff/players/${p.id}/application`, { decision: "APPROVE" });
    expect((await p.client.get("/api/me")).json.evaluation.state).toBe("ASSIGNED");

    const script = deletePlayerSql.replaceAll("SEU_UID", "10000003");
    expect((script.match(/10000003/g) ?? []).length).toBe(3); // 2 do DELETE/UPDATE do jogador + 1 do UPDATE da vaga
    await env.DB.exec(
      script
        .split("\n")
        .filter((l: string) => !l.startsWith("--") && l.trim())
        .join(" "),
    );

    expect(await rows("SELECT id FROM players WHERE uid = '10000003'")).toHaveLength(0);
    expect(await rows("SELECT id FROM attempts WHERE player_id = ?", p.id)).toHaveLength(0);
    expect(await rows("SELECT id_hash FROM sessions WHERE player_id = ?", p.id)).toHaveLength(0);
    expect((await one("SELECT state FROM slots WHERE kind = 'WHATSAPP' AND position = 1")).state).toBe(
      "WAITING_RELEASE",
    );
    const ev = await rows<{ player_id: number | null; subject_code: string }>(
      "SELECT player_id, subject_code FROM events WHERE subject_code = ?",
      p.code,
    );
    expect(ev.length).toBeGreaterThan(0);
    expect(ev.every((e) => e.player_id === null)).toBe(true);
    expect((await p.client.get("/api/me")).status).toBe(401);

    const again = await register("10000003");
    expect(again.code).not.toBe(p.code);
  });

  it("o script de exclusão nunca apaga o Fundador", async () => {
    await setupFounder();
    await env.DB.exec(
      deletePlayerSql
        .replaceAll("SEU_UID", "10000001")
        .split("\n")
        .filter((l: string) => !l.startsWith("--") && l.trim())
        .join(" "),
    );
    expect((await one("SELECT count(*) AS n FROM players WHERE uid = '10000001'")).n).toBe(1);
    void sql;
  });
});
