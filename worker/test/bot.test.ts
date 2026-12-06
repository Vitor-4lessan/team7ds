import { describe, expect, it } from "vitest";
import { Client, rows, setupFounder } from "./helpers";

const AUTH = { authorization: "Bearer chave-do-bot-de-teste" };
const bot = (c: Client, method: string, path: string, body?: unknown) =>
  c.call(method, path, body, { origin: null, headers: AUTH });

describe("bot de boas-vindas", () => {
  it("config só com a chave; desligada por padrão", async () => {
    const c = new Client("198.18.0.1");
    expect((await c.get("/api/bot/config")).status).toBe(403);
    expect((await bot(c, "GET", "/api/bot/config")).json).toEqual({
      enabled: false,
      channelId: null,
      text: null,
      syncEnabled: true, // v2: sincronização do Discord e registro técnico vêm ligados por padrão
      techLogEnabled: true,
    });
  });

  it("ligar exige canal e texto; depois a config traz os dois", async () => {
    const f = await setupFounder();
    const r = await f.client.patch("/api/founder/settings", { welcomeEnabled: true });
    expect(r.status).toBe(400);
    expect(Object.keys(r.json.error.fields)).toEqual(expect.arrayContaining(["welcomeChannelId", "welcomeText"]));
    const bad = await f.client.patch("/api/founder/settings", {
      welcomeEnabled: true,
      welcomeChannelId: "abc",
      welcomeText: "Oi {usuario}",
    });
    expect(bad.status).toBe(400);
    const ok = await f.client.patch("/api/founder/settings", {
      welcomeEnabled: true,
      welcomeChannelId: "123456789012345678",
      welcomeText: "Bem-vindo, {usuario}!",
    });
    expect(ok.status).toBe(200);
    expect(ok.json).toMatchObject({ welcomeEnabled: true, welcomeLastResult: null });
    expect((await bot(new Client(), "GET", "/api/bot/config")).json).toEqual({
      enabled: true,
      channelId: "123456789012345678",
      text: "Bem-vindo, {usuario}!",
      syncEnabled: true,
      techLogEnabled: true,
    });
    expect((await f.client.patch("/api/founder/settings", { welcomeText: "x".repeat(501) })).status).toBe(400);
  });

  it("o relatório atualiza o último resultado; SENT repetido não gera evento, FAILED sempre gera", async () => {
    const f = await setupFounder();
    const c = new Client("198.18.0.2");
    expect((await f.client.get("/api/founder/settings")).json.welcomeLastResult).toBeNull();
    expect((await c.post("/api/bot/welcome-report", { result: "SENT" })).status).toBe(403); // sem chave
    for (let i = 0; i < 3; i++)
      expect((await bot(c, "POST", "/api/bot/welcome-report", { result: "SENT" })).status).toBe(200);
    expect(await rows("SELECT id FROM events WHERE type = 'WELCOME_RESULT'")).toHaveLength(1);
    expect((await f.client.get("/api/founder/settings")).json).toMatchObject({ welcomeLastResult: "SENT" });
    expect((await f.client.get("/api/founder/settings")).json.welcomeLastAt).toBeTruthy();
    await bot(c, "POST", "/api/bot/welcome-report", { result: "FAILED", detail: "sem permissão" });
    await bot(c, "POST", "/api/bot/welcome-report", { result: "FAILED" });
    expect(await rows("SELECT id FROM events WHERE type = 'WELCOME_RESULT'")).toHaveLength(3);
    expect((await f.client.get("/api/founder/settings")).json.welcomeLastResult).toBe("FAILED");
    await bot(c, "POST", "/api/bot/welcome-report", { result: "SENT" });
    expect(await rows("SELECT id FROM events WHERE type = 'WELCOME_RESULT'")).toHaveLength(4);
    expect((await bot(c, "POST", "/api/bot/welcome-report", { result: "TALVEZ" })).status).toBe(400);
  });
});
