// Execução das tarefas. Cada função é idempotente: reexecutar não duplica cargo, mensagem nem expulsão perigosa.
import { keyForRoleId, roleIdFor, removableRoleIds, type DiscordIds } from "./ids.ts";
import { DEFAULT_TEXT, registrationNotice, render } from "./messages.ts";
import type { DiscordPort } from "./ports.ts";
import { DiscordError, type DivisionStructure, type LeasedJob } from "./types.ts";

export interface ExecDeps {
  port: DiscordPort;
  ids: DiscordIds;
}

const REASON = "Team7DS: sincronização automática";

export interface ReconcileOutcome {
  added: string[];
  removed: string[];
  note?: string;
}

const strArr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

export async function reconcileMember(job: LeasedJob, d: ExecDeps): Promise<ReconcileOutcome> {
  const userId = job.data["discordUserId"];
  if (job.data["identity"] !== "CONFIRMED" || typeof userId !== "string") throw new DiscordError("IDENTITY_UNRESOLVED");
  const desiredKeys = strArr(job.data["desired"]);
  const recruitment = job.data["recruitment"] === "REMOVE" ? "REMOVE" : "KEEP";

  const member = await d.port.getMember(userId);
  if (!member) return { added: [], removed: [], note: "fora do servidor" }; // nada a sincronizar

  // 1. chaves -> IDs (chave sem ID configurado = CONFIG_MISSING, nunca adivinha)
  const desiredIds = new Set<string>();
  for (const k of desiredKeys) {
    const id = roleIdFor(d.ids, k);
    if (!id) throw new DiscordError("CONFIG_MISSING", `cargo ${k} sem ID`);
    desiredIds.add(id);
  }

  // 2. o que remover: só o conjunto gerenciado (clã, administradores, divisões, lideranças) fora da lista desejada
  const removable = removableRoleIds(d.ids);
  const toRemove = new Set([...removable].filter((r) => member.roleIds.has(r) && !desiredIds.has(r)));
  const recruitIds = d.ids.roles.recruitment;
  const hasRecruitment = recruitIds.some((r) => member.roleIds.has(r));
  if (recruitment === "REMOVE") for (const r of recruitIds) if (member.roleIds.has(r)) toRemove.add(r);

  // 3. invariante: "em recrutamento" e "membro 👥" não coexistem
  const community = d.ids.roles.community;
  if (recruitment === "KEEP" && hasRecruitment && community) {
    desiredIds.delete(community);
    if (member.roleIds.has(community)) toRemove.add(community);
  }
  const toAdd = [...desiredIds].filter((r) => !member.roleIds.has(r));

  if (toAdd.length === 0 && toRemove.size === 0) return { added: [], removed: [] };
  if (!(await d.port.canManageRoles([...toAdd, ...toRemove]))) throw new DiscordError("ROLE_HIERARCHY");

  if (toRemove.size > 0) await d.port.removeRoles(userId, [...toRemove], REASON);
  if (toAdd.length > 0) await d.port.addRoles(userId, toAdd, REASON);
  const name = (id: string) => keyForRoleId(d.ids, id) ?? (recruitIds.includes(id) ? "RECRUITMENT" : "OTHER");
  return { added: toAdd.map(name), removed: [...toRemove].map(name) };
}

/** Expulsão de convidado reprovado: só com identidade confirmada e SEM nenhum cargo interno (nunca expulsa quem já é do clã). */
export async function kickRecruitmentGuest(job: LeasedJob, d: ExecDeps): Promise<{ kicked: boolean; note?: string }> {
  const userId = job.data["discordUserId"];
  if (job.data["identity"] !== "CONFIRMED" || typeof userId !== "string") throw new DiscordError("IDENTITY_UNRESOLVED");
  const member = await d.port.getMember(userId);
  if (!member) return { kicked: false, note: "já saiu" };
  const protectedRoles = [
    d.ids.roles.community,
    d.ids.roles.clan,
    d.ids.roles.admins,
    ...removableRoleIds(d.ids),
  ].filter(Boolean);
  if (protectedRoles.some((r) => member.roleIds.has(r)))
    return { kicked: false, note: "tem cargo interno ou geral: não expulsa" };
  if (!(await d.port.canKick(userId))) throw new DiscordError("MISSING_PERMISSIONS");
  await d.port.kick(userId, "Team7DS: recrutamento encerrado sem aprovação");
  return { kicked: true };
}

export async function sendTemplate(job: LeasedJob, d: ExecDeps): Promise<void> {
  const userId = typeof job.payload["discordUserId"] === "string" ? (job.payload["discordUserId"] as string) : null;
  const divisionId = job.payload["divisionId"];
  const template =
    job.kind === "ADMIN_ROLE_NOTICE"
      ? "ADMIN_ROLE_NOTICE"
      : job.kind === "SUBADMIN_ROLE_NOTICE" && job.payload["template"] !== "SUBADMIN_CHAT_NOTICE"
        ? "SUBADMIN_ROLE_NOTICE"
        : String(job.payload["template"] ?? "");
  const division = typeof divisionId === "number" ? d.ids.divisions[String(divisionId)] : undefined;

  let channel: string | undefined;
  let text: string;
  switch (template) {
    case "SERVER_WELCOME":
      channel = d.ids.channels.serverWelcome;
      text = DEFAULT_TEXT.SERVER_WELCOME;
      break;
    case "CLAN_WELCOME":
      channel = d.ids.channels.clanWelcome;
      text = DEFAULT_TEXT.CLAN_WELCOME;
      break;
    case "CLAN_WELCOME_2":
      channel = d.ids.channels.clanWelcome2;
      text = DEFAULT_TEXT.CLAN_WELCOME_2;
      break;
    case "DIVISION_WELCOME":
      channel = division?.chatChannelId;
      text = DEFAULT_TEXT.DIVISION_WELCOME;
      break;
    case "ADMIN_ROLE_NOTICE":
      channel = d.ids.channels.adminChat;
      text = DEFAULT_TEXT.ADMIN_ROLE_NOTICE;
      break;
    case "SUBADMIN_ROLE_NOTICE":
      channel = division?.chatChannelId;
      text = DEFAULT_TEXT.SUBADMIN_ROLE_NOTICE;
      break;
    case "SUBADMIN_CHAT_NOTICE":
      channel = d.ids.channels.subadminChat;
      text = DEFAULT_TEXT.SUBADMIN_CHAT_NOTICE;
      break;
    default:
      throw new DiscordError("CONFIG_MISSING", "modelo desconhecido");
  }
  if (!channel) throw new DiscordError("CONFIG_MISSING", `canal de ${template} sem ID`);
  await d.port.sendMessage(channel, render(text, userId), userId);
}

/** Cria categoria, 2 canais e 2 cargos da divisão; devolve os IDs para o site guardar. */
export async function createDivisionJob(job: LeasedJob, d: ExecDeps): Promise<DivisionStructure> {
  const divisionId = job.payload["divisionId"];
  const name = job.payload["name"];
  if (typeof divisionId !== "number" || typeof name !== "string" || !name.trim())
    throw new DiscordError("CONFIG_MISSING", "divisão sem nome");
  const s = await d.port.createDivisionStructure({
    name: name.trim(),
    ...(d.ids.channels.subadminChat ? { subadminChannelId: d.ids.channels.subadminChat } : {}),
  });
  // o mapa em memória já vale para as próximas tarefas (cargo e mensagens da divisão)
  d.ids.divisions[String(divisionId)] = { ...s };
  return s;
}

export async function deleteDivisionJob(job: LeasedJob, d: ExecDeps): Promise<void> {
  const p = job.payload;
  const str = (k: string): string => (typeof p[k] === "string" ? (p[k] as string) : "");
  const divisionId = p["divisionId"];
  const s: DivisionStructure = {
    categoryId: str("categoryId"),
    chatChannelId: str("chatChannelId"),
    voiceChannelId: str("voiceChannelId"),
    memberRoleId: str("memberRoleId"),
    subadminRoleId: str("subadminRoleId"),
  };
  if (typeof divisionId !== "number" || Object.values(s).some((v) => !v))
    throw new DiscordError("CONFIG_MISSING", "IDs da divisão ausentes");
  await d.port.deleteDivisionStructure(s);
  delete d.ids.divisions[String(divisionId)];
}

export async function registrationNoticeJob(job: LeasedJob, d: ExecDeps): Promise<void> {
  const channel = d.ids.channels.staffNotice;
  if (!channel) throw new DiscordError("CONFIG_MISSING", "canal de avisos da equipe sem ID");
  await d.port.sendMessage(channel, registrationNotice(job.data), null);
}

export async function execute(job: LeasedJob, d: ExecDeps): Promise<DivisionStructure | undefined> {
  switch (job.kind) {
    case "RECONCILE_MEMBER":
      await reconcileMember(job, d);
      return undefined;
    case "KICK_RECRUITMENT_GUEST":
      await kickRecruitmentGuest(job, d);
      return undefined;
    case "SEND_MESSAGE":
    case "ADMIN_ROLE_NOTICE":
    case "SUBADMIN_ROLE_NOTICE":
      await sendTemplate(job, d);
      return undefined;
    case "REGISTRATION_NOTICE":
      await registrationNoticeJob(job, d);
      return undefined;
    case "DIVISION_CREATE":
      return createDivisionJob(job, d);
    case "DIVISION_DELETE":
      await deleteDivisionJob(job, d);
      return undefined;
  }
}
