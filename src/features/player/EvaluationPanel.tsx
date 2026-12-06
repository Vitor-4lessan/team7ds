import { ExternalLink } from "lucide-react";
import { useState } from "react";
import type { MeEvaluation } from "@shared/api-types";
import type { EvalPlatform } from "@shared/constants";
import { Alert } from "@/components/common/Alert";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { StatusBadge } from "@/components/common/StatusBadge";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { EVAL_PLATFORM, labelOf } from "@/lib/labels";
import { useChoosePlatform, useMarkJoined } from "./hooks";

/** Um painel por estado da tentativa atual (sem alterar os estados do back-end). A troca de estado faz crossfade de 220 ms. */
export function EvaluationPanel({ ev, nextStep }: { ev: MeEvaluation; nextStep: string }) {
  const [choosing, setChoosing] = useState<EvalPlatform | null>(null);
  const [joining, setJoining] = useState(false);
  const choose = useChoosePlatform();
  const joined = useMarkJoined();
  const platform = labelOf(EVAL_PLATFORM, ev.platform);

  let body: React.ReactNode;
  switch (ev.state) {
    case "CHOOSE_PLATFORM":
      body = (
        <>
          <p>Escolha onde fará o teste: WhatsApp ou Discord.</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {(["WHATSAPP", "DISCORD"] as const).map((p) => (
              <Button key={p} variant="outline" className="min-h-14 w-full text-base" onClick={() => setChoosing(p)}>
                {EVAL_PLATFORM[p]}
              </Button>
            ))}
          </div>
          <ConfirmDialog
            open={choosing !== null}
            onOpenChange={(o) => !o && setChoosing(null)}
            title={`Fazer o teste pelo ${choosing ? EVAL_PLATFORM[choosing] : ""}?`}
            summary="A escolha não pode ser desfeita por você."
            confirmLabel="Confirmar escolha"
            onConfirm={() => (choosing ? choose.mutateAsync(choosing) : Promise.resolve())}
          />
        </>
      );
      break;
    case "QUEUED":
      body = (
        <>
          <p className="text-text-2">Fila de {platform}</p>
          <p className="my-2 flex items-baseline gap-3">
            <span className="font-display text-6xl leading-none font-extrabold text-red">
              {ev.queuePosition ?? "—"}
            </span>
            <span className="t7-kicker">posição na fila</span>
          </p>
          <p className="text-sm text-text-2">
            Assim que uma vaga ficar livre, o seu convite aparece aqui. Você não precisa fazer nada agora.
          </p>
          {ev.platformEnabled === false ? (
            <Alert tone="warn">Esta plataforma está temporariamente indisponível. Você continua na fila.</Alert>
          ) : null}
        </>
      );
      break;
    case "ASSIGNED":
      body = (
        <>
          <p className="text-text-2">Sua vaga</p>
          <p className="t7-h3 mb-4">{ev.slot?.name ?? "—"}</p>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            {ev.slot ? (
              <a
                href={ev.slot.inviteUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(buttonVariants({ variant: "primary" }), "w-full sm:w-auto")}
              >
                Abrir convite
                <ExternalLink aria-hidden="true" className="size-4" />
                <span className="sr-only">(abre em nova aba)</span>
              </a>
            ) : (
              <Alert tone="warn">O convite desta vaga ainda não está disponível. Procure a equipe.</Alert>
            )}
            {ev.platform === "DISCORD" ? (
              ev.joinedMarked ? (
                <p className="font-semibold text-ok">Equipe avisada</p>
              ) : (
                <Button variant="outline" className="w-full sm:w-auto" onClick={() => setJoining(true)}>
                  Já entrei
                </Button>
              )
            ) : null}
          </div>
          <ConfirmDialog
            open={joining}
            onOpenChange={setJoining}
            title="Avisar a equipe que você entrou?"
            summary="Isto só avisa a equipe; não altera sua avaliação."
            confirmLabel="Já entrei"
            onConfirm={() => joined.mutateAsync()}
          />
        </>
      );
      break;
    default:
      body = (
        <>
          <p className="mb-3 flex flex-wrap items-center gap-3">
            Tentativa #{ev.number}
            <StatusBadge axis="attempt" code={ev.state} />
          </p>
          <p className="text-text-2">{nextStep}</p>
        </>
      );
  }

  return (
    <section aria-labelledby="avaliacao-titulo" className="t7-card">
      <p className="t7-kicker mb-2">// AVALIAÇÃO</p>
      <h2 id="avaliacao-titulo" className="t7-h3 mb-4">
        Seu teste de avaliação
      </h2>
      <div key={ev.state} className="t7-fadein">
        {body}
      </div>
    </section>
  );
}
