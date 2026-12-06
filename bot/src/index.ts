import { readFileSync } from "node:fs";
import { Client, Events, GatewayIntentBits, MessageFlags, SlashCommandBuilder } from "discord.js";
import { ConfigError, loadConfig } from "./config.ts";
import { createApiV2 } from "./core/client.ts";
import { createGatewayHandlers } from "./core/gateway.ts";
import { parseIds } from "./core/ids.ts";
import { handleLink } from "./core/link-command.ts";
import { createLoop, mapError } from "./core/loop.ts";
import { createPort } from "./discord/adapter.ts";

const VERSION = "2.0.0";

const LOGIN_FAIL_EXIT_DELAY_MS = 5 * 60_000;

function main(): void {
  let config;
  try {
    config = loadConfig();
  } catch (err) {
    console.error(err instanceof ConfigError ? err.message : "Configuração inválida.");
    process.exit(1);
  }

  // IDs do Discord (cargos/canais/divisões): ausentes ou de exemplo => o bot sobe em modo DEGRADED e as tarefas afetadas falham com CONFIG_MISSING.
  let rawIds: unknown = {};
  try {
    rawIds = JSON.parse(readFileSync(config.idsPath, "utf8"));
  } catch {
    console.warn(`Arquivo de IDs (${config.idsPath}) ausente ou inválido: modo DEGRADED.`);
  }
  const { ids, problems } = parseIds(rawIds, config.guildId);

  // Intents mínimos: Guilds e GuildMembers (privilegiado: ligue "Server Members Intent" no Portal).
  const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers] });
  const port = createPort(client, config.guildId);
  const api = createApiV2(config);
  const startedAt = Date.now();
  const loop = createLoop({
    api,
    exec: {
      port,
      ids,
      settings: async () => {
        const r = await api.settings();
        return r.ok ? r.value : null;
      },
      reportWelcome: (res, d) => api.welcomeReport(res, d),
    },
    guildId: config.guildId,
    botId: `bot-${process.pid}`,
    version: VERSION,
    startedAt,
    idsProblems: problems,
  });
  const gateway = createGatewayHandlers({ api, ids, port });

  client.once(Events.ClientReady, async (c) => {
    console.info(`Bot conectado como ${c.user.tag}.`);
    try {
      const cmd = new SlashCommandBuilder()
        .setName("vincular")
        .setDescription("Vincula seu Discord à sua conta do site 7DS")
        .addStringOption((o) =>
          o
            .setName("codigo")
            .setDescription("Código gerado na sua página do site")
            .setRequired(true)
            .setMinLength(8)
            .setMaxLength(8),
        );
      await (await c.guilds.fetch(config.guildId)).commands.create(cmd);
    } catch {
      console.error("Não consegui registrar o comando /vincular (confira o escopo applications.commands do convite).");
    }
    loop.run().catch(() => console.error("Laço do bot encerrou com erro."));
  });

  client.on(Events.InteractionCreate, async (i) => {
    if (!i.isChatInputCommand() || i.commandName !== "vincular" || i.guildId !== config.guildId) return;
    const text = await handleLink(api, i.user.id, i.options.getString("codigo", true)).catch(
      () => "Erro inesperado. Tente novamente.",
    );
    await i.reply({ content: text, flags: MessageFlags.Ephemeral }).catch(() => undefined);
  });

  client.on(Events.GuildMemberUpdate, (before, after) => {
    gateway
      .onMemberUpdate({
        guildId: after.guild.id,
        userId: after.id,
        bot: after.user.bot,
        before: before.partial ? null : new Set(before.roles.cache.keys()),
        after: new Set(after.roles.cache.keys()),
      })
      .catch((e) => console.error(`Erro ao tratar mudança de cargo: ${mapError(e)}`));
  });
  client.on(Events.GuildMemberRemove, (m) => {
    gateway.onMemberRemove(m.guild.id, m.id, m.user.bot).catch(() => undefined);
  });
  client.on(Events.Error, () => console.error("Erro no cliente do Discord."));

  const shutdown = () => {
    loop.stop();
    void client.destroy().finally(() => process.exit(0));
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);

  client.login(config.discordToken).catch(() => {
    console.error("Não foi possível entrar no Discord (confira DISCORD_TOKEN e o intent Server Members).");
    // Espera antes de sair: um host que reinicia o processo em laço gastaria o limite de 1.000 IDENTIFY por 24 h do Discord
    // (estourar reinicia o token do bot). Com 5 min entre tentativas são no máximo 288 por dia.
    setTimeout(() => process.exit(1), LOGIN_FAIL_EXIT_DELAY_MS);
  });
}

main();
