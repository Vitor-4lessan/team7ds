import { describe, expect, it } from "vitest";
import { Client, setupFounder } from "./helpers";

const AUTH = { authorization: "Bearer chave-do-bot-de-teste" };
const bot = (c: Client, method: string, path: string, body?: unknown) =>
  c.call(method, path, body, { origin: null, headers: AUTH });

describe("API do bot: configuração", () => {
  it("config só com a chave; traz apenas os interruptores de automação (sem canal nem texto manual)", async () => {
    const c = new Client("198.18.0.1");
    expect((await c.get("/api/bot/config")).status).toBe(403);
    expect((await bot(c, "GET", "/api/bot/config")).json).toEqual({
      syncEnabled: true, // sincronização do Discord e registro técnico vêm ligados por padrão
      techLogEnabled: true,
    });
  });

  it("a configuração manual de boas-vindas não existe mais: chaves antigas são recusadas e a rota do relatório sumiu", async () => {
    const f = await setupFounder();
    for (const body of [
      { welcomeEnabled: true },
      { welcomeChannelId: "123456789012345678" },
      { welcomeText: "Bem-vindo, {usuario}!" },
    ])
      expect((await f.client.patch("/api/founder/settings", body)).status).toBe(400);
    const s = (await f.client.get("/api/founder/settings")).json;
    expect(s).not.toHaveProperty("welcomeEnabled");
    expect(s).not.toHaveProperty("welcomeText");
    expect((await bot(new Client("198.18.0.2"), "POST", "/api/bot/welcome-report", { result: "SENT" })).status).toBe(
      404,
    );
  });

  it("lista das divisões criadas pelo bot: só com a chave; vazia no começo", async () => {
    const c = new Client("198.18.0.3");
    expect((await c.get("/api/bot/discord/divisions")).status).toBe(403);
    expect((await bot(c, "GET", "/api/bot/discord/divisions")).json).toEqual({ divisions: [] });
  });
});
