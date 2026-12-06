import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { EventScope, PlayerFilter } from "@shared/constants";
import { api } from "@/lib/api";
import { useApiMutation } from "@/lib/mutation";
import { invalidateAfter, keys, POLL_MS } from "@/lib/query";

export const useStaffSummary = () =>
  useQuery({ queryKey: keys.staffSummary, queryFn: api.staffSummary, refetchInterval: POLL_MS });

export function useStaffPlayers(filter: PlayerFilter, q: string) {
  return useInfiniteQuery({
    queryKey: keys.staffPlayers(filter, q),
    queryFn: ({ pageParam }) => api.staffPlayers({ filter, q: q || undefined, before: pageParam }),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
  });
}

export const useStaffPlayer = (id: number) =>
  useQuery({
    queryKey: keys.staffPlayer(id),
    queryFn: () => api.staffPlayer(id),
    enabled: Number.isInteger(id) && id > 0,
  });

export const useStaffEvaluation = () =>
  useQuery({ queryKey: keys.staffEvaluation, queryFn: api.staffEvaluation, refetchInterval: POLL_MS });

export function useStaffEvents(scope: EventScope | "ALL") {
  return useInfiniteQuery({
    queryKey: keys.staffEvents(scope),
    queryFn: ({ pageParam }) => api.staffEvents({ scope: scope === "ALL" ? undefined : scope, before: pageParam }),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export function useSetRecruitment() {
  return useApiMutation<boolean>({
    fn: (open) => api.setRecruitment(open),
    invalidate: [keys.staffSummary, keys.modSettings, keys.public, keys.staffEvents("ALL")],
    success: (_d, open) => (open ? "Recrutamento aberto." : "Recrutamento pausado."),
  });
}

export function useDecideApplication(playerId: number) {
  return useApiMutation<{ decision: "APPROVE" | "REJECT" | "REOPEN"; note?: string | undefined }>({
    fn: (body) => api.decideApplication(playerId, body),
    invalidate: invalidateAfter.staffApplication,
    success: (_d, v) =>
      v.decision === "APPROVE"
        ? "Cadastro aprovado."
        : v.decision === "REJECT"
          ? "Cadastro reprovado."
          : "Cadastro reaberto.",
  });
}

export function useRegisterResult() {
  return useApiMutation<{ attemptId: number; result: "APPROVED" | "REJECTED" | "ABSENT"; note?: string | undefined }>({
    fn: ({ attemptId, ...body }) => api.registerResult(attemptId, body),
    invalidate: invalidateAfter.staffApplication,
    success: "Resultado registrado.",
  });
}

export function useAuthorizeAttempt(playerId: number) {
  return useApiMutation<void>({
    fn: () => api.authorizeAttempt(playerId),
    invalidate: invalidateAfter.staffApplication,
    success: "Nova tentativa autorizada.",
  });
}

export function useConfirmIntegration(playerId: number) {
  return useApiMutation<void>({
    fn: () => api.confirmIntegration(playerId),
    invalidate: [...invalidateAfter.staffApplication, keys.modMembersAll],
    success: "Integração confirmada.",
  });
}

export function useReleaseSlot() {
  return useApiMutation<number>({
    fn: (id) => api.releaseSlot(id),
    invalidate: [keys.staffEvaluation, keys.staffSummary, keys.modSlots],
    success: "Vaga liberada.",
  });
}
