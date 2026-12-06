import { useInfiniteQuery } from "@tanstack/react-query";
import type { EvalPlatform } from "@shared/constants";
import { api } from "@/lib/api";
import { useApiMutation } from "@/lib/mutation";
import { invalidateAfter, keys } from "@/lib/query";

/** Linha do tempo do jogador, por cursor (`nextCursor` → `?before=`). */
export function useMyEvents() {
  return useInfiniteQuery({
    queryKey: keys.meEvents,
    queryFn: ({ pageParam }) => api.myEvents({ before: pageParam }),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export function useChoosePlatform() {
  return useApiMutation<EvalPlatform>({
    fn: (platform) => api.choosePlatform(platform),
    invalidate: invalidateAfter.playerAction,
    success: "Plataforma escolhida.",
  });
}

export function useMarkJoined() {
  return useApiMutation<void>({
    fn: () => api.markJoined(),
    invalidate: invalidateAfter.playerAction,
    success: "Equipe avisada.",
  });
}
