// Regras PURAS de alocação (spec 5): menor contagem absoluta, rodízio determinístico nos empates, tudo-ou-nada na redistribuição.
import { DIVISION_RULES } from "../../../shared/constants";

export interface DivisionCandidate {
  id: number;
  active: boolean;
  autoAllocation: boolean;
  /** ordem estável de rotação (auto_allocation_order) */
  order: number;
  capacity: number;
  /** ACTIVE + INACTIVE alocados (os dois ocupam capacidade) */
  occupied: number;
}

export const isEligible = (d: DivisionCandidate): boolean => d.active && d.autoAllocation && d.occupied < d.capacity;

/**
 * Escolhe a divisão elegível com MENOR número de membros. Em empate, rodízio: a primeira, na ordem estável,
 * DEPOIS da última divisão que recebeu alguém (cursor salvo no D1); se não houver depois, volta ao começo.
 * `all` deve trazer TODAS as divisões (o cursor pode apontar para uma que já não é elegível).
 */
export function selectEligibleDivision(
  all: readonly DivisionCandidate[],
  lastDivisionId: number | null,
): DivisionCandidate | null {
  const eligible = all.filter(isEligible);
  if (eligible.length === 0) return null;
  const min = Math.min(...eligible.map((d) => d.occupied));
  const tied = eligible.filter((d) => d.occupied === min).sort((a, b) => a.order - b.order || a.id - b.id);
  const lastOrder = all.find((d) => d.id === lastDivisionId)?.order ?? Number.NEGATIVE_INFINITY;
  return tied.find((d) => d.order > lastOrder) ?? tied[0] ?? null;
}

export type RedistributionPlan =
  { ok: true; assignments: number[]; lastDivisionId: number | null } | { ok: false; free: number; needed: number };

/** Plano de redistribuição de `count` pessoas: só existe se TODAS couberem (nunca parcial). `all` NÃO deve incluir a divisão de origem como elegível. */
export function planRedistribution(
  count: number,
  all: readonly DivisionCandidate[],
  lastDivisionId: number | null,
): RedistributionPlan {
  const state = all.map((d) => ({ ...d }));
  let last = lastDivisionId;
  const assignments: number[] = [];
  for (let i = 0; i < count; i++) {
    const pick = selectEligibleDivision(state, last);
    if (!pick) {
      const free = state
        .filter((d) => d.active && d.autoAllocation)
        .reduce((n, d) => n + Math.max(0, d.capacity - d.occupied), 0);
      return { ok: false, free: free + assignments.length, needed: count };
    }
    pick.occupied++;
    assignments.push(pick.id);
    last = pick.id;
  }
  return { ok: true, assignments, lastDivisionId: last };
}

/** 15 novas alocações dentro de 7 dias, contadas só depois do último rearmamento. */
export function leadershipReviewDue(allocationTimes: readonly number[], nowMs: number, baselineAt: number): boolean {
  const from = Math.max(nowMs - DIVISION_RULES.leadershipReviewWindowDays * 86_400_000, baselineAt);
  return allocationTimes.filter((t) => t > from && t <= nowMs).length >= DIVISION_RULES.leadershipReviewEntries;
}
