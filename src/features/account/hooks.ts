import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { api } from "@/lib/api";
import { useApiMutation } from "@/lib/mutation";
import { keys, STALE_PUBLIC_MS } from "@/lib/query";

/** `undefined` enquanto carrega, `null` = visitante, objeto = sessão. O `401` de `GET /api/me` é só "visitante". */
export function useMe() {
  const q = useQuery({ queryKey: keys.me, queryFn: api.me });
  return { ...q, me: q.data };
}

/** Situação do recrutamento. Falha da API → `unavailable` (nunca presume aberto). */
export function usePublicStatus(enabled = true) {
  const q = useQuery({ queryKey: keys.publicStatus, queryFn: api.publicStatus, staleTime: STALE_PUBLIC_MS, enabled });
  const state =
    !enabled || q.isPending ? "loading" : q.isError ? "unavailable" : q.data.recruitmentOpen ? "open" : "closed";
  return { ...q, state } as typeof q & { state: "loading" | "open" | "closed" | "unavailable" };
}

/** Sair: encerra a sessão no servidor e limpa todo o cache; mesmo com falha de rede, a tela volta ao visitante. */
export function useLogout() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const m = useApiMutation<void, unknown>({ fn: () => api.logout(), invalidate: [] });
  const logout = () => {
    m.mutate(undefined, {
      onSettled: () => {
        qc.clear();
        navigate("/login", { replace: true });
      },
    });
  };
  return { logout, loggingOut: m.isPending };
}
