// Eventos do Gateway -> API. Só relata GANHOS reais de cargo (diferença entre antes e depois) e o início do recrutamento.
import { keyForRoleId, type DiscordIds } from "./ids.ts";
import type { BotApiV2 } from "./client.ts";
import type { DiscordPort } from "./ports.ts";

export interface RoleDiff {
  guildId: string;
  userId: string;
  bot: boolean;
  /** `null` quando o membro anterior não estava em cache (parcial): sem diferença confiável. */
  before: ReadonlySet<string> | null;
  after: ReadonlySet<string>;
}

const DEDUPE_MS = 60_000;

export function createGatewayHandlers(o: {
  api: BotApiV2;
  ids: DiscordIds;
  port: Pick<DiscordPort, "removeRoles">;
  now?: () => number;
}) {
  const now = o.now ?? Date.now;
  const recent = new Map<string, number>();
  const dup = (k: string) => {
    const t = now();
    for (const [key, at] of recent) if (t - at > DEDUPE_MS) recent.delete(key);
    if (recent.has(k)) return true;
    recent.set(k, t);
    return false;
  };

  return {
    async onMemberUpdate(d: RoleDiff): Promise<void> {
      if (d.guildId !== o.ids.guildId || d.bot || d.before === null) return;
      const gained = [...d.after].filter((r) => !d.before!.has(r));
      for (const roleId of gained) {
        if (o.ids.roles.recruitment.includes(roleId)) {
          if (dup(`rec:${d.userId}`)) continue;
          const hadCommunityRole = Boolean(o.ids.roles.community) && d.before.has(o.ids.roles.community);
          await o.api.event({ type: "RECRUITMENT_STARTED", discordUserId: d.userId, hadCommunityRole });
          // invariante: recrutamento e 👥 não coexistem
          if (o.ids.roles.community && d.after.has(o.ids.roles.community))
            await o.port.removeRoles(d.userId, [o.ids.roles.community], "Team7DS: em recrutamento");
          continue;
        }
        const key = keyForRoleId(o.ids, roleId);
        if (!key) continue;
        if (dup(`role:${d.userId}:${key}`)) continue;
        await o.api.event({ type: "ROLE_GAINED", discordUserId: d.userId, roleKey: key });
      }
    },
    /** Entrada no servidor: os cargos que já vieram com a pessoa contam como ganhos (a deduplicação evita avisar duas vezes). */
    async onMemberAdd(d: Omit<RoleDiff, "before">): Promise<void> {
      await this.onMemberUpdate({ ...d, before: new Set<string>() });
    },
    async onMemberRemove(guildId: string, userId: string, bot: boolean): Promise<void> {
      if (guildId !== o.ids.guildId || bot) return;
      await o.api.event({ type: "MEMBER_LEFT", discordUserId: userId });
    },
  };
}
