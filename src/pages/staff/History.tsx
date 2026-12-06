import { useState } from "react";
import { ChoiceGroup } from "@/components/common/ChoiceGroup";
import { PageHeader } from "@/components/common/PageHeader";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { useMe } from "@/features/account/hooks";
import { EventItem } from "@/features/staff/EventItem";
import { useStaffEvents } from "@/features/staff/hooks";
import { EVENT_SCOPE } from "@/lib/labels";
import { can } from "@/lib/permissions";
import { usePageTitle } from "@/lib/page";
import type { EventScope } from "@shared/constants";

type Scope = EventScope | "ALL";

export default function HistoryPage() {
  usePageTitle("Histórico");
  const { me } = useMe();
  const [scope, setScope] = useState<Scope>("ALL");
  const q = useStaffEvents(scope);
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  // viewGlobalHistory enxerga também os eventos do sistema; viewMemberHistory, só os de pessoas. O servidor aplica o mesmo corte.
  const scopes: EventScope[] = can(me, "viewGlobalHistory")
    ? ["APPLICATION", "EVALUATION", "MEMBER", "SYSTEM"]
    : ["APPLICATION", "EVALUATION", "MEMBER"];

  return (
    <div>
      <PageHeader title="Histórico" description="Acontecimentos do mais recente ao mais antigo. Somente leitura." />
      <div className="mb-6">
        <ChoiceGroup
          id="escopo"
          label="Escopo"
          options={[
            { value: "ALL" as Scope, label: "Todos" },
            ...scopes.map((s) => ({ value: s as Scope, label: EVENT_SCOPE[s] })),
          ]}
          value={scope}
          onChange={setScope}
        />
      </div>
      {q.isPending ? (
        <LoadingState rows={5} label="Carregando o histórico…" />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState title="Nenhum acontecimento neste escopo." />
      ) : (
        <>
          <ol className="t7-timeline">
            {items.map((e) => (
              <EventItem key={e.id} e={e} showSubject />
            ))}
          </ol>
          {q.hasNextPage ? (
            <Button
              variant="ghost"
              loading={q.isFetchingNextPage}
              loadingText="Carregando…"
              onClick={() => void q.fetchNextPage()}
            >
              Carregar mais
            </Button>
          ) : (
            <p className="t7-hud text-center">Fim da lista</p>
          )}
        </>
      )}
    </div>
  );
}
