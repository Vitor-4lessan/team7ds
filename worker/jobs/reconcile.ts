import type { Bindings } from "../env";
import { callsUsed, countedD1, queryAll, runBatch } from "../db/raw";
import { sqlf } from "../db/sqlf";
import { now } from "../lib/time";
import { CONFIG } from "../config";
import { DIVISION_RULES } from "../../shared/constants";
import { fillSlots } from "../modules/evaluation/fill";
import { checkLeadershipReview, noLeaderNotice, processWaitlist } from "../modules/divisions/service";
import { notifyStmts } from "../modules/notifications/service";

/**
 * A cada 5 minutos: recupera o que uma execução interrompida deixou para trás (idempotente, em poucas chamadas ao D1):
 * pares fila↔vaga, fila de espera por divisão, avisos de divisão sem líder, cadastros sem aviso e tarefas Discord órfãs.
 */
/**
 * Teto de trabalho por ciclo: cada invocação do cron tem 50 chamadas ao D1 (plano gratuito). Com folga, o pior caso
 * (todos os tetos cheios) fica abaixo disso; o que sobrar é feito no ciclo seguinte, 5 minutos depois.
 */
export const RECONCILE_CAPS = { waitlist: 4, divisions: 4, applications: 8 } as const;
/** Uma etapa só começa se o ciclo ainda gastou menos que isto (a etapa mais cara, fillSlots, gasta no máximo ~23). */
export const RECONCILE_BUDGET_START = 24;

export async function reconcile(env: Bindings): Promise<{ WHATSAPP: number; DISCORD: number; waitlist: number }> {
  const d1 = countedD1(env.DB);
  const hasBudget = () => callsUsed(d1) < RECONCILE_BUDGET_START;
  const result = { WHATSAPP: 0, DISCORD: 0, waitlist: 0 };
  // As etapas seguintes só rodam se sobrou orçamento; o que ficar para trás é feito no próximo ciclo (idempotente).
  result.WHATSAPP = await fillSlots(d1, "WHATSAPP");
  if (hasBudget()) result.DISCORD = await fillSlots(d1, "DISCORD");
  if (hasBudget()) result.waitlist = await processWaitlist(d1, null, RECONCILE_CAPS.waitlist);
  const t = now();

  // Orçamento do plano gratuito: 50 chamadas ao D1 por invocação (o reconcile tem o seu próprio gatilho de cron).
  // Por isso o pré-filtro é feito em UMA consulta SQL e só as divisões que realmente precisam de ação entram no laço;
  // o custo ocioso deixa de crescer com o nº de divisões.

  // divisões ativas sem nenhum Subadmin e AINDA sem o aviso desse ciclo de remoção (a chave de deduplicação é a mesma de noLeaderNotice)
  const noLeader = !hasBudget()
    ? []
    : await queryAll<{ id: number; name: string }>(
        d1,
        sqlf`SELECT d.id, d.name FROM divisions d WHERE d.active = 1
         AND NOT EXISTS (SELECT 1 FROM division_subadmins s WHERE s.division_id = d.id AND s.active = 1)
         AND NOT EXISTS (SELECT 1 FROM notifications n
                         WHERE n.dedupe_key = 'NOLEADER:' || d.id || ':' || COALESCE((SELECT max(removed_at) FROM division_subadmins WHERE division_id = d.id), 0))
         LIMIT ${RECONCILE_CAPS.divisions}`,
      );
  for (const d of noLeader) await noLeaderNotice(d1, d.id, d.name, t);

  // gatilho de revisão de liderança (15 entradas em 7 dias), para o caso de o evento ter ocorrido sem a checagem:
  // só as divisões que já atingiram o limiar chamam checkLeadershipReview (que reconfere e arma o aviso com guarda atômica)
  const since = t - DIVISION_RULES.leadershipReviewWindowDays * 86_400_000;
  const due = !hasBudget()
    ? []
    : await queryAll<{ id: number }>(
        d1,
        sqlf`SELECT d.id FROM divisions d WHERE d.active = 1 AND d.leadership_review_state = 'IDLE'
         AND (SELECT count(*) FROM events e WHERE e.type = 'DIVISION_ALLOCATED' AND e.division_id = d.id
              AND e.at > max(${since}, d.leadership_review_baseline_at) AND e.at <= ${t}) >= ${DIVISION_RULES.leadershipReviewEntries}
         LIMIT ${RECONCILE_CAPS.divisions}`,
      );
  for (const d of due) await checkLeadershipReview(d1, d.id);

  // cadastros pendentes sem aviso (cadastro feito, mas a segunda etapa não rodou)
  const missing = !hasBudget()
    ? []
    : await queryAll<{ id: number }>(
        d1,
        sqlf`SELECT p.id FROM players p WHERE p.application_status = 'PENDING'
         AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.dedupe_key = 'APP:' || p.id) LIMIT ${RECONCILE_CAPS.applications}`,
      );
  for (const m of missing)
    await runBatch(d1, [
      ...notifyStmts({
        type: "APPLICATION_RECEIVED",
        title: "Novo cadastro aguardando decisão",
        summary: "Uma nova inscrição foi enviada e espera aprovação ou recusa.",
        targetPath: "/gestao/inscricoes",
        dedupeKey: `APP:${m.id}`,
        at: t,
        subjectPlayerId: m.id,
      }),
    ]);

  // tarefas do Discord presas em PROCESSING com lease vencido há muito tempo: voltam à fila (o limite de tentativas as encerra)
  await runBatch(d1, [
    sqlf`UPDATE discord_outbox SET status = 'PENDING', lease_token = NULL, locked_until = 0, updated_at = ${t}, next_try_at = ${t}
         WHERE status = 'PROCESSING' AND locked_until < ${t - CONFIG.outbox.baseDelayMs} AND tries < ${CONFIG.outbox.maxTries}`,
    sqlf`UPDATE discord_outbox SET status = 'DEAD', updated_at = ${t}, last_error_code = COALESCE(last_error_code, 'UNKNOWN')
         WHERE status = 'PROCESSING' AND locked_until < ${t - CONFIG.outbox.baseDelayMs} AND tries >= ${CONFIG.outbox.maxTries}`,
  ]);
  return result;
}
