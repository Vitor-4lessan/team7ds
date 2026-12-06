import { CONFIG } from "../config";

/** Espera após a k-ésima falha: 1 min dobrando até 6 h, com variação de ±20%. `rand` ∈ [0,1). */
export function backoffMs(tries: number, rand: number = Math.random()): number {
  const base = Math.min(CONFIG.outbox.maxDelayMs, CONFIG.outbox.baseDelayMs * 2 ** Math.max(0, tries - 1));
  const factor = 1 + (rand * 2 - 1) * CONFIG.outbox.jitter;
  return Math.round(base * factor);
}
