import { describe, expect, it } from "vitest";
import { keyFor, login, makeDivision, makeSubadmin, one, rows, setupFounder, register, sql, PASSWORD } from "./helpers";

const member = (uid: string) =>
  sql(
    `UPDATE players SET member_status='ACTIVE', application_status='APPROVED', integration_status='CONFIRMED',
       member_since=strftime('%s','now')*1000 WHERE uid=?`,
    uid,
  );

describe("incluir o outro contato (Perfil)", () => {
  it("só membro; exige a senha; um bloco completo por vez; vira BOTH e gera evento", async () => {
    await setupFounder();
    const a = await register("10000010", { comm: "WHATSAPP" });
    const body = async (extra: Record<string, unknown>, pass = PASSWORD) => ({
      key: await keyFor("10000010", pass),
      ...extra,
    });
    const discord = { discordDisplay: "Fulano", discordUsername: "fulano_99" };

    // ainda não é membro
    expect((await a.client.post("/api/me/contact", await body(discord))).status).toBe(403);

    await member("10000010");
    // senha errada
    expect((await a.client.post("/api/me/contact", await body(discord, "outra senha qualquer 999"))).status).toBe(401);
    // bloco incompleto e dois blocos de uma vez
    expect((await a.client.post("/api/me/contact", await body({ discordDisplay: "Fulano" }))).status).toBe(400);
    expect(
      (
        await a.client.post(
          "/api/me/contact",
          await body({ ...discord, whatsappName: "x y", whatsappNumber: "11912345678" }),
        )
      ).status,
    ).toBe(400);
    // já tem WhatsApp: não pode "incluir" de novo
    expect(
      (await a.client.post("/api/me/contact", await body({ whatsappName: "Zap", whatsappNumber: "11912345678" })))
        .status,
    ).toBe(409);

    const ok = await a.client.post("/api/me/contact", await body(discord));
    expect(ok.status).toBe(200);
    const row = await one("SELECT comm_platform, discord_display, discord_username FROM players WHERE uid='10000010'");
    expect(row).toMatchObject({ comm_platform: "BOTH", discord_display: "Fulano", discord_username: "fulano_99" });
    const me = (await a.client.get("/api/me")).json;
    expect(me.contacts.discord).toEqual({ display: "Fulano", username: "fulano_99" });
    expect(me.commPlatform).toBe("BOTH");
    expect(await rows("SELECT type, player_visible FROM events WHERE type = 'CONTACT_ADDED'")).toHaveLength(1);
    // agora já tem os dois
    expect((await a.client.post("/api/me/contact", await body(discord))).status).toBe(409);
  });

  it("quem só tinha Discord inclui o WhatsApp (número guardado só com dígitos)", async () => {
    await setupFounder();
    const a = await register("10000011", { comm: "DISCORD" });
    await member("10000011");
    const r = await a.client.post("/api/me/contact", {
      key: await keyFor("10000011"),
      whatsappName: "Zap Novo",
      whatsappNumber: "(11) 98888-7777",
    });
    expect(r.status).toBe(200);
    expect(await one("SELECT whatsapp_number, comm_platform FROM players WHERE uid='10000011'")).toEqual({
      whatsapp_number: "11988887777",
      comm_platform: "BOTH",
    });
  });
});

describe("troca de Discord pela administração", () => {
  async function linked(uid: string, divisionId: number | null, snow = "123456789012345678") {
    const p = await register(uid, { comm: "DISCORD" });
    await member(uid);
    if (divisionId) await sql("UPDATE players SET division_id = ? WHERE uid = ?", divisionId, uid);
    await sql(
      "UPDATE players SET discord_user_id = ?, discord_linked_at = 1, discord_sync_status = 'SYNCED' WHERE uid = ?",
      snow,
      uid,
    );
    return p;
  }

  it("Fundador troca: grava o novo Discord, pede o desvínculo ao bot e invalida códigos abertos", async () => {
    const f = await setupFounder();
    const p = await linked("10000020", null);
    await sql(
      "INSERT INTO discord_link_codes (player_id, code_hash, expires_at, created_at) VALUES (?, 'h', 9999999999999, 1)",
      p.id,
    );
    const r = await f.client.put(`/api/manage/members/${p.id}/discord`, {
      discordDisplay: "Novo Nome",
      discordUsername: "novo_user",
    });
    expect(r.status).toBe(200);
    expect(
      await one("SELECT discord_display, discord_username, discord_sync_status FROM players WHERE id=?", p.id),
    ).toEqual({
      discord_display: "Novo Nome",
      discord_username: "novo_user",
      discord_sync_status: "UNLINK_PENDING",
    });
    expect(await one("SELECT invalidated_at FROM discord_link_codes WHERE player_id=?", p.id)).not.toEqual({
      invalidated_at: null,
    });
    expect(
      await rows("SELECT id FROM discord_outbox WHERE kind='RECONCILE_MEMBER' AND player_id=?", p.id),
    ).toHaveLength(1);
    expect(await rows("SELECT id FROM events WHERE type='DISCORD_CHANGED' AND player_id=?", p.id)).toHaveLength(1);
  });

  it("Subadmin só troca de quem é da divisão dele e com a permissão; jogador comum nunca", async () => {
    await setupFounder();
    const d1 = await makeDivision("Alfa");
    const d2 = await makeDivision("Beta");
    const mine = await linked("10000030", d1, "123456789012345671");
    const other = await linked("10000031", d2, "123456789012345672");
    await register("10000032");
    await makeSubadmin("10000032", d1, "manageDivisionMemberFlags");
    const sub = await login("10000032");
    const body = { discordDisplay: "Novo Nome", discordUsername: "novo_user" };
    expect((await sub.put(`/api/manage/members/${other.id}/discord`, body)).status).toBe(403);
    expect((await sub.put(`/api/manage/members/${mine.id}/discord`, body)).status).toBe(200);
    // sem a permissão
    await register("10000033");
    await makeSubadmin("10000033", d1);
    expect((await (await login("10000033")).put(`/api/manage/members/${mine.id}/discord`, body)).status).toBe(403);
    // jogador comum
    expect((await mine.client.put(`/api/manage/members/${other.id}/discord`, body)).status).toBe(403);
  });

  it("não troca o Discord do Fundador nem de quem não é membro; valida os dois campos", async () => {
    const f = await setupFounder();
    const p = await register("10000040", { comm: "DISCORD" });
    const body = { discordDisplay: "Novo Nome", discordUsername: "novo_user" };
    expect((await f.client.put(`/api/manage/members/${p.id}/discord`, body)).status).toBe(409); // ainda não é membro
    expect((await f.client.put(`/api/manage/members/${f.id}/discord`, body)).status).toBe(403);
    await member("10000040");
    expect((await f.client.put(`/api/manage/members/${p.id}/discord`, { discordDisplay: "x" })).status).toBe(400);
    // quem não tinha Discord e passa a ter (sem vínculo para desfazer)
    const w = await register("10000041", { comm: "WHATSAPP" });
    await member("10000041");
    expect((await f.client.put(`/api/manage/members/${w.id}/discord`, body)).status).toBe(200);
    expect(await one("SELECT comm_platform FROM players WHERE id=?", w.id)).toEqual({ comm_platform: "BOTH" });
    expect(
      await rows("SELECT id FROM discord_outbox WHERE kind='RECONCILE_MEMBER' AND player_id=?", w.id),
    ).toHaveLength(0);
  });
});
