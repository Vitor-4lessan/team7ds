import { Search, X } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { ChoiceGroup } from "@/components/common/ChoiceGroup";
import { DataTable, type Column } from "@/components/common/DataTable";
import { EmptyState } from "@/components/common/states";
import { PageHeader } from "@/components/common/PageHeader";
import { StatusBadge } from "@/components/common/StatusBadge";
import { Button } from "@/components/ui/button";
import { useStaffPlayers } from "@/features/staff/hooks";
import { formatDate } from "@/lib/format";
import { PLAYER_FILTER } from "@/lib/labels";
import { usePageTitle } from "@/lib/page";
import { PLAYER_FILTERS, type PlayerFilter } from "@shared/constants";
import type { StaffPlayerListItem } from "@shared/api-types";

const COLUMNS: Column<StaffPlayerListItem>[] = [
  { key: "code", header: "Código", primary: true, cell: (r) => <span className="t7-mono">{r.code}</span> },
  { key: "nick", header: "Nick", cell: (r) => r.nick },
  { key: "uid", header: "UID", cell: (r) => <span className="t7-mono">{r.uid}</span> },
  { key: "createdAt", header: "Cadastrado em", cell: (r) => formatDate(r.createdAt) },
  {
    key: "application",
    header: "Cadastro",
    cell: (r) => <StatusBadge axis="application" code={r.applicationStatus} />,
  },
  {
    key: "attempt",
    header: "Avaliação",
    cell: (r) =>
      r.attemptState ? (
        <StatusBadge axis="attempt" code={r.attemptState} />
      ) : (
        <span className="text-text-3">Sem avaliação</span>
      ),
  },
  { key: "member", header: "Membro", cell: (r) => <StatusBadge axis="member" code={r.memberStatus} /> },
  {
    key: "integration",
    header: "Integração",
    cell: (r) => <StatusBadge axis="integration" code={r.integrationStatus} />,
  },
];

export default function ApplicationsPage() {
  usePageTitle("Inscrições");
  const [params, setParams] = useSearchParams();
  const raw = params.get("filtro");
  const filter: PlayerFilter = (PLAYER_FILTERS as readonly string[]).includes(raw ?? "")
    ? (raw as PlayerFilter)
    : "ALL";
  const [draft, setDraft] = useState("");
  const [q, setQ] = useState("");
  const list = useStaffPlayers(filter, q);
  const rows = list.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div>
      <PageHeader
        title="Inscrições"
        description="Jogadores cadastrados. Abra uma inscrição para ver os dados e agir."
      />
      <div className="mb-6 space-y-4">
        <ChoiceGroup
          id="filtro"
          label="Filtro"
          options={PLAYER_FILTERS.map((value) => ({ value, label: PLAYER_FILTER[value] }))}
          value={filter}
          onChange={(v) => setParams(v === "ALL" ? {} : { filtro: v }, { replace: true })}
        />
        <form
          role="search"
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            setQ(draft.trim());
          }}
        >
          <div className="min-w-[240px] flex-1">
            <label htmlFor="busca" className="t7-label mb-2 block">
              Buscar por código, nick ou UID
            </label>
            <div className="t7-field">
              <input
                id="busca"
                className="t7-input"
                maxLength={60}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
              />
            </div>
          </div>
          <Button type="submit" variant="outline">
            <Search aria-hidden="true" className="size-4" />
            Buscar
          </Button>
          {q || draft ? (
            <Button
              variant="ghost"
              onClick={() => {
                setDraft("");
                setQ("");
              }}
            >
              <X aria-hidden="true" className="size-4" />
              Limpar
            </Button>
          ) : null}
        </form>
      </div>
      <DataTable
        caption="Inscrições"
        columns={COLUMNS}
        rows={rows}
        getKey={(r) => r.id}
        rowHref={(r) => `/gestao/inscricoes/${r.id}`}
        loading={list.isPending}
        error={list.isError ? list.error : undefined}
        onRetry={() => void list.refetch()}
        empty={<EmptyState title="Nenhuma inscrição neste filtro." />}
        hasMore={!!list.hasNextPage}
        loadingMore={list.isFetchingNextPage}
        onLoadMore={() => void list.fetchNextPage()}
      />
    </div>
  );
}
