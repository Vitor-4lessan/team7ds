import type { ReactNode } from "react";
import { ACTIVE_ATTEMPT_STATES } from "@shared/constants";
import type { MeResponse, StaffPlayerDetail } from "@shared/api-types";
import { can } from "@/lib/permissions";
import { useAuthorizeAttempt, useConfirmIntegration, useDecideApplication, useRegisterResult } from "./hooks";

export interface ActionDef {
  key: string;
  /** Agrupa os três resultados do teste sob "Registrar resultado". */
  group?: "result";
  label: string;
  variant: "primary" | "outline" | "destructive";
  title: string;
  /** Efeito real da ação, mostrado no diálogo de confirmação. */
  summary: ReactNode;
  confirm: string;
  run: (note?: string) => Promise<unknown>;
}

const para = (text: string, notice?: string) => (
  <>
    <p>{text}</p>
    {notice ? <p className="mt-3 font-semibold text-text">{notice}</p> : null}
  </>
);

/**
 * Ações possíveis agora, conforme o estado do jogador e as permissões do usuário (`can`). Ações sem permissão não existem na lista.
 * O servidor revalida tudo: se o estado mudou, responde `STATE_CHANGED` e a tela é atualizada.
 */
export function useApplicationActions(d: StaffPlayerDetail, me: MeResponse | null | undefined): ActionDef[] {
  const decide = useDecideApplication(d.id);
  const result = useRegisterResult();
  const authorize = useAuthorizeAttempt(d.id);
  const integration = useConfirmIntegration(d.id);

  const list: ActionDef[] = [];
  const latest = [...d.attempts].sort((a, b) => b.number - a.number)[0];
  const assigned = d.attempts.find((a) => a.state === "ASSIGNED");
  const hasActive = d.attempts.some((a) => (ACTIVE_ATTEMPT_STATES as readonly string[]).includes(a.state));

  if (can(me, "decideApplications")) {
    if (d.applicationStatus === "PENDING") {
      list.push({
        key: "approve",
        label: "Aprovar",
        variant: "primary",
        title: "Aprovar este cadastro?",
        summary: para(
          "O jogador poderá escolher a plataforma do teste e entrar na fila.",
          "Isto libera a avaliação; não aprova o teste.",
        ),
        confirm: "Aprovar cadastro",
        run: (note) => decide.mutateAsync({ decision: "APPROVE", note }),
      });
      list.push({
        key: "reject",
        label: "Reprovar",
        variant: "destructive",
        title: "Reprovar este cadastro?",
        summary: para("O jogador verá apenas que o cadastro não foi aprovado, sem o motivo."),
        confirm: "Reprovar cadastro",
        run: (note) => decide.mutateAsync({ decision: "REJECT", note }),
      });
    }
    if (d.applicationStatus === "REJECTED") {
      list.push({
        key: "reopen",
        label: "Reabrir",
        variant: "outline",
        title: "Reabrir este cadastro?",
        summary: para("O cadastro volta a Pendente para uma nova análise."),
        confirm: "Reabrir cadastro",
        run: (note) => decide.mutateAsync({ decision: "REOPEN", note }),
      });
    }
  }

  if (assigned && can(me, "registerEvaluationResults")) {
    const base = {
      group: "result" as const,
      run: (r: "APPROVED" | "REJECTED" | "ABSENT") => (note?: string) =>
        result.mutateAsync({ attemptId: assigned.id, result: r, note }),
    };
    list.push({
      key: "result-approved",
      group: base.group,
      label: "Aprovado",
      variant: "primary",
      title: "Registrar como Aprovado?",
      summary: para("O jogador passa a ser membro, com a integração pendente. A vaga ficará aguardando liberação."),
      confirm: "Registrar aprovado",
      run: base.run("APPROVED"),
    });
    list.push({
      key: "result-rejected",
      group: base.group,
      label: "Reprovado",
      variant: "destructive",
      title: "Registrar como Reprovado?",
      summary: para("O jogador só faz nova tentativa se a equipe autorizar. A vaga ficará aguardando liberação."),
      confirm: "Registrar reprovado",
      run: base.run("REJECTED"),
    });
    list.push({
      key: "result-absent",
      group: base.group,
      label: "Ausente",
      variant: "outline",
      title: "Registrar ausência?",
      summary: para("O jogador não compareceu ao teste. A vaga ficará aguardando liberação."),
      confirm: "Registrar ausência",
      run: base.run("ABSENT"),
    });
  }

  if (
    can(me, "authorizeRetakes") &&
    latest &&
    (latest.state === "REJECTED" || latest.state === "ABSENT") &&
    !hasActive &&
    d.memberStatus === "NOT_MEMBER" &&
    d.applicationStatus === "APPROVED"
  ) {
    list.push({
      key: "authorize",
      label: "Autorizar nova tentativa",
      variant: "outline",
      title: "Autorizar uma nova tentativa?",
      summary: para(
        "O jogador poderá escolher a plataforma de novo e tentar o teste outra vez. A tentativa anterior continua no histórico.",
      ),
      confirm: "Autorizar tentativa",
      run: () => authorize.mutateAsync(),
    });
  }

  if (d.integrationStatus === "PENDING" && can(me, "manageMemberFlags")) {
    list.push({
      key: "integration",
      label: "Confirmar integração",
      variant: "primary",
      title: "Confirmar a integração?",
      summary: para("Confirma que o jogador entrou nas comunidades do clã."),
      confirm: "Confirmar integração",
      run: () => integration.mutateAsync(),
    });
  }
  return list;
}
