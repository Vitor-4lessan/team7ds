import { EVENT_META, type EventType } from "../../shared/constants";
import { type Frag, sqlf } from "../db/sqlf";

export type EventDetail = Record<string, string | number | null>;

interface EventOptions {
  type: EventType;
  at: number;
  actorId?: number | null;
  detail?: EventDetail | null;
  note?: string | null;
  /** Divisão a que o evento pertence (histórico da divisão e escopo do Subadmin). */
  divisionId?: number | null;
}

/**
 * Evento ligado a um jogador, no mesmo lote da mudança. `where` filtra a linha de `players`
 * (alias `p`), por exemplo `p.id = 5`. O gatilho `events_enqueue` cuida da planilha.
 */
export function eventFor(opts: EventOptions, where: Frag): Frag {
  const meta = EVENT_META[opts.type];
  return sqlf`
    INSERT INTO events (at, type, scope, actor_id, player_id, subject_code, player_visible, detail, note, division_id)
    SELECT ${opts.at}, ${opts.type}, ${meta.scope}, ${opts.actorId ?? null}, p.id, printf('7DS-C%04d', p.id),
           ${meta.playerVisible ? 1 : 0}, ${opts.detail ? JSON.stringify(opts.detail) : null}, ${opts.note ?? null},
           ${opts.divisionId ?? null}
    FROM players p WHERE ${where}`;
}

export const forPlayerId = (id: number): Frag => sqlf`p.id = ${id}`;

/** Evento sem jogador (configurações, planilha, boas-vindas). */
export function systemEvent(opts: EventOptions): Frag {
  const meta = EVENT_META[opts.type];
  return sqlf`
    INSERT INTO events (at, type, scope, actor_id, player_id, subject_code, player_visible, detail, note, division_id)
    VALUES (${opts.at}, ${opts.type}, ${meta.scope}, ${opts.actorId ?? null}, NULL, NULL, 0,
            ${opts.detail ? JSON.stringify(opts.detail) : null}, ${opts.note ?? null}, ${opts.divisionId ?? null})`;
}

export function parseDetail(raw: string | null): EventDetail | null {
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as EventDetail) : null;
  } catch {
    return null;
  }
}
