import { useQueryClient } from "@tanstack/react-query";
import { ExternalLink, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { Alert } from "@/components/common/Alert";
import { Badge, StatusBadge } from "@/components/common/StatusBadge";
import { LoadingState } from "@/components/common/states";
import { CornerBrackets } from "@/components/hud/CornerBrackets";
import { HudCaption } from "@/components/hud/HudCaption";
import { StatCard } from "@/components/hud/StatCard";
import { Container } from "@/components/layout/Container";
import { Button, buttonVariants } from "@/components/ui/button";
import { useMe } from "@/features/account/hooks";
import { EvaluationPanel } from "@/features/player/EvaluationPanel";
import { useMyEvents } from "@/features/player/hooks";
import { Timeline } from "@/features/player/Timeline";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { nextStepText } from "@/lib/labels";
import { usePageTitle } from "@/lib/page";
import { keys } from "@/lib/query";

const JUST_APPLIED =
  "Cadastro recebido com sucesso! Aguarde enquanto a equipe verifica suas informações. Você será informado quando houver uma atualização.";

export default function DashboardPage() {
  usePageTitle("Meu processo");
  const { me, isFetching, refetch } = useMe();
  const events = useMyEvents();
  const qc = useQueryClient();
  const location = useLocation();
  const navigate = useNavigate();
  const [justApplied] = useState(() => !!(location.state as { justApplied?: boolean } | null)?.justApplied);
  const [announce, setAnnounce] = useState("");
  const manual = useRef(false);
  const seen = useRef(false);

  // A confirmação do cadastro aparece uma vez: some do histórico do navegador logo depois de lida.
  useEffect(() => {
    if (justApplied) navigate(location.pathname, { replace: true, state: null });
  }, [justApplied, navigate, location.pathname]);

  // Ao abrir a página, marca os avisos como vistos (depois de carregá-los, para o destaque "NOVO" aparecer nesta visita).
  useEffect(() => {
    const unseen = events.data?.pages.some((p) => p.items.some((i) => i.unseen));
    if (seen.current || !unseen) return;
    seen.current = true;
    void api
      .markEventsSeen()
      .then(() => qc.invalidateQueries({ queryKey: keys.me, exact: true }))
      .catch(() => {});
  }, [events.data, qc]);

  useEffect(() => {
    if (!isFetching && manual.current) {
      manual.current = false;
      setAnnounce("Atualizado");
      const t = setTimeout(() => setAnnounce(""), 3000);
      return () => clearTimeout(t);
    }
  }, [isFetching]);

  if (!me) return null;
  const ev = me.evaluation;
  const next = nextStepText(me);
  const links = me.integrationLinks;
  const showIntegration =
    (me.integrationStatus === "PENDING" || me.integrationStatus === "CONFIRMED") &&
    !!links &&
    !!(links.discord || links.whatsapp);

  return (
    <Container className="space-y-8 py-8 md:py-12">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="t7-h1 t7-bar" tabIndex={-1} data-focus-target="">
            {me.nick}
          </h1>
          <HudCaption decorative={false} className="mt-3">
            {me.code}
          </HudCaption>
        </div>
        <Button
          variant="ghost"
          disabled={isFetching}
          onClick={() => {
            manual.current = true;
            void refetch();
            void qc.invalidateQueries({ queryKey: keys.meEvents });
          }}
        >
          <RefreshCw aria-hidden="true" className={cn("size-4", isFetching && "animate-spin")} />
          Atualizar
        </Button>
        <p className="sr-only" role="status" aria-live="polite">
          {announce}
        </p>
      </header>

      {justApplied ? <Alert tone="ok">{JUST_APPLIED}</Alert> : null}

      <section aria-labelledby="proximo-titulo" className="t7-card t7-card-accent">
        <CornerBrackets size={14} />
        <p className="t7-kicker mb-2">// PRÓXIMO PASSO</p>
        <h2 id="proximo-titulo" className="sr-only">
          Próximo passo
        </h2>
        <p className="text-lg">{next}</p>
      </section>

      <section aria-labelledby="situacao-titulo">
        <h2 id="situacao-titulo" className="sr-only">
          Situação
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <StatCard label="CADASTRO">
            <StatusBadge axis="application" code={me.applicationStatus} />
          </StatCard>
          <StatCard label="AVALIAÇÃO">
            {ev ? <StatusBadge axis="attempt" code={ev.state} /> : <Badge>Sem avaliação</Badge>}
          </StatCard>
          <StatCard label="MEMBRO">
            <StatusBadge axis="member" code={me.memberStatus} />
          </StatCard>
          <StatCard label="DIVISÃO">
            {me.division ? <Badge tone="info">{me.division.name}</Badge> : <Badge>Não atribuída</Badge>}
          </StatCard>
          <StatCard label="INTEGRAÇÃO">
            <StatusBadge axis="integration" code={me.integrationStatus} />
          </StatCard>
        </div>
      </section>

      {ev ? <EvaluationPanel ev={ev} nextStep={next} /> : null}

      {showIntegration ? (
        <section aria-labelledby="integracao-titulo" className="t7-card">
          <p className="t7-kicker mb-2">// INTEGRAÇÃO</p>
          <h2 id="integracao-titulo" className="t7-h3 mb-2">
            Comunidades do clã
          </h2>
          <p className="mb-4 flex flex-wrap items-center gap-3 text-text-2">
            <StatusBadge axis="integration" code={me.integrationStatus} />
            {me.integrationStatus === "PENDING" ? "Aguardando confirmação da equipe" : null}
          </p>
          <div className="flex flex-col gap-3 sm:flex-row">
            {links?.discord ? (
              <a
                href={links.discord}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonVariants({ variant: "outline" })}
              >
                Entrar no Discord
                <ExternalLink aria-hidden="true" className="size-4" />
                <span className="sr-only">(abre em nova aba)</span>
              </a>
            ) : null}
            {links?.whatsapp ? (
              <a
                href={links.whatsapp}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonVariants({ variant: "outline" })}
              >
                Entrar no WhatsApp
                <ExternalLink aria-hidden="true" className="size-4" />
                <span className="sr-only">(abre em nova aba)</span>
              </a>
            ) : null}
          </div>
        </section>
      ) : null}

      <Timeline events={events} />
    </Container>
  );
}

export function DashboardSkeleton() {
  return <LoadingState rows={4} />;
}
