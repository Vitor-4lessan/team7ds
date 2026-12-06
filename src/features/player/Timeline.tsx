import { Alert } from "@/components/common/Alert";
import { Badge } from "@/components/common/StatusBadge";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format";
import { playerEventText } from "@/lib/labels";
import { useMyEvents } from "./hooks";

/** Linha do tempo e avisos: do mais novo ao mais antigo; eventos não vistos levam borda e o selo "NOVO". */
export function Timeline({ events }: { events: ReturnType<typeof useMyEvents> }) {
  const { data, isPending, isError, error, refetch, hasNextPage, fetchNextPage, isFetchingNextPage } = events;
  const items = data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <section aria-labelledby="linha-titulo">
      <p className="t7-kicker mb-2">// LINHA DO TEMPO</p>
      <h2 id="linha-titulo" className="t7-h3 mb-4">
        Linha do tempo e avisos
      </h2>
      {isPending ? (
        <LoadingState rows={3} label="Carregando a linha do tempo…" />
      ) : isError ? (
        <ErrorState error={error} onRetry={() => void refetch()} title="Não foi possível carregar a linha do tempo." />
      ) : items.length === 0 ? (
        <EmptyState>As atualizações do seu processo aparecem nesta linha do tempo.</EmptyState>
      ) : (
        <>
          <ol className="t7-timeline">
            {items.map((e) => (
              <li key={e.id} data-unseen={e.unseen}>
                <p className="t7-mono flex flex-wrap items-center gap-2 text-xs text-text-3">
                  <time dateTime={e.at}>{formatDateTime(e.at)}</time>
                  {e.unseen ? <Badge tone="brand">NOVO</Badge> : null}
                </p>
                <p className="mt-1">{playerEventText(e)}</p>
              </li>
            ))}
          </ol>
          {hasNextPage ? (
            <Button
              variant="ghost"
              loading={isFetchingNextPage}
              loadingText="Carregando…"
              onClick={() => void fetchNextPage()}
            >
              Carregar mais
            </Button>
          ) : null}
          {isError ? <Alert tone="danger">Não foi possível carregar mais agora.</Alert> : null}
        </>
      )}
    </section>
  );
}
