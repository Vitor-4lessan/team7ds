export interface BotConfig {
  discordToken: string;
  botApiKey: string;
  guildId: string;
  /** Origem da API, sem barra final (ex.: https://team7ds.pages.dev). */
  apiUrl: string;
  /** Caminho do arquivo com os IDs de cargos/canais/divisões do Discord (fora do repositório). */
  idsPath: string;
}

export class ConfigError extends Error {}

/** Lê e valida as variáveis de ambiente. As mensagens citam só o NOME da variável, nunca o valor. */
export function loadConfig(env: Record<string, string | undefined> = process.env): BotConfig {
  const missing = ["DISCORD_TOKEN", "BOT_API_KEY", "GUILD_ID", "API_URL"].filter((k) => !env[k]?.trim());
  if (missing.length > 0) throw new ConfigError(`Variáveis ausentes: ${missing.join(", ")}.`);

  const guildId = env["GUILD_ID"]!.trim();
  if (!/^[0-9]{17,20}$/.test(guildId)) throw new ConfigError("GUILD_ID inválido (use só números).");

  let url: URL;
  try {
    url = new URL(env["API_URL"]!.trim());
  } catch {
    throw new ConfigError("API_URL inválida.");
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) {
    throw new ConfigError("API_URL deve usar https (http só em localhost).");
  }

  return {
    discordToken: env["DISCORD_TOKEN"]!.trim(),
    botApiKey: env["BOT_API_KEY"]!.trim(),
    guildId,
    apiUrl: url.origin,
    idsPath: env["DISCORD_IDS_PATH"]?.trim() || "./discord-ids.json",
  };
}
