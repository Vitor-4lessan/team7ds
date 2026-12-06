// Adaptador de discord.js para a porta do bot. É a ÚNICA parte que conhece a biblioteca (e a única sem teste de unidade:
// exige um servidor Discord real; ver docs/guia_teste_local_team7ds.md, seção "Teste real do bot").
import { type Client, type Guild, PermissionFlagsBits } from "discord.js";
import { DiscordError } from "../core/types.ts";
import type { DiscordPort, MemberSnapshot } from "../core/ports.ts";

const codeOf = (e: unknown): unknown => (e as { code?: unknown } | null)?.code;

export function createPort(client: Client, guildId: string): DiscordPort {
  const guild = async (): Promise<Guild> => client.guilds.cache.get(guildId) ?? (await client.guilds.fetch(guildId));
  const me = async (g: Guild) => g.members.me ?? (await g.members.fetchMe());

  return {
    async getMember(userId): Promise<MemberSnapshot | null> {
      const g = await guild();
      try {
        const m = await g.members.fetch(userId);
        return { id: m.id, roleIds: new Set(m.roles.cache.keys()) };
      } catch (e) {
        if (codeOf(e) === 10007 || codeOf(e) === 10013) return null; // não está no servidor
        throw e;
      }
    },
    async addRoles(userId, roleIds, reason) {
      const m = await (await guild()).members.fetch(userId);
      await m.roles.add(roleIds, reason);
    },
    async removeRoles(userId, roleIds, reason) {
      const m = await (await guild()).members.fetch(userId);
      await m.roles.remove(roleIds, reason);
    },
    async kick(userId, reason) {
      const m = await (await guild()).members.fetch(userId);
      await m.kick(reason);
    },
    async sendMessage(channelId, content, mentionUserId) {
      const ch = await (await guild()).channels.fetch(channelId);
      if (!ch || !ch.isTextBased() || !("send" in ch)) throw new DiscordError("UNKNOWN_CHANNEL");
      // só a pessoa citada pode ser mencionada; @everyone/@here e cargos ficam desligados
      await ch.send({ content, allowedMentions: { parse: [], users: mentionUserId ? [mentionUserId] : [] } });
    },
    async canManageRoles(roleIds) {
      const g = await guild();
      const bot = await me(g);
      if (!bot.permissions.has(PermissionFlagsBits.ManageRoles)) return false;
      return roleIds.every((id) => {
        const r = g.roles.cache.get(id);
        return Boolean(r) && !r!.managed && r!.position < bot.roles.highest.position;
      });
    },
    async canKick(userId) {
      const g = await guild();
      const bot = await me(g);
      if (!bot.permissions.has(PermissionFlagsBits.KickMembers)) return false;
      const m = await g.members.fetch(userId);
      return m.kickable;
    },
  };
}
