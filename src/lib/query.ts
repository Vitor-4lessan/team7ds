import { QueryClient } from "@tanstack/react-query";
import { ApiError } from "./errors";

// Constantes de cache (arquitetura do front-end, seção 4.2). O plano gratuito tem 100.000 requisições por dia.
export const STALE_MS = 30_000;
export const STALE_PUBLIC_MS = 60_000;
/** Atualização automática só em Resumo, Avaliações e Planilha, e só com a aba visível (o TanStack não atualiza aba em segundo plano). */
export const POLL_MS = 60_000;

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: STALE_MS,
        retry: (count, err) => count < 1 && (!(err instanceof ApiError) || err.status === 0 || err.status >= 500),
        refetchOnWindowFocus: true,
      },
    },
  });
}

/** O cache fica só na memória e é limpo ao entrar, cadastrar, sair ou perder a sessão. */
export const queryClient = createQueryClient();

/** Chaves hierárquicas do cache. */
export const keys = {
  publicStatus: ["public", "status"] as const,
  me: ["me"] as const,
  meEvents: ["me", "events"] as const,
  staff: ["staff"] as const,
  staffSummary: ["staff", "summary"] as const,
  staffPlayers: (filter: string, q: string) => ["staff", "players", filter, q] as const,
  staffPlayer: (id: number) => ["staff", "player", id] as const,
  staffEvaluation: ["staff", "evaluation"] as const,
  staffEvents: (scope: string) => ["staff", "events", scope] as const,
  mod: ["mod"] as const,
  modSlots: ["mod", "slots"] as const,
  modSettings: ["mod", "settings"] as const,
  modMembers: (status: string, q: string) => ["mod", "members", status, q] as const,
  modMembersAll: ["mod", "members"] as const,
  modDivisions: ["mod", "divisions"] as const,
  modSheet: ["mod", "sheet"] as const,
  modDiscord: ["mod", "discord"] as const,
  modBans: ["mod", "bans"] as const,
  modPermissions: ["mod", "permissions"] as const,
  notifications: (tab: string) => ["notifications", tab] as const,
  notificationsAll: ["notifications"] as const,
  public: ["public"] as const,
};

export type QueryKeyList = ReadonlyArray<readonly unknown[]>;

/** Depois de… → invalidar… (arquitetura, tabela da seção 4.2). */
export const invalidateAfter = {
  playerAction: [keys.me] as QueryKeyList,
  staffApplication: [keys.staff, keys.modMembersAll] as QueryKeyList,
  modConfig: [keys.mod, keys.staffSummary, keys.staffEvaluation, keys.public] as QueryKeyList,
  memberChange: [keys.modMembersAll, keys.staff, keys.modBans, keys.notificationsAll] as QueryKeyList,
  divisionChange: [keys.modDivisions, keys.modMembersAll, keys.staff] as QueryKeyList,
};
