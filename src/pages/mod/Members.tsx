import { MoreHorizontal, Search, X } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import type { ModMemberItem } from "@shared/api-types";
import { MEMBER_FLAGS, MEMBER_STATUSES, type MemberFlag, type MemberStatus } from "@shared/constants";
import { ChoiceGroup } from "@/components/common/ChoiceGroup";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { FormField } from "@/components/common/FormField";
import { DataTable, type Column } from "@/components/common/DataTable";
import { PageHeader } from "@/components/common/PageHeader";
import { Badge, StatusBadge } from "@/components/common/StatusBadge";
import { EmptyState } from "@/components/common/states";
import { SwitchField } from "@/components/common/SwitchField";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useMe } from "@/features/account/hooks";
import {
  useConfirmMemberIntegration,
  useMemberAdmin,
  useMemberStatus,
  useModMembers,
  useRequestBan,
  useRequestTransfer,
  useChangeMemberDiscord,
  useSetFlags,
} from "@/features/mod/hooks";
import { ApiError } from "@/lib/errors";
import { formatDate } from "@/lib/format";
import { MEMBER, roleCode } from "@/lib/labels";
import { can, canSub } from "@/lib/permissions";
import { DISCORD_SYNC_LABEL, FLAG_LABEL } from "@/lib/permissionLabels";
import { usePageTitle } from "@/lib/page";

type Filter = MemberStatus | "ALL";

interface Pending {
  /** Abre um diálogo próprio (com campos) em vez do diálogo de confirmação padrão. */
  open?: () => void;
  title: string;
  summary: ReactNode;
  confirm: string;
  variant: "primary" | "destructive" | "outline";
  withNote?: boolean;
  run: (note?: string) => Promise<unknown>;
}

const needReason = (note: string | undefined): string => {
  const t = (note ?? "").trim();
  if (t.length < 5)
    throw new ApiError({
      status: 400,
      code: "VALIDATION_FAILED",
      message: "Explique o motivo (ao menos 5 caracteres).",
    });
  return t;
};

export default function MembersPage() {
  usePageTitle("Membros");
  const { me } = useMe();
  const [filter, setFilter] = useState<Filter>("ALL");
  const [noDivision, setNoDivision] = useState(false);
  const [draft, setDraft] = useState("");
  const [q, setQ] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  // Quem abriu o diálogo (o menu some junto): o foco volta ao botão "Ações" dessa linha.
  const actionsOf = useRef<number | null>(null);
  const list = useModMembers(filter, q, noDivision);
  const status = useMemberStatus();
  const admin = useMemberAdmin();
  const flags = useSetFlags();
  const changeDiscord = useChangeMemberDiscord();
  const [discordFor, setDiscordFor] = useState<ModMemberItem | null>(null);
  const [dDisplay, setDDisplay] = useState("");
  const [dUser, setDUser] = useState("");
  const banReq = useRequestBan();
  const transfer = useRequestTransfer();
  const integration = useConfirmMemberIntegration();
  const rows = list.data?.pages.flatMap((p) => p.items) ?? [];
  const isFounder = can(me, "founder");

  // Direitos por linha: Administrador (global) ou Subadmin (só na divisão da linha). O servidor confere de novo.
  const canStatus = (m: ModMemberItem) =>
    can(me, "changeMemberStatus") || (!!m.division && canSub(me, m.division.id, "changeDivisionMemberStatus"));
  const canFlags = (m: ModMemberItem) =>
    can(me, "manageMemberFlags") || (!!m.division && canSub(me, m.division.id, "manageDivisionMemberFlags"));
  const canBan = (m: ModMemberItem) =>
    can(me, "reviewBanRequests") || (!!m.division && canSub(me, m.division.id, "requestMemberBan"));
  const canTransfer = (m: ModMemberItem) =>
    can(me, "assignMembersToDivisions") || (!!m.division && canSub(me, m.division.id, "requestMemberTransfer"));

  /** Ações da linha: só as que esta pessoa pode usar naquela linha (nunca opções inutilizáveis). */
  function actionsFor(m: ModMemberItem): { items: Pending[]; note?: string } {
    const name = `${m.code} · ${m.nick}`;
    if (m.isFounder) return { items: [], note: "Sem ações para o Fundador." };
    const items: Pending[] = [];
    const st = m.memberStatus;
    const isMember = st === "ACTIVE" || st === "INACTIVE";
    const staffTarget = m.role === "ADMIN";
    // Administrador só é alterado pelo Fundador; Subadmin nunca age sobre equipe.
    if (isMember && canStatus(m) && (!staffTarget || isFounder)) {
      if (st === "INACTIVE")
        items.push({
          title: `Ativar ${name}?`,
          summary: "A pessoa volta a ser membro ativo e recupera os cargos do Discord.",
          confirm: "Ativar",
          variant: "primary",
          run: () => status.mutateAsync({ id: m.id, status: "ACTIVE" }),
        });
      else
        items.push({
          title: `Inativar ${name}?`,
          summary:
            "A pessoa passa a membro inativo: continua ocupando a vaga na divisão, mas perde permissões e os cargos internos do Discord.",
          confirm: "Inativar",
          variant: "outline",
          run: () => status.mutateAsync({ id: m.id, status: "INACTIVE" }),
        });
    }
    if (isMember && canBan(m) && !(staffTarget && !isFounder && !can(me, "reviewBanRequests")))
      items.push({
        title: `${can(me, "reviewBanRequests") ? "Pedir banimento de" : "Pedir banimento de"} ${name}?`,
        summary:
          "Isto abre um PEDIDO: ninguém é banido agora. O Fundador (ou um Administrador autorizado) decide na tela Banimentos. Escreva o motivo.",
        confirm: "Enviar pedido",
        variant: "destructive",
        withNote: true,
        run: (note) => banReq.mutateAsync({ id: m.id, reason: needReason(note) }),
      });
    if (isMember && canTransfer(m) && !can(me, "assignMembersToDivisions"))
      items.push({
        title: `Pedir transferência de ${name}?`,
        summary:
          "Isto abre um PEDIDO para quem aloca membros: nada muda agora. Diga na nota para qual divisão e por quê.",
        confirm: "Enviar pedido",
        variant: "primary",
        withNote: true,
        run: (note) => transfer.mutateAsync({ id: m.id, toDivisionId: null, note: needReason(note) }),
      });
    if (isFounder && st === "ACTIVE" && m.role === "PLAYER")
      items.push({
        title: `Dar Administrador a ${name}?`,
        summary: "A pessoa vira Administradora SEM nenhuma permissão. Você libera o que quiser em Permissões.",
        confirm: "Dar Administrador",
        variant: "primary",
        run: () => admin.mutateAsync({ id: m.id, admin: true }),
      });
    if (isFounder && m.role === "ADMIN")
      items.push({
        title: `Tirar Administrador de ${name}?`,
        summary: "A pessoa volta a ser Jogadora e perde as exceções de permissão.",
        confirm: "Tirar Administrador",
        variant: "outline",
        run: () => admin.mutateAsync({ id: m.id, admin: false }),
      });
    // Troca de Discord: a pessoa avisa a administração; quem pode (Fundador, Admin ou Subadmin da divisão) grava o novo Discord.
    if (isMember && canFlags(m) && (!staffTarget || isFounder))
      items.push({
        title: `Trocar o Discord de ${name}?`,
        summary: "",
        confirm: "Trocar Discord",
        variant: "outline",
        run: () => Promise.resolve(),
        open: () => {
          setDDisplay("");
          setDUser("");
          setDiscordFor(m);
        },
      });
    if (m.integrationStatus === "PENDING" && canFlags(m))
      items.push({
        title: `Confirmar a integração de ${name}?`,
        summary: "Confirma que a pessoa entrou nas comunidades do clã.",
        confirm: "Confirmar integração",
        variant: "primary",
        run: () => integration.mutateAsync(m.id),
      });
    return { items, note: items.length === 0 ? "Sem ações disponíveis." : undefined };
  }

  const flagCell = (m: ModMemberItem, f: MemberFlag) => {
    const applicable = !(
      (f === "whatsappJoined" && m.commPlatform === "DISCORD") ||
      (f === "discordJoined" && m.commPlatform === "WHATSAPP")
    );
    if (!applicable)
      return (
        <span className="text-text-3" aria-label="Não se aplica">
          —
        </span>
      );
    return (
      <input
        type="checkbox"
        className="size-5 cursor-pointer accent-[var(--brand)]"
        checked={m.flags[f]}
        disabled={!canFlags(m) || flags.isPending}
        aria-label={`${FLAG_LABEL[f]} — ${m.nick}`}
        onChange={(e) => flags.mutate({ id: m.id, flags: { [f]: e.target.checked } })}
      />
    );
  };

  const columns: Column<ModMemberItem>[] = [
    { key: "code", header: "Código", primary: true, cell: (m) => <span className="t7-mono">{m.code}</span> },
    { key: "nick", header: "Nick", cell: (m) => m.nick },
    { key: "uid", header: "UID", cell: (m) => <span className="t7-mono">{m.uid}</span> },
    { key: "status", header: "Situação", cell: (m) => <StatusBadge axis="member" code={m.memberStatus} /> },
    { key: "role", header: "Cargo", cell: (m) => <StatusBadge axis="role" code={roleCode(m.role, m.isFounder)} /> },
    {
      key: "division",
      header: "Divisão",
      cell: (m) =>
        m.division?.name ?? (m.waitingDivision ? <Badge tone="warn">Aguardando divisão</Badge> : "Não atribuída"),
    },
    {
      key: "subadmin",
      header: "Subadmin de",
      cell: (m) => (m.subadminOf.length > 0 ? m.subadminOf.map((d) => d.divisionName).join(", ") : "—"),
    },
    ...MEMBER_FLAGS.map<Column<ModMemberItem>>((f) => ({ key: f, header: FLAG_LABEL[f], cell: (m) => flagCell(m, f) })),
    {
      key: "discord",
      header: "Discord",
      cell: (m) => (
        <Badge
          tone={
            m.discord.syncStatus === "SYNCED"
              ? "ok"
              : m.discord.syncStatus === "FAILED"
                ? "danger"
                : m.discord.linked
                  ? "warn"
                  : "neutral"
          }
        >
          {DISCORD_SYNC_LABEL[m.discord.syncStatus]}
        </Badge>
      ),
    },
    {
      key: "ban",
      header: "Banimento",
      cell: (m) => (m.pendingBanRequest ? <Badge tone="warn">Pedido pendente</Badge> : "—"),
    },
    {
      key: "integration",
      header: "Integração",
      cell: (m) => <StatusBadge axis="integration" code={m.integrationStatus} />,
    },
    { key: "since", header: "Membro desde", cell: (m) => formatDate(m.memberSince) },
    {
      key: "actions",
      header: "Ações",
      className: "relative z-[1]",
      cell: (m) => {
        const { items, note } = actionsFor(m);
        if (items.length === 0) return <span className="text-sm text-text-3">{note}</span>;
        return (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" aria-label={`Ações de ${m.nick}`} data-actions-for={m.id}>
                <MoreHorizontal aria-hidden="true" className="size-4" />
                Ações
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              {items.map((it) => (
                <DropdownMenuItem
                  key={it.title}
                  onSelect={() => {
                    actionsOf.current = m.id;
                    if (it.open) it.open();
                    else setPending(it);
                  }}
                >
                  {it.confirm}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        );
      },
    },
  ];

  return (
    <div>
      <PageHeader
        title="Membros"
        description="Situação, cargo e divisão de cada pessoa, com as marcações de acompanhamento. Você só vê o que o seu cargo permite. Abra uma linha para ver o perfil."
      />
      <div className="mb-6 space-y-4">
        <ChoiceGroup
          id="situacao"
          label="Situação"
          options={[
            { value: "ALL" as Filter, label: "Todos" },
            ...MEMBER_STATUSES.map((s) => ({ value: s as Filter, label: MEMBER[s].text })),
          ]}
          value={filter}
          onChange={setFilter}
        />
        <SwitchField label="Só quem está sem divisão" checked={noDivision} onCheckedChange={setNoDivision} />
        <form
          role="search"
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            setQ(draft.trim());
          }}
        >
          <div className="min-w-[240px] flex-1">
            <label htmlFor="busca-membros" className="t7-label mb-2 block">
              Buscar por código, nick ou UID
            </label>
            <div className="t7-field">
              <input
                id="busca-membros"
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
        caption="Membros"
        columns={columns}
        rows={rows}
        getKey={(m) => m.id}
        rowHref={(m) => `/gestao/inscricoes/${m.id}`}
        loading={list.isPending}
        error={list.isError ? list.error : undefined}
        onRetry={() => void list.refetch()}
        empty={<EmptyState title="Nenhum membro encontrado." />}
        hasMore={!!list.hasNextPage}
        loadingMore={list.isFetchingNextPage}
        onLoadMore={() => void list.fetchNextPage()}
      />
      <ConfirmDialog
        open={discordFor !== null}
        onOpenChange={(o) => !o && setDiscordFor(null)}
        title={`Trocar o Discord de ${discordFor?.code ?? ""} · ${discordFor?.nick ?? ""}?`}
        summary={
          <div className="space-y-3">
            <p>
              Grave o novo Discord que a pessoa informou. Se já houver Discord vinculado, o bot remove os cargos
              internos e o vínculo é desfeito; depois a própria pessoa gera um código novo no Perfil.
            </p>
            <FormField
              id="novo-discord-nome"
              label="Nome de exibição do Discord"
              value={dDisplay}
              onChange={(e) => setDDisplay(e.target.value)}
              autoComplete="off"
            />
            <FormField
              id="novo-discord-usuario"
              label="Usuário do Discord"
              value={dUser}
              onChange={(e) => setDUser(e.target.value)}
              autoComplete="off"
            />
          </div>
        }
        confirmLabel="Trocar Discord"
        variant="outline"
        onConfirm={() =>
          discordFor
            ? changeDiscord.mutateAsync({
                id: discordFor.id,
                discordDisplay: dDisplay.trim(),
                discordUsername: dUser.trim(),
              })
            : Promise.resolve()
        }
        returnFocusTo={() =>
          actionsOf.current === null
            ? null
            : document.querySelector<HTMLElement>(`[data-actions-for="${String(actionsOf.current)}"]`)
        }
      />
      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(o) => !o && setPending(null)}
        title={pending?.title ?? ""}
        summary={pending?.summary}
        confirmLabel={pending?.confirm ?? "Confirmar"}
        variant={pending?.variant ?? "primary"}
        withNote={pending?.withNote ?? false}
        onConfirm={(note) => (pending ? pending.run(note) : Promise.resolve())}
        returnFocusTo={() =>
          actionsOf.current === null
            ? null
            : document.querySelector<HTMLElement>(`[data-actions-for="${String(actionsOf.current)}"]`)
        }
      />
    </div>
  );
}
