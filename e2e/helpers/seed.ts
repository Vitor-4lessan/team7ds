import { registerApi, type NewAccount } from "./api";
import { all, clearThrottle, makeFounder, makeMember, one, openRecruitment, run } from "./db";

export const F = { uid: "10000001", nick: "Fundador" };
/** M = Administrador com TODAS as permissões ligadas (substitui o antigo "Moderador" nos roteiros). */
export const M = { uid: "10000002", nick: "AdminCompleto" };
export const A = { uid: "10000003", nick: "Admin" };

const exists = (uid: string) => !!one("SELECT 1 FROM players WHERE uid = ?", uid);

/** Cria (se ainda não existir) uma conta pela API; devolve o jogador do banco. */
export async function ensureAccount(a: NewAccount): Promise<void> {
  if (!exists(a.uid)) {
    clearThrottle(); // o limite de 10 cadastros por hora por rede é testado à parte (04); aqui não pode atrapalhar
    const r = await registerApi(a);
    if (r.status !== 201) throw new Error(`Não consegui cadastrar ${a.nick} (${a.uid}): HTTP ${r.status}`);
  }
}

/**
 * Garante a base que a bateria usa: Fundador, Administrador completo (M) e Administrador limitado (A), com as permissões certas.
 * Idempotente: se o roteiro (01) já rodou, não muda nada; se um arquivo rodar sozinho, prepara o mínimo.
 */
export async function ensureBase(): Promise<void> {
  openRecruitment(true);
  for (const a of [F, M, A]) await ensureAccount({ ...a, contact: "DISCORD" });
  makeFounder(F.uid);
  makeMember(M.uid);
  makeMember(A.uid);
  run("UPDATE players SET role = 'ADMIN' WHERE uid IN (?, ?)", M.uid, A.uid);
  // Tudo começa DESLIGADO: as permissões abaixo são exceções individuais gravadas direto no banco de teste.
  const codes = all<{ permission_code: string }>("SELECT permission_code FROM admin_permission_defaults").map(
    (r) => r.permission_code,
  );
  for (const code of codes) grant(M.uid, code);
  for (const code of [
    "viewDashboard",
    "viewApplications",
    "decideApplications",
    "viewEvaluations",
    "registerEvaluationResults",
    "authorizeRetakes",
    "viewNotifications",
  ])
    grant(A.uid, code);
}

function grant(uid: string, code: string): void {
  run(
    `INSERT OR REPLACE INTO admin_permission_overrides (player_id, permission_code, effect, created_at, updated_at)
     SELECT id, ?, 'ALLOW', 1, 1 FROM players WHERE uid = ?`,
    code,
    uid,
  );
}

/** Conta extra já como membro ativo (atalho de preparação). */
export async function ensureMember(uid: string, nick: string, role: "PLAYER" | "ADMIN" = "PLAYER"): Promise<void> {
  await ensureAccount({ uid, nick, contact: "DISCORD" });
  makeMember(uid);
  run("UPDATE players SET role = ? WHERE uid = ?", role, uid);
}
