import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import type { DivisionMoveResult, DivisionView } from "@shared/api-types";
import { LIMITS } from "@shared/constants";
import { parsePlayerCode } from "@shared/code";
import { divisionCreateSchema, divisionPatchSchema } from "@shared/schemas";
import { Alert } from "@/components/common/Alert";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { FormField } from "@/components/common/FormField";
import { PageHeader } from "@/components/common/PageHeader";
import { Badge } from "@/components/common/StatusBadge";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { SwitchField } from "@/components/common/SwitchField";
import { useMe } from "@/features/account/hooks";
import { api } from "@/lib/api";
import { can } from "@/lib/permissions";
import { formatDateTime } from "@/lib/format";
import { Checkbox } from "@/components/ui/checkbox";
import {
  useAssignLeader,
  useCreateDivision,
  useDeactivateDivision,
  useDeleteDivision,
  useRearmLeadership,
  useRemoveLeader,
  useDivisions,
  useModMembers,
  useMoveMembers,
  usePatchDivision,
  usePreviewMove,
} from "@/features/mod/hooks";
import { ApiError, errorMessage } from "@/lib/errors";
import { usePageTitle } from "@/lib/page";

const firstIssue = (
  r: { success: boolean; error?: { issues: Array<{ path: PropertyKey[]; message: string }> } },
  key: string,
) => r.error?.issues.find((i) => i.path[0] === key)?.message;
const serverField = (e: unknown, key: string) => (e instanceof ApiError ? e.fields?.[key] : undefined);

function Occupancy({ d }: { d: DivisionView }) {
  const pct = d.capacity > 0 ? Math.min(100, Math.round((d.occupied / d.capacity) * 100)) : 0;
  return (
    <div>
      <p className="t7-mono mb-1 text-sm">
        {d.occupied}/{d.capacity} <span className="text-text-3">ocupadas · {d.free} livres</span>
      </p>
      <div className="t7-progress" aria-hidden="true">
        <i style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function Leaders({ d, founder }: { d: DivisionView; founder: boolean }) {
  const assign = useAssignLeader();
  const remove = useRemoveLeader();
  const [code, setCode] = useState("");
  const id = parsePlayerCode(code.trim());
  return (
    <div className="space-y-3">
      <h4 className="t7-label">Subadministradores ({d.leaderCount}/2)</h4>
      {d.noLeaderAlert ? (
        <Alert tone="warn" title="Divisão sem Subadministrador">
          A divisão funciona normalmente, mas ainda não tem liderança.
        </Alert>
      ) : null}
      <ul className="m-0 list-none space-y-2 p-0">
        {d.leaders.map((l) => (
          <li key={l.id} className="flex flex-wrap items-center justify-between gap-2">
            <span>
              <span className="t7-mono text-sm">{l.code}</span> · {l.nick}
              {founder && l.permissions ? <span className="t7-help"> ({l.permissions.length} permissões)</span> : null}
            </span>
            {founder ? (
              <Button
                size="sm"
                variant="ghost"
                loading={remove.isPending}
                loadingText="Removendo…"
                onClick={() => remove.mutate({ divisionId: d.id, playerId: l.id })}
              >
                Remover
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {founder && d.active && d.leaderCount < 2 ? (
        <div className="flex flex-wrap items-end gap-3">
          <FormField
            id={`ld-${d.id}`}
            label="Código do membro"
            mono
            value={code}
            onChange={(e) => setCode(e.target.value)}
            help="Ex.: 7DS-C0007. Designar não concede nenhuma permissão."
            className="min-w-[220px] flex-1"
          />
          <Button
            variant="outline"
            disabled={id === null}
            loading={assign.isPending}
            loadingText="Designando…"
            onClick={() =>
              id !== null && assign.mutate({ divisionId: d.id, playerId: id }, { onSuccess: () => setCode("") })
            }
          >
            Designar
          </Button>
        </div>
      ) : null}
      {assign.error ? <Alert tone="danger">{errorMessage(assign.error)}</Alert> : null}
      {remove.error ? <Alert tone="danger">{errorMessage(remove.error)}</Alert> : null}
    </div>
  );
}

function DeactivateDialog({
  d,
  open,
  onOpenChange,
}: {
  d: DivisionView;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const preview = useQuery({
    queryKey: ["mod", "deactivation", d.id],
    queryFn: () => api.deactivationPreview(d.id),
    enabled: open,
    staleTime: 0,
  });
  const run = useDeactivateDivision();
  const [mode, setMode] = useState<"MANUAL" | "AUTO">("AUTO");
  const p = preview.data;
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Desativar ${d.name}?`}
      summary={
        preview.isPending ? (
          "Calculando a redistribuição…"
        ) : !p ? (
          "Não foi possível calcular a prévia."
        ) : (
          <div className="space-y-3">
            <p>
              {p.members.length} integrante(s). Vagas livres nas outras divisões elegíveis: {p.freeElsewhere}.
            </p>
            <label className="flex items-start gap-2">
              <input
                type="radio"
                name={`modo-${d.id}`}
                checked={mode === "AUTO"}
                onChange={() => setMode("AUTO")}
                disabled={!p.autoPossible}
              />
              <span>
                <strong>Redistribuir automaticamente</strong> (tudo ou nada: menor contagem, com rodízio).{" "}
                {p.autoPossible ? "Cabe todo mundo." : `Não cabe: faltam ${p.shortfall} vaga(s). Ninguém seria movido.`}
              </span>
            </label>
            <label className="flex items-start gap-2">
              <input
                type="radio"
                name={`modo-${d.id}`}
                checked={mode === "MANUAL"}
                onChange={() => setMode("MANUAL")}
              />
              <span>
                <strong>Manual</strong>: todos ficam ativos <em>sem divisão</em> (perdem só o cargo da divisão no
                Discord) e você aloca depois.
              </span>
            </label>
            <p className="t7-help">Os Subadministradores da divisão são removidos. Não há desfazer automático.</p>
          </div>
        )
      }
      confirmLabel="Desativar divisão"
      variant="destructive"
      onConfirm={() => run.mutateAsync({ id: d.id, mode: p?.autoPossible === false ? "MANUAL" : mode })}
    />
  );
}

function DivisionCard({ d }: { d: DivisionView }) {
  const { me } = useMe();
  const founder = can(me, "founder");
  const canCapacity = founder || can(me, "manageDivisionCapacity");
  const canActivation = founder || can(me, "manageDivisionActivation");
  const patch = usePatchDivision();
  const del = useDeleteDivision();
  const rearm = useRearmLeadership();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(d.name);
  const [cap, setCap] = useState(String(d.capacity));
  const [removing, setRemoving] = useState(false);
  const [deactivating, setDeactivating] = useState(false);
  const body = {
    ...(founder && name.trim() !== d.name ? { name: name.trim() } : {}),
    ...(canCapacity && Number(cap) !== d.capacity ? { capacity: Number(cap) } : {}),
  };
  const check = divisionPatchSchema.safeParse(body);
  const dirty = Object.keys(body).length > 0;

  return (
    <li className="t7-card space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="t7-h3">{d.name}</h3>
        <Badge tone={d.active ? "ok" : "neutral"}>{d.active ? "Ativa" : "Inativa"}</Badge>
      </div>
      <Occupancy d={d} />
      {d.memberCounts ? (
        <p className="t7-help">
          {d.memberCounts.active} ativos · {d.memberCounts.inactive} inativos (os dois ocupam vaga) · {d.recentEntries}{" "}
          entrada(s) nos últimos 7 dias
        </p>
      ) : null}
      {d.leadershipReviewState === "DUE" ? (
        <Alert tone="warn" title="Hora de escolher a liderança">
          15 novas entradas em menos de 7 dias
          {d.leadershipReviewTriggeredAt ? ` (aviso em ${formatDateTime(d.leadershipReviewTriggeredAt)})` : ""}. Inicie
          a convivência de 7 dias, faça a votação anônima fora do site e registre os 2 escolhidos abaixo.
          {founder ? (
            <div className="mt-2">
              <Button
                size="sm"
                variant="outline"
                loading={rearm.isPending}
                loadingText="Rearmando…"
                onClick={() => rearm.mutate(d.id)}
              >
                Já tratei: rearmar o aviso
              </Button>
            </div>
          ) : null}
        </Alert>
      ) : null}
      {founder ? (
        <PatchSwitch id={d.id} checked={d.autoAllocationEnabled} />
      ) : (
        <p className="t7-help">
          Distribuição automática: {d.autoAllocationEnabled ? "ligada" : "desligada"} (só o Fundador altera).
        </p>
      )}
      <Leaders d={d} founder={founder} />
      {editing ? (
        <div className="space-y-4">
          <div className="grid gap-5 sm:grid-cols-2">
            {founder ? (
              <FormField
                id={`dn-${d.id}`}
                label="Nome da divisão"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={LIMITS.divisionNameMax + 10}
                error={
                  (dirty && !check.success ? firstIssue(check, "name") : undefined) ?? serverField(patch.error, "name")
                }
              />
            ) : null}
            {canCapacity ? (
              <FormField
                id={`dc-${d.id}`}
                label="Capacidade"
                inputMode="numeric"
                value={cap}
                onChange={(e) => setCap(e.target.value)}
                help={`Nunca abaixo de ${d.occupied} (integrantes atuais).`}
                error={dirty && !check.success ? firstIssue(check, "capacity") : undefined}
              />
            ) : null}
          </div>
          {patch.error ? <Alert tone="danger">{errorMessage(patch.error)}</Alert> : null}
          <div className="flex gap-3">
            <Button
              variant="outline"
              disabled={!dirty || !check.success}
              loading={patch.isPending}
              loadingText="Salvando…"
              onClick={() => patch.mutate({ id: d.id, body }, { onSuccess: () => setEditing(false) })}
            >
              Salvar
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setEditing(false);
                setName(d.name);
                setCap(String(d.capacity));
                patch.reset();
              }}
            >
              Cancelar
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-3">
          {canCapacity || founder ? (
            <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
              Editar
            </Button>
          ) : null}
          {canActivation ? (
            d.active ? (
              d.occupied > 0 ? (
                founder ? (
                  <Button variant="ghost" size="sm" onClick={() => setDeactivating(true)}>
                    Desativar…
                  </Button>
                ) : (
                  <span className="t7-help">Divisão com integrantes: só o Fundador desativa.</span>
                )
              ) : (
                <Button
                  variant="ghost"
                  size="sm"
                  loading={patch.isPending}
                  loadingText="Salvando…"
                  onClick={() => patch.mutate({ id: d.id, body: { active: false } })}
                >
                  Desativar
                </Button>
              )
            ) : (
              <Button
                variant="ghost"
                size="sm"
                loading={patch.isPending}
                loadingText="Salvando…"
                onClick={() => patch.mutate({ id: d.id, body: { active: true } })}
              >
                Ativar
              </Button>
            )
          ) : null}
          {founder ? (
            <Button variant="destructive" size="sm" onClick={() => setRemoving(true)}>
              Remover
            </Button>
          ) : null}
        </div>
      )}
      {!editing && patch.error ? <Alert tone="danger">{errorMessage(patch.error)}</Alert> : null}
      {founder ? <DeactivateDialog d={d} open={deactivating} onOpenChange={setDeactivating} /> : null}
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title={`Remover a divisão ${d.name}?`}
        summary="Só é possível remover uma divisão vazia e sem histórico. Caso contrário, o servidor recusa e ninguém é movido; desative em vez de apagar."
        confirmLabel="Remover divisão"
        variant="destructive"
        onConfirm={() => del.mutateAsync(d.id)}
      />
    </li>
  );
}

function PatchSwitch({ id, checked }: { id: number; checked: boolean }) {
  const patch = usePatchDivision();
  return (
    <SwitchField
      label="Receber novos integrantes automaticamente"
      help="Desligada: a divisão não entra no sorteio da distribuição automática (alocação manual continua possível)."
      checked={checked}
      disabled={patch.isPending}
      onCheckedChange={(v) => patch.mutate({ id, body: { autoAllocationEnabled: v } })}
    />
  );
}

function NewDivision() {
  const create = useCreateDivision();
  const [name, setName] = useState("");
  const [cap, setCap] = useState(String(LIMITS.divisionCapacityDefault));
  const [touched, setTouched] = useState(false);
  const check = divisionCreateSchema.safeParse({ name, capacity: Number(cap) });
  return (
    <form
      className="t7-card space-y-5"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        setTouched(true);
        if (check.success)
          create.mutate(check.data, {
            onSuccess: () => {
              setName("");
              setTouched(false);
            },
          });
      }}
    >
      <h3 className="t7-h3">Nova divisão</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          id="nd-name"
          label="Nome da divisão"
          value={name}
          onChange={(e) => setName(e.target.value)}
          help={`De ${LIMITS.divisionNameMin} a ${LIMITS.divisionNameMax} caracteres.`}
          error={touched && !check.success ? firstIssue(check, "name") : serverField(create.error, "name")}
        />
        <FormField
          id="nd-cap"
          label="Capacidade"
          inputMode="numeric"
          value={cap}
          onChange={(e) => setCap(e.target.value)}
          help={`De ${LIMITS.divisionCapacityMin} a ${LIMITS.divisionCapacityMax}; padrão ${LIMITS.divisionCapacityDefault}.`}
          error={touched && !check.success ? firstIssue(check, "capacity") : undefined}
        />
      </div>
      {create.error ? <Alert tone="danger">{errorMessage(create.error)}</Alert> : null}
      <Button type="submit" variant="outline" loading={create.isPending} loadingText="Criando…">
        Criar divisão
      </Button>
    </form>
  );
}

interface Picked {
  id: number;
  code: string;
  nick: string;
  division: string | null;
}

function MovePanel({ divisions }: { divisions: DivisionView[] }) {
  const [draft, setDraft] = useState("");
  const [q, setQ] = useState("");
  const list = useModMembers("ACTIVE", q);
  const [picked, setPicked] = useState<Map<number, Picked>>(new Map());
  const [dest, setDest] = useState<string>("");
  const [preview, setPreview] = useState<DivisionMoveResult | null>(null);
  const previewM = usePreviewMove();
  const moveM = useMoveMembers();
  const rows = list.data?.pages.flatMap((p) => p.items) ?? [];
  const toDivisionId = dest === "" ? undefined : dest === "none" ? null : Number(dest);
  const ids = useMemo(() => [...picked.keys()], [picked]);
  const active = divisions.filter((d) => d.active);
  const reset = () => {
    setPreview(null);
    previewM.reset();
    moveM.reset();
  };

  const toggle = (m: { id: number; code: string; nick: string; division: { name: string } | null }, on: boolean) => {
    const next = new Map(picked);
    if (on) next.set(m.id, { id: m.id, code: m.code, nick: m.nick, division: m.division?.name ?? null });
    else next.delete(m.id);
    setPicked(next);
    reset();
  };

  const canPreview = toDivisionId !== undefined && ids.length > 0 && ids.length <= LIMITS.moveMax;
  const blockedReason = !preview
    ? "Veja a prévia antes de confirmar."
    : !preview.fits
      ? (preview.reason ?? "A divisão não tem espaço para todos os selecionados.")
      : null;

  return (
    <div className="space-y-10">
      <div>
        <h3 className="t7-label mb-4">
          1. Selecionar integrantes ({ids.length} selecionados · até {LIMITS.moveMax})
        </h3>
        <form
          role="search"
          className="mb-3 flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            setQ(draft.trim());
          }}
        >
          <div className="min-w-[220px] flex-1">
            <label htmlFor="busca-mover" className="t7-label mb-2 block">
              Buscar por código, nick ou UID
            </label>
            <div className="t7-field">
              <input
                id="busca-mover"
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
        </form>
        {list.isPending ? (
          <LoadingState rows={3} />
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState title="Nenhum membro ativo encontrado." />
        ) : (
          <ul className="m-0 max-h-80 list-none space-y-1 overflow-y-auto border border-border p-2">
            {rows.map((m) => (
              <li key={m.id}>
                <label className="flex min-h-11 cursor-pointer items-center gap-3 px-2 hover:bg-surface-3">
                  <Checkbox
                    checked={picked.has(m.id)}
                    onCheckedChange={(v) => toggle(m, v === true)}
                    aria-label={`Selecionar ${m.code} · ${m.nick}`}
                  />
                  <span className="t7-mono text-sm">{m.code}</span>
                  <span>{m.nick}</span>
                  <span className="ml-auto text-sm text-text-3">{m.division?.name ?? "Sem divisão"}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
        {list.hasNextPage ? (
          <Button
            variant="ghost"
            className="mt-2"
            loading={list.isFetchingNextPage}
            loadingText="Carregando…"
            onClick={() => void list.fetchNextPage()}
          >
            Carregar mais
          </Button>
        ) : null}
        {ids.length > LIMITS.moveMax ? (
          <Alert tone="warn" className="mt-3">
            Selecione no máximo {LIMITS.moveMax} integrantes.
          </Alert>
        ) : null}
      </div>

      <div>
        <label htmlFor="destino" className="t7-label mb-2 block">
          2. Destino
        </label>
        <div className="t7-field max-w-sm">
          <select
            id="destino"
            className="t7-input"
            value={dest}
            onChange={(e) => {
              setDest(e.target.value);
              reset();
            }}
          >
            <option value="">Escolha o destino…</option>
            <option value="none">Sem divisão</option>
            {active.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} ({d.occupied}/{d.capacity})
              </option>
            ))}
          </select>
        </div>
        <p className="t7-help mt-2">Escolher o destino não move ninguém. Só a confirmação, no passo 4, move.</p>
      </div>

      <div className="space-y-4">
        <h3 className="t7-label">3. Prévia</h3>
        <Button
          variant="outline"
          disabled={!canPreview}
          loading={previewM.isPending}
          loadingText="Calculando…"
          onClick={() => {
            if (toDivisionId === undefined) return;
            previewM.mutate({ toDivisionId, playerIds: ids }, { onSuccess: setPreview });
          }}
        >
          Ver prévia
        </Button>
        {previewM.error ? <Alert tone="danger">{errorMessage(previewM.error)}</Alert> : null}
        {preview ? (
          <div className="space-y-2" aria-live="polite">
            <Alert
              tone={preview.fits ? "ok" : "danger"}
              title={preview.fits ? "Cabe na divisão." : "Não cabe na divisão."}
            >
              {preview.toDivision
                ? `${preview.toDivision.name}: ${preview.toDivision.free} vagas livres. `
                : "Destino: sem divisão. "}
              {preview.changing} {preview.changing === 1 ? "integrante mudaria" : "integrantes mudariam"} de divisão.
              {preview.reason ? ` ${preview.reason}` : ""}
            </Alert>
            <ul className="m-0 list-none space-y-1 p-0 text-sm">
              {preview.moves.map((m) => (
                <li key={m.playerId} className="t7-mono">
                  {m.code} · {m.nick} — sai de {m.from?.name ?? "Sem divisão"}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>

      <div className="space-y-4">
        <h3 className="t7-label">4. Confirmar</h3>
        <Button
          variant="primary"
          disabled={!!blockedReason}
          loading={moveM.isPending}
          loadingText="Movendo…"
          onClick={() => {
            if (toDivisionId === undefined) return;
            moveM.mutate(
              { toDivisionId, playerIds: ids },
              {
                onSuccess: () => {
                  setPicked(new Map());
                  setPreview(null);
                },
              },
            );
          }}
        >
          Confirmar movimentação
        </Button>
        {blockedReason ? <p className="t7-help">{blockedReason}</p> : null}
        {moveM.error ? <Alert tone="danger">{errorMessage(moveM.error)}</Alert> : null}
      </div>
    </div>
  );
}

export default function DivisionsPage() {
  usePageTitle("Divisões");
  const { me } = useMe();
  const q = useDivisions();
  const founder = can(me, "founder");
  const data = q.data;
  return (
    <div className="space-y-14">
      <PageHeader
        title="Divisões"
        description="Ocupação, liderança e distribuição automática. Você só vê as divisões que o seu cargo permite."
      />
      {data && data.waitingTotal > 0 ? (
        <section aria-labelledby="espera" className="space-y-4">
          <h2 id="espera" className="t7-kicker">
            // AGUARDANDO DIVISÃO ({data.waitingTotal})
          </h2>
          <Alert tone="warn" title="Aprovados sem divisão">
            Estas pessoas passaram na avaliação, mas nenhuma divisão elegível tem vaga. Entram sozinhas, por ordem de
            aprovação, quando abrir vaga. Ainda NÃO são membros ativos.
          </Alert>
          <ul className="m-0 list-none space-y-1 p-0">
            {data.waiting.map((w) => (
              <li key={w.id} className="t7-mono text-sm">
                {w.code} · {w.nick} — desde {formatDateTime(w.since)}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section aria-labelledby="gerenciamento" className="space-y-6">
        <h2 id="gerenciamento" className="t7-kicker">
          // 01 GERENCIAMENTO
        </h2>
        {q.isPending ? (
          <LoadingState rows={3} rowClassName="h-32" />
        ) : q.isError || !data ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : data.divisions.length === 0 ? (
          <EmptyState title="Nenhuma divisão visível." />
        ) : (
          <ul className="m-0 grid list-none gap-6 p-0 md:grid-cols-2">
            {data.divisions.map((d) => (
              <DivisionCard key={`${d.id}-${d.name}-${d.capacity}-${d.leaderCount}`} d={d} />
            ))}
          </ul>
        )}
        {founder ? <NewDivision /> : null}
      </section>
      {can(me, "assignMembersToDivisions") ? (
        <section aria-labelledby="mover" className="space-y-6">
          <h2 id="mover" className="t7-kicker">
            // 02 MOVER INTEGRANTES
          </h2>
          <div className="t7-card">
            <MovePanel divisions={data?.divisions ?? []} />
          </div>
        </section>
      ) : null}
    </div>
  );
}
