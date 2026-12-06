import { ArrowLeft, ListChecks } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { DescriptionList, Hidden } from "@/components/common/DescriptionList";
import { PageHeader } from "@/components/common/PageHeader";
import { Badge, StatusBadge } from "@/components/common/StatusBadge";
import { ErrorState, LoadingState } from "@/components/common/states";
import { Button, buttonVariants } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useMe } from "@/features/account/hooks";
import { useApplicationActions, type ActionDef } from "@/features/staff/actions";
import { EventItem } from "@/features/staff/EventItem";
import { useStaffPlayer } from "@/features/staff/hooks";
import { ApiError } from "@/lib/errors";
import { formatDateTime, formatPhone } from "@/lib/format";
import { COMM_PLATFORM, EVAL_PLATFORM, GAME_PLATFORM, labelOf, roleCode } from "@/lib/labels";
import { useMediaQuery } from "@/lib/media";
import { usePageTitle } from "@/lib/page";
import type { StaffPlayerDetail } from "@shared/api-types";

const NOT_FOUND = new ApiError({ status: 404, code: "NOT_FOUND", message: "" });

function Block({ n, title, children, id }: { n: string; title: string; children: React.ReactNode; id: string }) {
  return (
    <section aria-labelledby={id} className="t7-card">
      <p className="t7-kicker mb-2">{`// ${n}`}</p>
      <h2 id={id} className="t7-h3 mb-4">
        {title}
      </h2>
      {children}
    </section>
  );
}

function ActionButtons({ actions, onPick }: { actions: ActionDef[]; onPick: (a: ActionDef) => void }) {
  const plain = actions.filter((a) => !a.group);
  const results = actions.filter((a) => a.group === "result");
  return (
    <div className="space-y-4">
      {plain.length > 0 ? (
        <div className="flex flex-wrap gap-3">
          {plain.map((a) => (
            <Button key={a.key} variant={a.variant} onClick={() => onPick(a)}>
              {a.label}
            </Button>
          ))}
        </div>
      ) : null}
      {results.length > 0 ? (
        <div role="group" aria-label="Registrar resultado" className="space-y-2">
          <p className="t7-label">Registrar resultado</p>
          <div className="flex flex-wrap gap-3">
            {results.map((a) => (
              <Button key={a.key} variant={a.variant} onClick={() => onPick(a)}>
                {a.label}
              </Button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Por que não há ação para este cadastro agora (texto de apoio; quem decide o que é permitido é sempre o servidor). */
function noActionReason(
  d: StaffPlayerDetail,
  latest: StaffPlayerDetail["attempts"][number] | undefined,
): string | null {
  if (d.memberStatus === "BANNED")
    return "Esta pessoa está banida. A situação dela só muda pelo Fundador, em Banimentos.";
  if (d.applicationStatus === "REJECTED")
    return "O cadastro foi reprovado. Só quem pode reabrir cadastros vê o botão para isso.";
  if (d.applicationStatus === "PENDING")
    return "O cadastro ainda aguarda decisão de quem tem permissão para aprovar ou reprovar.";
  if (latest?.state === "CHOOSE_PLATFORM")
    return "Esta pessoa ainda precisa escolher a plataforma do teste (WhatsApp ou Discord).";
  if (latest?.state === "QUEUED")
    return "Esta pessoa está na fila e ainda não recebeu vaga. O resultado do teste só pode ser registrado depois que ela receber uma vaga, e uma vaga só é entregue se tiver link de convite (Configurações › Vagas, exclusivo do Fundador).";
  if (latest?.state === "ASSIGNED") return "O resultado deste teste é registrado por quem tem permissão para isso.";
  if (d.memberStatus === "ACTIVE" || d.memberStatus === "INACTIVE")
    return "Esta pessoa já é membro: não há nada pendente no processo dela.";
  return null;
}

function Detail({ d }: { d: StaffPlayerDetail }) {
  const { me } = useMe();
  const wide = useMediaQuery("(min-width: 768px)");
  const actions = useApplicationActions(d, me);
  const [picked, setPicked] = useState<ActionDef | null>(null);
  const [drawer, setDrawer] = useState(false);
  const hidden = (f: string) => d.hiddenFields.includes(f as never);
  const latest = [...d.attempts].sort((a, b) => b.number - a.number)[0];
  const attempts = [...d.attempts].sort((a, b) => b.number - a.number);
  const mobileBar = !wide && actions.length > 0;

  const contactValue = (a: string | null, b: string | null, fmt?: (v: string) => string) =>
    a || b ? [a, b ? (fmt ? fmt(b) : b) : null].filter(Boolean).join(" · ") : "—";

  return (
    <div className={mobileBar ? "space-y-6 pb-24" : "space-y-6"}>
      <PageHeader
        kicker={d.code}
        title={d.nick}
        actions={
          <Link to="/gestao/inscricoes" className={buttonVariants({ variant: "ghost" })}>
            <ArrowLeft aria-hidden="true" className="size-4" />
            Voltar à lista
          </Link>
        }
      />
      <div className="flex flex-wrap gap-2">
        <StatusBadge axis="application" code={d.applicationStatus} />
        {latest ? <StatusBadge axis="attempt" code={latest.state} /> : <Badge>Sem avaliação</Badge>}
        <StatusBadge axis="member" code={d.memberStatus} />
        <StatusBadge axis="integration" code={d.integrationStatus} />
      </div>

      <Block n="01" title="Dados do cadastro" id="dados">
        <DescriptionList
          items={[
            { label: "Código", value: d.code, mono: true },
            { label: "UID", value: d.uid, mono: true },
            { label: "Nick", value: d.nick },
            { label: "Nome", value: hidden("name") ? <Hidden /> : (d.name ?? "—") },
            { label: "Idade", value: hidden("age") ? <Hidden /> : (d.age ?? "—") },
            { label: "Plataforma de jogo", value: labelOf(GAME_PLATFORM, d.gamePlatform) },
            { label: "Plataforma de comunicação", value: labelOf(COMM_PLATFORM, d.commPlatform) },
            {
              label: "Discord",
              value: hidden("discord") ? <Hidden /> : contactValue(d.discordDisplay, d.discordUsername),
            },
            {
              label: "WhatsApp",
              value: hidden("whatsapp") ? <Hidden /> : contactValue(d.whatsappName, d.whatsappNumber, formatPhone),
              mono: false,
            },
          ]}
        />
      </Block>

      <Block n="02" title="Estados do jogador" id="estados">
        <div className="flex flex-wrap gap-2">
          <StatusBadge axis="application" code={d.applicationStatus} />
          {latest ? <StatusBadge axis="attempt" code={latest.state} /> : <Badge>Sem avaliação</Badge>}
          <StatusBadge axis="member" code={d.memberStatus} />
          <Badge tone="info">{d.division?.name ?? "Divisão não atribuída"}</Badge>
          <StatusBadge axis="integration" code={d.integrationStatus} />
          <StatusBadge axis="role" code={roleCode(d.role, d.isFounder)} />
        </div>
      </Block>

      <Block n="03" title="Tentativas de avaliação" id="tentativas">
        {attempts.length === 0 ? (
          <p className="text-text-2">Nenhuma tentativa ainda.</p>
        ) : (
          <ol className="m-0 list-none space-y-3 p-0">
            {attempts.map((a) => (
              <li key={a.id} className="border border-border p-3">
                <p className="mb-2 flex flex-wrap items-center gap-3">
                  <span className="t7-mono text-red">#{a.number}</span>
                  <span>{a.platform ? labelOf(EVAL_PLATFORM, a.platform) : "Plataforma não escolhida"}</span>
                  <StatusBadge axis="attempt" code={a.state} />
                </p>
                <DescriptionList
                  items={[
                    { label: "Vaga", value: a.slot?.name ?? "—" },
                    { label: "Entrou na fila", value: formatDateTime(a.queuedAt) },
                    { label: "Vaga atribuída", value: formatDateTime(a.assignedAt) },
                    { label: 'Marcou "Já entrei"', value: formatDateTime(a.joinedMarkedAt) },
                    { label: "Resultado em", value: formatDateTime(a.resultAt) },
                    { label: "Registrado por", value: a.resultBy ? `${a.resultBy.code} · ${a.resultBy.nick}` : "—" },
                  ]}
                />
              </li>
            ))}
          </ol>
        )}
      </Block>

      <Block n="04" title="Ações" id="acoes">
        {actions.length === 0 ? (
          <>
            <p className="text-text-2">Nenhuma ação disponível neste momento.</p>
            {noActionReason(d, latest) ? <p className="mt-2 text-sm text-text-2">{noActionReason(d, latest)}</p> : null}
          </>
        ) : wide ? (
          <ActionButtons actions={actions} onPick={setPicked} />
        ) : (
          <p className="text-text-2">Use o botão &quot;Ações&quot; na barra inferior.</p>
        )}
      </Block>

      <Block n="05" title="Linha do tempo da equipe" id="linha">
        {d.events.length === 0 ? (
          <p className="text-text-2">Nenhum evento registrado.</p>
        ) : (
          <ol className="t7-timeline">
            {d.events.map((e) => (
              <EventItem key={e.id} e={e} />
            ))}
          </ol>
        )}
      </Block>

      {mobileBar ? (
        <div
          className="fixed inset-x-0 bottom-0 z-[25] border-t border-border bg-surface p-3"
          style={{ paddingBottom: "calc(12px + env(safe-area-inset-bottom, 0px))" }}
        >
          <Sheet open={drawer} onOpenChange={setDrawer}>
            <SheetTrigger asChild>
              <Button variant="primary" className="w-full">
                <ListChecks aria-hidden="true" className="size-4" />
                Ações
              </Button>
            </SheetTrigger>
            <SheetContent side="bottom">
              <SheetTitle className="t7-h3 mb-1">Ações</SheetTitle>
              <SheetDescription className="mb-4 text-sm text-text-2">Cada ação pede confirmação.</SheetDescription>
              <ActionButtons
                actions={actions}
                onPick={(a) => {
                  setDrawer(false);
                  setPicked(a);
                }}
              />
            </SheetContent>
          </Sheet>
        </div>
      ) : null}

      <ConfirmDialog
        open={picked !== null}
        onOpenChange={(o) => !o && setPicked(null)}
        title={picked?.title ?? ""}
        summary={picked?.summary}
        confirmLabel={picked?.confirm ?? "Confirmar"}
        variant={picked?.variant ?? "primary"}
        withNote
        onConfirm={(note) => (picked ? picked.run(note) : Promise.resolve())}
      />
    </div>
  );
}

export default function ApplicationDetailPage() {
  const { id: raw } = useParams();
  const id = Number(raw);
  const valid = Number.isInteger(id) && id > 0;
  const q = useStaffPlayer(id);
  usePageTitle(q.data ? `Inscrição ${q.data.code}` : "Inscrição");

  if (!valid)
    return (
      <>
        <PageHeader title="Inscrição" />
        <ErrorState error={NOT_FOUND} title="Registro não encontrado." />
      </>
    );
  if (q.isPending)
    return (
      <>
        <PageHeader title="Inscrição" />
        <LoadingState rows={4} />
      </>
    );
  if (q.isError || !q.data)
    return (
      <>
        <PageHeader title="Inscrição" />
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      </>
    );
  return <Detail d={q.data} />;
}
