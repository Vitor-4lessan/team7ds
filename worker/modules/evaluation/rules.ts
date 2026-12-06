import type { AttemptState, CommPlatform, EvalPlatform } from "../../../shared/constants";

/** Estado inicial de uma nova tentativa conforme a plataforma de comunicação do cadastro. */
export function initialAttempt(comm: CommPlatform): {
  state: Extract<AttemptState, "QUEUED" | "CHOOSE_PLATFORM">;
  platform: EvalPlatform | null;
} {
  if (comm === "WHATSAPP") return { state: "QUEUED", platform: "WHATSAPP" };
  if (comm === "DISCORD") return { state: "QUEUED", platform: "DISCORD" };
  return { state: "CHOOSE_PLATFORM", platform: null };
}

export type ResultCode = "APPROVED" | "REJECTED" | "ABSENT";

export const RESULT_EVENT = {
  APPROVED: "RESULT_APPROVED",
  REJECTED: "RESULT_REJECTED",
  ABSENT: "RESULT_ABSENT",
} as const;

/** Posição (1 = próximo) de uma tentativa numa fila já ordenada por espera. */
export function queuePosition(queue: Array<{ attemptId: number }>, attemptId: number): number | null {
  const i = queue.findIndex((q) => q.attemptId === attemptId);
  return i < 0 ? null : i + 1;
}
