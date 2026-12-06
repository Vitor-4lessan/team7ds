import type { AdminField, EvalPlatform } from "../../../shared/constants";
import type { ModSettings, ModSlot } from "../../../shared/api-types";
import type { SettingsPatch } from "../../../shared/schemas";
import { guardStmt, queryAll, queryFirst, runBatch } from "../../db/raw";
import { Frag, sqlf } from "../../db/sqlf";
import type { AuthContext } from "../../env";
import { systemEvent } from "../../lib/events";
import { ApiError } from "../../lib/http-error";
import { isoOrNull, now } from "../../lib/time";
import { parseAdminFields } from "../../lib/view";
import { processWaitlist } from "../divisions/service";
import { fillSlots } from "../evaluation/fill";

interface SettingsRow {
  recruitment_open: number;
  auto_allocation_enabled: number;
  discord_sync_enabled: number;
  msg_server_welcome_enabled: number;
  msg_clan_welcome_enabled: number;
  msg_division_welcome_enabled: number;
  msg_admin_notice_enabled: number;
  msg_subadmin_notice_enabled: number;
  registration_notice_enabled: number;
  tech_log_enabled: number;
  whatsapp_enabled: number;
  discord_enabled: number;
  discord_invite_url: string;
  whatsapp_community_url: string;
  welcome_enabled: number;
  welcome_channel_id: string | null;
  welcome_text: string | null;
  welcome_last_result: string | null;
  welcome_last_at: number | null;
  admin_visible_fields: string;
}

export async function readSettingsRow(d1: D1Database): Promise<SettingsRow> {
  const row = await queryFirst<SettingsRow>(d1, sqlf`SELECT * FROM settings WHERE id = 1`);
  if (!row) throw new ApiError("INTERNAL_ERROR");
  return row;
}

export async function getSettings(d1: D1Database): Promise<ModSettings> {
  const r = await readSettingsRow(d1);
  return {
    recruitmentOpen: r.recruitment_open === 1,
    whatsappEnabled: r.whatsapp_enabled === 1,
    discordEnabled: r.discord_enabled === 1,
    discordInviteUrl: r.discord_invite_url,
    whatsappCommunityUrl: r.whatsapp_community_url,
    welcomeEnabled: r.welcome_enabled === 1,
    welcomeChannelId: r.welcome_channel_id,
    welcomeText: r.welcome_text,
    welcomeLastResult: r.welcome_last_result as ModSettings["welcomeLastResult"],
    welcomeLastAt: isoOrNull(r.welcome_last_at),
    adminVisibleFields: parseAdminFields(r.admin_visible_fields),
    autoAllocationEnabled: r.auto_allocation_enabled === 1,
    discordSyncEnabled: r.discord_sync_enabled === 1,
    msgServerWelcomeEnabled: r.msg_server_welcome_enabled === 1,
    msgClanWelcomeEnabled: r.msg_clan_welcome_enabled === 1,
    msgDivisionWelcomeEnabled: r.msg_division_welcome_enabled === 1,
    msgAdminNoticeEnabled: r.msg_admin_notice_enabled === 1,
    msgSubadminNoticeEnabled: r.msg_subadmin_notice_enabled === 1,
    registrationNoticeEnabled: r.registration_notice_enabled === 1,
    techLogEnabled: r.tech_log_enabled === 1,
  };
}

type Field = { key: keyof SettingsPatch; column: string; kind: "bool" | "text" };

const FIELDS: Field[] = [
  { key: "whatsappEnabled", column: "whatsapp_enabled", kind: "bool" },
  { key: "discordEnabled", column: "discord_enabled", kind: "bool" },
  { key: "discordInviteUrl", column: "discord_invite_url", kind: "text" },
  { key: "whatsappCommunityUrl", column: "whatsapp_community_url", kind: "text" },
  { key: "welcomeEnabled", column: "welcome_enabled", kind: "bool" },
  { key: "welcomeChannelId", column: "welcome_channel_id", kind: "text" },
  { key: "welcomeText", column: "welcome_text", kind: "text" },
  { key: "autoAllocationEnabled", column: "auto_allocation_enabled", kind: "bool" },
  { key: "discordSyncEnabled", column: "discord_sync_enabled", kind: "bool" },
  { key: "msgServerWelcomeEnabled", column: "msg_server_welcome_enabled", kind: "bool" },
  { key: "msgClanWelcomeEnabled", column: "msg_clan_welcome_enabled", kind: "bool" },
  { key: "msgDivisionWelcomeEnabled", column: "msg_division_welcome_enabled", kind: "bool" },
  { key: "msgAdminNoticeEnabled", column: "msg_admin_notice_enabled", kind: "bool" },
  { key: "msgSubadminNoticeEnabled", column: "msg_subadmin_notice_enabled", kind: "bool" },
  { key: "registrationNoticeEnabled", column: "registration_notice_enabled", kind: "bool" },
  { key: "techLogEnabled", column: "tech_log_enabled", kind: "bool" },
];

/** Altera só as opções do catálogo (seção 16); cada mudança grava SETTINGS_CHANGED com {chave, antes, depois}. */
export async function patchSettings(d1: D1Database, actor: AuthContext, patch: SettingsPatch): Promise<ModSettings> {
  const current = await readSettingsRow(d1);
  const changes: Array<{ field: Field; before: string | number | null; after: string | number | null }> = [];

  for (const f of FIELDS) {
    const incoming = patch[f.key];
    if (incoming === undefined) continue;
    const before = current[f.column as keyof SettingsRow] as string | number | null;
    const after = f.kind === "bool" ? (incoming ? 1 : 0) : incoming === "" ? null : (incoming as string | null);
    if (before !== after) changes.push({ field: f, before, after });
  }

  // As boas-vindas só podem ser ligadas com canal e texto definidos.
  const next = (col: keyof SettingsRow) => {
    const c = changes.find((x) => x.field.column === col);
    return c ? c.after : current[col];
  };
  if (next("welcome_enabled") === 1 && (!next("welcome_channel_id") || !next("welcome_text"))) {
    const message = "Defina o canal e o texto antes de ligar as boas-vindas.";
    throw new ApiError("VALIDATION_FAILED", {
      message,
      fields: {
        ...(!next("welcome_channel_id") ? { welcomeChannelId: "Informe o canal." } : {}),
        ...(!next("welcome_text") ? { welcomeText: "Informe o texto." } : {}),
      },
    });
  }

  if (changes.length === 0) return getSettings(d1);

  const at = now();
  const sets: Frag[] = changes.map((c) => sqlf`${col(c.field.column)} = ${c.after}`);
  const setList = sets.reduce((acc, s, i) => (i === 0 ? s : sqlf`${acc}, ${s}`));
  const guards = changes.map((c) => sqlf`${col(c.field.column)} IS ${c.before}`);
  const guardCond = guards.reduce((acc, g, i) => (i === 0 ? g : sqlf`${acc} AND ${g}`));

  await runBatch(d1, [
    guardStmt(sqlf`(SELECT 1 FROM settings WHERE id = 1 AND ${guardCond}) = 1`),
    sqlf`UPDATE settings SET ${setList}, updated_at = ${at}, updated_by = ${actor.player.id} WHERE id = 1`,
    ...changes.map((c) =>
      systemEvent({
        type: "SETTINGS_CHANGED",
        at,
        actorId: actor.player.id,
        detail: { setting: c.field.key, before: c.before, after: c.after },
      }),
    ),
  ]);

  // Ligar uma plataforma ou mudar o link pode liberar pares fila↔vaga.
  const touched = new Set(changes.map((c) => c.field.key));
  if (touched.has("whatsappEnabled")) await fillSlots(d1, "WHATSAPP");
  if (touched.has("discordEnabled")) await fillSlots(d1, "DISCORD");
  if (touched.has("autoAllocationEnabled")) await processWaitlist(d1, actor.player.id);
  return getSettings(d1);
}

/** Nome de coluna do catálogo acima (nunca entrada do usuário). */
function col(name: string): Frag {
  if (!/^[a-z_]+$/.test(name)) throw new Error("coluna inválida");
  return new Frag(name, []);
}

// ---------------------------------------------------------------------------
// Campos visíveis ao Administrador (só o Fundador)
// ---------------------------------------------------------------------------

export async function setAdminVisibleFields(
  d1: D1Database,
  actor: AuthContext,
  fields: AdminField[],
): Promise<AdminField[]> {
  const current = await readSettingsRow(d1);
  const before = parseAdminFields(current.admin_visible_fields);
  const normalized = (["name", "age", "discord", "whatsapp"] as const).filter((f) => fields.includes(f));
  const after = JSON.stringify(normalized);
  if (JSON.stringify(before) === after) return normalized;
  const at = now();
  await runBatch(d1, [
    guardStmt(sqlf`(SELECT admin_visible_fields FROM settings WHERE id = 1) = ${current.admin_visible_fields}`),
    sqlf`UPDATE settings SET admin_visible_fields = ${after}, updated_at = ${at}, updated_by = ${actor.player.id} WHERE id = 1`,
    systemEvent({
      type: "SETTINGS_CHANGED",
      at,
      actorId: actor.player.id,
      detail: { setting: "adminVisibleFields", before: before.join(",") || null, after: normalized.join(",") || null },
    }),
  ]);
  return normalized;
}

// ---------------------------------------------------------------------------
// Vagas (as 10 são fixas: nunca criadas nem apagadas pela API)
// ---------------------------------------------------------------------------

interface SlotRow {
  id: number;
  kind: string;
  position: number;
  name: string;
  invite_url: string | null;
  sort_order: number;
  enabled: number;
  state: string;
}

const toSlot = (r: SlotRow): ModSlot => ({
  id: r.id,
  kind: r.kind as EvalPlatform,
  position: r.position,
  name: r.name,
  inviteUrl: r.invite_url,
  sortOrder: r.sort_order,
  enabled: r.enabled === 1,
  state: r.state as ModSlot["state"],
});

export async function listSlots(d1: D1Database): Promise<ModSlot[]> {
  const rows = await queryAll<SlotRow>(d1, sqlf`SELECT * FROM slots ORDER BY kind DESC, position`);
  return rows.map(toSlot);
}

export async function patchSlot(
  d1: D1Database,
  actor: AuthContext,
  id: number,
  patch: { name?: string; inviteUrl?: string | null; sortOrder?: number; enabled?: boolean },
): Promise<ModSlot> {
  const cur = await queryFirst<SlotRow>(d1, sqlf`SELECT * FROM slots WHERE id = ${id}`);
  if (!cur) throw new ApiError("NOT_FOUND");

  const sets: Frag[] = [];
  const events: Array<Record<string, string | number | null>> = [];
  const add = (
    key: string,
    column: string,
    before: string | number | null,
    after: string | number | null,
    shown?: boolean,
  ) => {
    if (before === after) return;
    sets.push(sqlf`${col(column)} = ${after}`);
    // O texto do convite não vai para o histórico: só "definido" ou "vazio".
    events.push({
      setting: `slot.${key}`,
      slot: cur.name,
      before: shown === false ? (before ? "definido" : "vazio") : before,
      after: shown === false ? (after ? "definido" : "vazio") : after,
    });
  };
  if (patch.name !== undefined) add("name", "name", cur.name, patch.name);
  if (patch.inviteUrl !== undefined) add("inviteUrl", "invite_url", cur.invite_url, patch.inviteUrl, false);
  if (patch.sortOrder !== undefined) add("sortOrder", "sort_order", cur.sort_order, patch.sortOrder);
  if (patch.enabled !== undefined) add("enabled", "enabled", cur.enabled, patch.enabled ? 1 : 0);

  if (sets.length > 0) {
    const at = now();
    const setList = sets.reduce((acc, s, i) => (i === 0 ? s : sqlf`${acc}, ${s}`));
    await runBatch(d1, [
      guardStmt(sqlf`EXISTS (SELECT 1 FROM slots WHERE id = ${id})`),
      sqlf`UPDATE slots SET ${setList} WHERE id = ${id}`,
      ...events.map((detail) => systemEvent({ type: "SETTINGS_CHANGED", at, actorId: actor.player.id, detail })),
    ]);
    await fillSlots(d1, cur.kind as EvalPlatform);
  }
  const after = await queryFirst<SlotRow>(d1, sqlf`SELECT * FROM slots WHERE id = ${id}`);
  if (!after) throw new ApiError("NOT_FOUND");
  return toSlot(after);
}
