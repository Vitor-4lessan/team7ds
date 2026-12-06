import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "./config.ts";

const GUILD = "123456789012345678";

describe("loadConfig", () => {
  const base = { DISCORD_TOKEN: "t", BOT_API_KEY: "k", GUILD_ID: GUILD, API_URL: "https://site.example/" };

  it("aceita a configuração completa e normaliza a URL", () => {
    expect(loadConfig(base).apiUrl).toBe("https://site.example");
  });

  it("recusa variáveis ausentes, citando só o nome", () => {
    expect(() => loadConfig({ ...base, DISCORD_TOKEN: "" })).toThrow(/DISCORD_TOKEN/);
    try {
      loadConfig({ ...base, BOT_API_KEY: "", DISCORD_TOKEN: "segredo-que-nao-pode-vazar" });
    } catch (e) {
      expect((e as Error).message).not.toContain("segredo-que-nao-pode-vazar");
    }
  });

  it("recusa GUILD_ID inválido e http fora de localhost", () => {
    expect(() => loadConfig({ ...base, GUILD_ID: "abc" })).toThrow(ConfigError);
    expect(() => loadConfig({ ...base, API_URL: "http://site.example" })).toThrow(ConfigError);
    expect(loadConfig({ ...base, API_URL: "http://localhost:5173" }).apiUrl).toBe("http://localhost:5173");
  });
});
