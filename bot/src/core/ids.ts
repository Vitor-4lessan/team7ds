// Arquivo de configuração dos IDs do Discord (preenchido pelo dono, FORA do repositório): cargos, divisões e canais.
// Os cargos são identificados por CHAVE estável (ex.: DIVISION:3 = divisão de id 3 no site), nunca pelo nome visual.
import type { RoleKey } from "./types.ts";

export interface DivisionIds {
  memberRoleId: string;
  subadminRoleId: string;
  chatChannelId: string;
  categoryId: string;
  voiceChannelId: string;
}

export interface DiscordIds {
  guildId: string;
  roles: { community: string; clan: string; admins: string; recruitment: string[] };
  divisions: Record<string, Partial<DivisionIds>>;
  channels: {
    /** boas-vindas de quem ganha o cargo de membro do servidor */
    serverWelcome?: string;
    /** as duas mensagens de quem entra no clã (cargo de membro da 7DS) */
    clanWelcome?: string;
    clanWelcome2?: string;
    adminChat?: string;
    /** chat dos subadmins: o cargo de subadmin de cada divisão nova ganha acesso */
    subadminChat?: string;
    staffNotice?: string;
    techLog?: string;
  };
}

const SNOWFLAKE = /^[0-9]{17,20}$/;
export const isSnowflake = (v: unknown): v is string => typeof v === "string" && SNOWFLAKE.test(v);

export interface IdsResult {
  ids: DiscordIds;
  /** O que falta ou está com valor de exemplo. O bot sobe mesmo assim (DEGRADED); a tarefa afetada falha com CONFIG_MISSING. */
  problems: string[];
}

export function parseIds(raw: unknown, guildId: string): IdsResult {
  const problems: string[] = [];
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const rolesRaw = (o["roles"] && typeof o["roles"] === "object" ? o["roles"] : {}) as Record<string, unknown>;
  const pick = (v: unknown, label: string, optional = false): string => {
    if (isSnowflake(v)) return v;
    if (!optional) problems.push(`${label}: ID ausente ou ainda é o valor de exemplo`);
    return "";
  };
  const roles = {
    community: pick(rolesRaw["community"], "roles.community"),
    clan: pick(rolesRaw["clan"], "roles.clan"),
    admins: pick(rolesRaw["admins"], "roles.admins"),
    recruitment: (Array.isArray(rolesRaw["recruitment"]) ? (rolesRaw["recruitment"] as unknown[]) : []).filter(
      isSnowflake,
    ) as string[],
  };
  if (roles.recruitment.length < 5) problems.push(`roles.recruitment: esperado 5 IDs, há ${roles.recruitment.length}`);
  const divisions: DiscordIds["divisions"] = {};
  for (const [id, d] of Object.entries((o["divisions"] ?? {}) as Record<string, Record<string, unknown>>)) {
    if (!/^\d+$/.test(id)) continue; // chaves como "_comentario" são só anotações
    if (!/^[1-9]\d{0,8}$/.test(id)) continue;
    divisions[id] = {
      ...(isSnowflake(d?.["memberRoleId"]) ? { memberRoleId: d["memberRoleId"] } : {}),
      ...(isSnowflake(d?.["subadminRoleId"]) ? { subadminRoleId: d["subadminRoleId"] } : {}),
      ...(isSnowflake(d?.["chatChannelId"]) ? { chatChannelId: d["chatChannelId"] } : {}),
      ...(isSnowflake(d?.["categoryId"]) ? { categoryId: d["categoryId"] } : {}),
      ...(isSnowflake(d?.["voiceChannelId"]) ? { voiceChannelId: d["voiceChannelId"] } : {}),
    };
  }
  const ch = (o["channels"] ?? {}) as Record<string, unknown>;
  const channels: DiscordIds["channels"] = {};
  for (const k of [
    "serverWelcome",
    "clanWelcome",
    "clanWelcome2",
    "adminChat",
    "subadminChat",
    "staffNotice",
    "techLog",
  ] as const)
    if (isSnowflake(ch[k])) channels[k] = ch[k] as string;
  return { ids: { guildId, roles, divisions, channels }, problems };
}

/** Chave estável -> ID do cargo; `null` se a configuração não tem esse cargo (CONFIG_MISSING). */
export function roleIdFor(ids: DiscordIds, key: string): string | null {
  if (key === "COMMUNITY") return ids.roles.community || null;
  if (key === "CLAN") return ids.roles.clan || null;
  if (key === "ADMINS") return ids.roles.admins || null;
  const d = /^DIVISION:(\d+)$/.exec(key);
  if (d) return ids.divisions[d[1]!]?.memberRoleId ?? null;
  const s = /^SUBADMIN:(\d+)$/.exec(key);
  if (s) return ids.divisions[s[1]!]?.subadminRoleId ?? null;
  return null;
}

export function keyForRoleId(ids: DiscordIds, roleId: string): RoleKey | null {
  if (roleId && roleId === ids.roles.community) return "COMMUNITY";
  if (roleId && roleId === ids.roles.clan) return "CLAN";
  if (roleId && roleId === ids.roles.admins) return "ADMINS";
  for (const [id, d] of Object.entries(ids.divisions)) {
    if (d.memberRoleId === roleId) return `DIVISION:${Number(id)}`;
    if (d.subadminRoleId === roleId) return `SUBADMIN:${Number(id)}`;
  }
  return null;
}

/** Cargos que o bot pode REMOVER quando não estão na lista desejada (o geral é só "garantir"; recrutamento tem regra própria). */
export function removableRoleIds(ids: DiscordIds): Set<string> {
  const out = new Set<string>([ids.roles.clan, ids.roles.admins].filter(Boolean));
  for (const d of Object.values(ids.divisions)) for (const r of [d.memberRoleId, d.subadminRoleId]) if (r) out.add(r);
  return out;
}

/** Divisões criadas pelo bot (D1) entram no mapa; o que o dono escreveu à mão no arquivo continua valendo por cima. */
export function mergeDivisionStructures(
  ids: DiscordIds,
  list: Array<{ divisionId: number } & Partial<DivisionIds>>,
): void {
  for (const d of list) {
    const { divisionId, ...rest } = d;
    ids.divisions[String(divisionId)] = { ...rest, ...ids.divisions[String(divisionId)] };
  }
}
