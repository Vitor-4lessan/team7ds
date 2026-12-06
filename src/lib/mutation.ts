import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { isConflict } from "./errors";
import type { QueryKeyList } from "./query";

interface Options<V, D> {
  fn: (vars: V) => Promise<D>;
  /** Chaves a invalidar depois da resposta (e também no conflito, para mostrar o estado novo). */
  invalidate: QueryKeyList;
  /** Aviso de sucesso (toast). Só aparece depois da resposta da API. */
  success?: string | ((data: D, vars: V) => string);
}

/**
 * Ciclo de toda ação: enviar → resposta da API → invalidar → aviso final.
 * Sem atualização otimista: nada aparece como feito antes da resposta.
 */
export function useApiMutation<V = void, D = unknown>({ fn, invalidate, success }: Options<V, D>) {
  const qc = useQueryClient();
  const refresh = () => invalidate.forEach((queryKey) => void qc.invalidateQueries({ queryKey }));
  return useMutation<D, Error, V>({
    mutationFn: fn,
    onSuccess: (data, vars) => {
      refresh();
      if (success) toast.success(typeof success === "function" ? success(data, vars) : success);
    },
    onError: (e) => {
      if (isConflict(e)) refresh();
    },
  });
}
