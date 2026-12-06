import { ADMIN_FIELDS, type AdminField } from "../../shared/constants";
import { playerCode } from "../../shared/code";
import type { HiddenField, PersonRef, StaffPlayerListItem } from "../../shared/api-types";
import type { PlayerRow } from "../env";

export const code = playerCode;

export function personRef(p: { id: number; nick: string }): PersonRef {
  return { id: p.id, code: playerCode(p.id), nick: p.nick };
}

export function personRefOrNull(id: number | null | undefined, nick: string | null | undefined): PersonRef | null {
  return id === null || id === undefined || nick === null || nick === undefined ? null : personRef({ id, nick });
}

/** Campos pessoais ocultos: só o Fundador vê tudo; Administrador e Subadmin veem só o que o Fundador autorizou. */
export function hiddenFieldsFor(isFounder: boolean, allowed: AdminField[]): HiddenField[] {
  if (isFounder) return [];
  return ADMIN_FIELDS.filter((f) => !allowed.includes(f));
}

export function parseAdminFields(raw: string): AdminField[] {
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return ADMIN_FIELDS.filter((f) => v.includes(f));
  } catch {
    return [];
  }
}

export interface ListRow extends PlayerRow {
  attempt_state?: string | null;
  attempt_platform?: string | null;
}

export function staffListItem(p: {
  id: number;
  uid: string;
  nick: string;
  gamePlatform: string;
  commPlatform: string;
  createdAt: number;
  applicationStatus: string;
  memberStatus: string;
  integrationStatus: string;
  attemptState: string | null;
  attemptPlatform: string | null;
}): StaffPlayerListItem {
  return {
    id: p.id,
    code: playerCode(p.id),
    nick: p.nick,
    uid: p.uid,
    gamePlatform: p.gamePlatform as StaffPlayerListItem["gamePlatform"],
    commPlatform: p.commPlatform as StaffPlayerListItem["commPlatform"],
    createdAt: new Date(p.createdAt).toISOString(),
    applicationStatus: p.applicationStatus as StaffPlayerListItem["applicationStatus"],
    attemptState: p.attemptState as StaffPlayerListItem["attemptState"],
    attemptPlatform: p.attemptPlatform as StaffPlayerListItem["attemptPlatform"],
    memberStatus: p.memberStatus as StaffPlayerListItem["memberStatus"],
    integrationStatus: p.integrationStatus as StaffPlayerListItem["integrationStatus"],
  };
}

/** Campos pessoais conforme a visibilidade do cargo; o que está oculto vai como null. */
export function personalFields(p: PlayerRow, hidden: HiddenField[]) {
  const h = new Set(hidden);
  return {
    name: h.has("name") ? null : p.name,
    age: h.has("age") ? null : p.age,
    discordDisplay: h.has("discord") ? null : p.discordDisplay,
    discordUsername: h.has("discord") ? null : p.discordUsername,
    whatsappName: h.has("whatsapp") ? null : p.whatsappName,
    whatsappNumber: h.has("whatsapp") ? null : p.whatsappNumber,
  };
}

/** Escapa curingas de LIKE (usar com ESCAPE '\'). */
export function likePattern(q: string, mode: "contains" | "prefix" = "contains"): string {
  const esc = q.replace(/[\\%_]/g, (m) => `\\${m}`);
  return mode === "prefix" ? `${esc}%` : `%${esc}%`;
}
