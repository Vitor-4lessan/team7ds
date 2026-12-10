// Cargos Discord DESEJADOS, calculados só a partir do estado oficial do D1 (spec 10.3, 10.4 e 14.4). Função PURA.
// Os cargos são identificados por CHAVE estável (nunca pelo nome visual); o bot traduz chave -> ID em seu arquivo de configuração.

export type RoleKey = "COMMUNITY" | "CLAN" | "ADMINS" | `DIVISION:${number}` | `SUBADMIN:${number}`;

export interface RoleFacts {
  memberStatus: string;
  role: string;
  isFounder: boolean;
  divisionId: number | null;
  /** divisões que a pessoa lidera (designação ativa) */
  ledDivisionIds: number[];
  /** existe tentativa ativa (CHOOSE_PLATFORM / QUEUED / ASSIGNED) */
  activeAttempt: boolean;
  /** resultado final mais recente da tentativa, se não for aprovado */
  lastAttemptState: string | null;
  lastAttemptPlatform: string | null;
  wasServerMemberBefore: boolean | null;
}

export interface DesiredRoles {
  /** cargos gerenciados que a pessoa DEVE ter; o bot remove os demais do conjunto gerenciado (CLAN, ADMINS, DIVISION:*, SUBADMIN:*) */
  desired: RoleKey[];
  /** REMOVE = apagar os cinco cargos de recrutamento; KEEP = há avaliação em andamento */
  recruitment: "KEEP" | "REMOVE";
  /** reprovado/ausente que NÃO tinha 👥 antes: não restaurar o cargo geral (a expulsão é uma tarefa própria) */
  restoreCommunity: boolean;
}

export function computeDesiredRoles(f: RoleFacts): DesiredRoles {
  if (f.activeAttempt) return { desired: [], recruitment: "KEEP", restoreCommunity: false };

  const failedDiscord =
    (f.lastAttemptState === "REJECTED" || f.lastAttemptState === "ABSENT") &&
    f.lastAttemptPlatform === "DISCORD" &&
    f.memberStatus === "NOT_MEMBER";
  if (failedDiscord && f.wasServerMemberBefore !== true) {
    return { desired: [], recruitment: "REMOVE", restoreCommunity: false };
  }

  const desired: RoleKey[] = ["COMMUNITY"];
  // Só membro ATIVO recebe cargos internos; inativo, banido e aprovado em espera ficam só com o cargo geral.
  if (f.memberStatus === "ACTIVE") {
    desired.push("CLAN");
    if (f.divisionId !== null) desired.push(`DIVISION:${f.divisionId}`);
    if (f.role === "ADMIN" && !f.isFounder) desired.push("ADMINS");
    for (const d of f.ledDivisionIds) {
      desired.push(`SUBADMIN:${d}`);
      if (!desired.includes(`DIVISION:${d}`)) desired.push(`DIVISION:${d}`);
    }
  }
  return { desired, recruitment: "REMOVE", restoreCommunity: true };
}

/** Mensagens que cada cargo ganho gera (o bot só reporta GANHOS reais de cargo). Cada item é uma tarefa própria: se uma falhar, a outra não repete. */
export function messageTemplatesForRole(key: string): Array<{ template: string; divisionId: number | null }> {
  if (key === "COMMUNITY") return [{ template: "SERVER_WELCOME", divisionId: null }];
  if (key === "CLAN")
    return [
      { template: "CLAN_WELCOME", divisionId: null },
      { template: "CLAN_WELCOME_2", divisionId: null },
    ];
  if (key === "ADMINS") return [{ template: "ADMIN_ROLE_NOTICE", divisionId: null }];
  const d = /^DIVISION:(\d+)$/.exec(key);
  if (d) return [{ template: "DIVISION_WELCOME", divisionId: Number(d[1]) }];
  const s = /^SUBADMIN:(\d+)$/.exec(key);
  if (s)
    return [
      { template: "SUBADMIN_ROLE_NOTICE", divisionId: Number(s[1]) },
      { template: "SUBADMIN_CHAT_NOTICE", divisionId: Number(s[1]) },
    ];
  return [];
}

export const isRoleKey = (v: string): v is RoleKey =>
  v === "COMMUNITY" || v === "CLAN" || v === "ADMINS" || /^(DIVISION|SUBADMIN):[1-9]\d{0,8}$/.test(v);
