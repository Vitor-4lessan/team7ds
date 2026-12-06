import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { STATE_DIR } from "./env";

let handle: DatabaseSync | null = null;

/** Acha o arquivo SQLite do D1 local do teste (a pasta tem um nome gerado pelo Miniflare). */
function findDbFile(): string {
  const base = path.join(STATE_DIR, "v3", "d1");
  const found: string[] = [];
  const walk = (dir: string) => {
    if (!existsSync(dir)) return;
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name.endsWith(".sqlite") && name !== "metadata.sqlite") found.push(full);
    }
  };
  walk(base);
  if (found.length === 0)
    throw new Error(`Banco local do teste não encontrado em ${base}. As migrações rodaram? (npm run e2e cuida disso.)`);
  // Se houver mais de um, o maior é o que tem as tabelas.
  return found.sort((a, b) => statSync(b).size - statSync(a).size)[0]!;
}

export function db(): DatabaseSync {
  if (!handle) {
    handle = new DatabaseSync(findDbFile());
    handle.exec("PRAGMA busy_timeout = 15000");
  }
  return handle;
}

type Param = string | number | null;
export const run = (sql: string, ...params: Param[]): void =>
  void db()
    .prepare(sql)
    .run(...params);
export const all = <T = Record<string, unknown>>(sql: string, ...params: Param[]): T[] =>
  db()
    .prepare(sql)
    .all(...params) as T[];
export const one = <T = Record<string, unknown>>(sql: string, ...params: Param[]): T | undefined =>
  db()
    .prepare(sql)
    .get(...params) as T | undefined;

// ---- Atalhos de preparação (o que a tabela de testes manda fazer "no banco") ----
export const openRecruitment = (open = true) =>
  run("UPDATE settings SET recruitment_open = ? WHERE id = 1", open ? 1 : 0);
export const clearThrottle = () => run("DELETE FROM throttle");
export const playerId = (uid: string): number => {
  const r = one<{ id: number }>("SELECT id FROM players WHERE uid = ?", uid);
  if (!r) throw new Error(`Jogador ${uid} não existe no banco do teste.`);
  return r.id;
};
/** Faz a conta virar o Fundador (mesmo comando do README; só vale se ainda não houver Fundador). */
export function makeFounder(uid: string): void {
  run(
    `UPDATE players SET role='ADMIN', is_founder=1, member_status='ACTIVE', application_status='APPROVED',
       integration_status='CONFIRMED', member_since=strftime('%s','now')*1000
     WHERE uid = ? AND NOT EXISTS (SELECT 1 FROM players WHERE is_founder = 1)`,
    uid,
  );
}
/** Atalho "caminho B": a conta vira membro ativo sem passar pela avaliação. */
export function makeMember(uid: string): void {
  run(
    `UPDATE players SET member_status='ACTIVE', application_status='APPROVED', integration_status='CONFIRMED',
       member_since=strftime('%s','now')*1000 WHERE uid = ?`,
    uid,
  );
}
/** Coloca links de mentira nas vagas (só domínios aceitos). */
export function setSlotLink(kind: "DISCORD" | "WHATSAPP", position: number, url: string | null): void {
  run("UPDATE slots SET invite_url = ? WHERE kind = ? AND position = ?", url, kind, position);
}
export function closeDb(): void {
  handle?.close();
  handle = null;
}
