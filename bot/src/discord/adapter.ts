// Adaptador de discord.js para a porta do bot. É a ÚNICA parte que conhece a biblioteca (e a única sem teste de unidade:
// exige um servidor Discord real; ver docs/guia_teste_local_team7ds.md, seção "Teste real do bot").
import { ChannelType, type Client, type Guild, type OverwriteResolvable, PermissionFlagsBits } from "discord.js";
import { DiscordError, type DivisionStructure } from "../core/types.ts";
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
    async createDivisionStructure({ name, subadminChannelId }): Promise<DivisionStructure> {
      const g = await guild();
      const bot = await me(g);
      const need = [PermissionFlagsBits.ManageRoles, PermissionFlagsBits.ManageChannels];
      if (!need.every((p) => bot.permissions.has(p))) throw new DiscordError("MISSING_PERMISSIONS");
      const base = name.slice(0, 60);
      const reason = "Team7DS: divisão criada no site";
      await g.roles.fetch();
      await g.channels.fetch();
      // Reaproveita o que uma tentativa anterior já criou (nomes fixos), para a tarefa poder repetir sem duplicar.
      const role = async (n: string) =>
        g.roles.cache.find((r) => r.name === n && !r.managed) ??
        (await g.roles.create({ name: n, permissions: [], mentionable: false, reason }));
      const memberRole = await role(`${base} · Membros`);
      const subRole = await role(`${base} · Subadmins`);
      const visible = [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.Connect,
        PermissionFlagsBits.Speak,
      ];
      // A categoria é visível só para os dois cargos (e para o próprio bot); os canais herdam as mesmas regras.
      const overwrites: OverwriteResolvable[] = [
        { id: g.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
        { id: memberRole.id, allow: visible },
        { id: subRole.id, allow: visible },
        {
          id: bot.id,
          allow: [...visible, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageRoles],
        },
      ];
      const category =
        g.channels.cache.find((c) => c.type === ChannelType.GuildCategory && c.name === base) ??
        (await g.channels.create({
          name: base,
          type: ChannelType.GuildCategory,
          permissionOverwrites: overwrites,
          reason,
        }));
      const child = async (n: string, type: ChannelType.GuildText | ChannelType.GuildVoice) =>
        g.channels.cache.find((c) => c.type === type && c.name === n && c.parentId === category.id) ??
        (await g.channels.create({ name: n, type, parent: category.id, permissionOverwrites: overwrites, reason }));
      const chat = await child("chat-geral", ChannelType.GuildText);
      const voice = await child("chat-de-voz", ChannelType.GuildVoice);
      if (subadminChannelId) {
        // o cargo de subadmin também enxerga e escreve no chat dos subadmins
        const ch = await g.channels.fetch(subadminChannelId);
        if (!ch || !("permissionOverwrites" in ch)) throw new DiscordError("UNKNOWN_CHANNEL");
        await ch.permissionOverwrites.edit(
          subRole.id,
          { ViewChannel: true, SendMessages: true, ReadMessageHistory: true },
          { reason },
        );
      }
      return {
        categoryId: category.id,
        chatChannelId: chat.id,
        voiceChannelId: voice.id,
        memberRoleId: memberRole.id,
        subadminRoleId: subRole.id,
      };
    },
    async deleteDivisionStructure(s) {
      const g = await guild();
      const reason = "Team7DS: divisão apagada no site";
      const gone = (e: unknown) => codeOf(e) === 10003 || codeOf(e) === 10011;
      for (const id of [s.chatChannelId, s.voiceChannelId, s.categoryId]) {
        try {
          const ch = await g.channels.fetch(id);
          if (ch) await ch.delete(reason);
        } catch (e) {
          if (!gone(e)) throw e;
        }
      }
      for (const id of [s.memberRoleId, s.subadminRoleId]) {
        try {
          const r = await g.roles.fetch(id);
          if (r) await r.delete(reason);
        } catch (e) {
          if (!gone(e)) throw e;
        }
      }
    },
  };
}
