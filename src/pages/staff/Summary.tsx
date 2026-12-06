import { Link } from "react-router";
import { useState } from "react";
import { CountUp } from "@/components/common/CountUp";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { PageHeader } from "@/components/common/PageHeader";
import { RecruitmentPill } from "@/components/common/RecruitmentPill";
import { SwitchField } from "@/components/common/SwitchField";
import { StatusBadge } from "@/components/common/StatusBadge";
import { ErrorState, LoadingState } from "@/components/common/states";
import { CornerBrackets } from "@/components/hud/CornerBrackets";
import { useMe } from "@/features/account/hooks";
import { useSetRecruitment, useStaffSummary } from "@/features/staff/hooks";
import { can } from "@/lib/permissions";
import { usePageTitle } from "@/lib/page";

function Indicator({ to, label, value, note }: { to: string; label: string; value: number; note: string }) {
  return (
    <Link to={to} className="t7-card t7-lock block no-underline">
      <CornerBrackets lock />
      <p className="t7-kicker">{label}</p>
      <CountUp value={value} className="mt-2 block font-display text-5xl leading-none font-extrabold text-text" />
      <p className="t7-mono mt-2 text-xs text-text-2">{value === 0 ? "nenhuma pendência" : note}</p>
    </Link>
  );
}

export default function StaffSummaryPage() {
  usePageTitle("Resumo");
  const { me } = useMe();
  const q = useStaffSummary();
  const set = useSetRecruitment();
  const [target, setTarget] = useState<boolean | null>(null);
  const data = q.data;

  return (
    <div className="space-y-8">
      <PageHeader title="Resumo" description="O que pede ação agora." />
      {q.isPending ? (
        <LoadingState rows={4} rowClassName="h-28" />
      ) : q.isError || !data ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <>
          <section aria-labelledby="recrutamento" className="t7-card flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-3">
              <h2 id="recrutamento" className="t7-kicker">
                // SITUAÇÃO DO RECRUTAMENTO
              </h2>
              <RecruitmentPill state={data.recruitmentOpen ? "open" : "closed"} />
              {data.recruitmentOpen ? null : (
                <p className="text-sm text-text-2">
                  Recrutamento pausado: visitantes veem o aviso de cadastros fechados.
                </p>
              )}
            </div>
            {can(me, "toggleRecruitment") ? (
              <SwitchField
                label="Recrutamento aberto / pausado"
                checked={data.recruitmentOpen}
                onCheckedChange={(v) => setTarget(v)}
              />
            ) : null}
            <ConfirmDialog
              open={target !== null}
              onOpenChange={(o) => !o && setTarget(null)}
              title={target ? "Abrir o recrutamento?" : "Pausar o recrutamento?"}
              summary={
                target
                  ? "Visitantes voltarão a poder enviar novos cadastros."
                  : "Visitantes não conseguirão enviar novos cadastros."
              }
              confirmLabel={target ? "Abrir recrutamento" : "Pausar recrutamento"}
              variant={target ? "primary" : "destructive"}
              onConfirm={() => set.mutateAsync(target === true)}
            />
          </section>

          <section aria-labelledby="pendencias">
            <h2 id="pendencias" className="t7-kicker mb-3">
              // PENDÊNCIAS
            </h2>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Indicator
                to="/gestao/inscricoes?filtro=PENDING_APPLICATION"
                label="CADASTROS PENDENTES"
                value={data.pendingApplications}
                note="aguardando decisão"
              />
              <Indicator
                to="/gestao/inscricoes?filtro=AWAITING_RESULT"
                label="AVALIAÇÕES AGUARDANDO RESULTADO"
                value={data.awaitingResult}
                note="em teste agora"
              />
              <Indicator
                to="/gestao/avaliacoes"
                label="JOGADORES NA FILA DE AVALIAÇÃO"
                value={data.queue.WHATSAPP + data.queue.DISCORD}
                note={`WhatsApp ${data.queue.WHATSAPP} · Discord ${data.queue.DISCORD}`}
              />
              <Indicator
                to="/gestao/avaliacoes#vagas"
                label="VAGAS AGUARDANDO LIBERAÇÃO"
                value={data.slotsWaitingRelease}
                note="a liberação é feita por quem gerencia as vagas"
              />
              <Indicator
                to="/gestao/divisoes"
                label="APROVADOS AGUARDANDO DIVISÃO"
                value={data.waitingDivision}
                note="sem vaga em divisão elegível"
              />
              <Indicator
                to="/gestao/banimentos"
                label="PEDIDOS DE BANIMENTO"
                value={data.pendingBanRequests}
                note="aguardando decisão"
              />
            </div>
          </section>

          {data.sheet ? (
            <section aria-labelledby="planilha" className="t7-card flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 id="planilha" className="t7-kicker mb-2">
                  // PLANILHA DO GOOGLE
                </h2>
                <StatusBadge axis="sheet" code={data.sheet.status} />
              </div>
              <Link to="/gestao/integracoes" className="text-red underline underline-offset-4">
                Ver integrações
              </Link>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
