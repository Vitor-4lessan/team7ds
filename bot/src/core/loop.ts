// Laço do bot: busca tarefas (polling com lease), executa, conclui/falha e envia batimentos.
// Backoff com variação quando a API está fora; nunca fica em laço apertado; encerra de forma limpa.
import { execute, type ExecDeps } from "./executor.ts";
import type { BotApiV2 } from "./client.ts";
import { DiscordError, type DiscordErrorCode } from "./types.ts";

export interface Logger {
  info(m: string): void;
  warn(m: string): void;
  error(m: string): void;
}

export interface LoopDeps {
  api: BotApiV2;
  exec: ExecDeps;
  guildId: string;
  botId: string;
  version: string;
  startedAt: number;
  idsProblems: string[];
  log?: Logger;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  pollMs?: number;
  /** teto da espera quando não há tarefas (economiza a cota diária do Worker) */
  idleMaxMs?: number;
  heartbeatMs?: number;
  now?: () => number;
}

/** Converte qualquer erro do Discord/rede em um CÓDIGO fixo (a API nunca recebe texto livre). */
export function mapError(e: unknown): DiscordErrorCode {
  if (e instanceof DiscordError) return e.code;
  const o = e as { code?: unknown; status?: unknown; httpStatus?: unknown } | null;
  const code = o?.code;
  const status = o?.status ?? o?.httpStatus;
  if (status === 429) return "RATE_LIMITED";
  if (code === 50013) return "MISSING_PERMISSIONS";
  if (code === 10007 || code === 10013) return "UNKNOWN_MEMBER";
  if (code === 10011) return "UNKNOWN_ROLE";
  if (code === 10003 || code === 50001) return "UNKNOWN_CHANNEL";
  if (typeof code === "string" && /ECONN|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|FETCH/i.test(code)) return "NETWORK";
  if (typeof status === "number" && status >= 500) return "NETWORK";
  if (typeof code === "number") return "DISCORD_API";
  return "UNKNOWN";
}

/**
 * Espera entre buscas: com tarefas volta logo (500 ms); sem tarefas dobra a cada 6 buscas vazias (5 s → 10 s → teto);
 * com erro da API usa backoff exponencial até 60 s. Função pura para poder ser testada.
 */
export function nextDelayMs(
  n: number,
  idleStreak: number,
  apiFailures: number,
  pollMs: number,
  idleMaxMs: number,
): number {
  if (n > 0) return 500;
  if (n < 0) return Math.min(60_000, pollMs * 2 ** Math.min(apiFailures, 4));
  return Math.min(idleMaxMs, pollMs * 2 ** Math.floor(idleStreak / 6));
}

export function createLoop(deps: LoopDeps) {
  const log = deps.log ?? console;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const rnd = deps.random ?? Math.random;
  const now = deps.now ?? Date.now;
  const pollMs = deps.pollMs ?? 5_000;
  // 45 s + pior espera ociosa (15 s + 20%) = 63 s, abaixo dos 90 s em que o Worker passa a considerar o bot offline.
  const heartbeatMs = deps.heartbeatMs ?? 45_000;
  const idleMaxMs = deps.idleMaxMs ?? 15_000;
  let running = false;
  let lastErrorCode: DiscordErrorCode | undefined;
  let apiFailures = 0;
  let idleStreak = 0;

  async function tick(): Promise<number> {
    const leased = await deps.api.leaseJobs(10, deps.botId);
    if (!leased.ok) {
      apiFailures++;
      if (leased.status === 403)
        log.error("A API recusou a chave do bot (BOT_API_KEY). Confira a variável no host e no Worker.");
      else log.warn(`API indisponível ao buscar tarefas (status ${leased.status}).`);
      return -1;
    }
    apiFailures = 0;
    let done = 0;
    for (const job of leased.value) {
      try {
        const result = await execute(job, deps.exec);
        const r = await deps.api.complete(job.id, job.leaseToken, result);
        if (!r.ok)
          log.warn(
            `Tarefa ${job.id} executada, mas a API não aceitou a conclusão (status ${r.status}); ela será reentregue e é idempotente.`,
          );
        done++;
      } catch (e) {
        const code = mapError(e);
        lastErrorCode = code;
        log.warn(`Tarefa ${job.id} (${job.kind}) falhou: ${code}.`);
        const r = await deps.api.fail(job.id, job.leaseToken, code);
        if (!r.ok) log.warn(`A API não aceitou o relato de falha da tarefa ${job.id} (status ${r.status}).`);
      }
    }
    return done;
  }

  async function beat(
    state: "READY" | "DEGRADED" | "STOPPING" = deps.idsProblems.length > 0 || apiFailures > 2 ? "DEGRADED" : "READY",
  ): Promise<void> {
    const r = await deps.api.heartbeat({
      startedAt: deps.startedAt,
      version: deps.version,
      state,
      guildId: deps.guildId,
      ...(lastErrorCode
        ? { errorCode: lastErrorCode }
        : deps.idsProblems.length > 0
          ? { errorCode: "CONFIG_MISSING" as const }
          : {}),
    });
    if (!r.ok) log.warn(`Batimento não aceito (status ${r.status}).`);
  }

  return {
    tick,
    beat,
    mapError,
    async run(): Promise<void> {
      running = true;
      let lastBeat = 0;
      if (deps.idsProblems.length > 0)
        log.warn(`Configuração de IDs incompleta (${deps.idsProblems.length} item(ns)); o bot roda em modo DEGRADED.`);
      while (running) {
        if (now() - lastBeat >= heartbeatMs) {
          await beat().catch(() => undefined);
          lastBeat = now();
        }
        const n = await tick().catch((e) => {
          log.error(`Erro inesperado no laço: ${mapError(e)}`);
          return -1;
        });
        const base = nextDelayMs(n, idleStreak, apiFailures, pollMs, idleMaxMs);
        idleStreak = n === 0 ? idleStreak + 1 : 0;
        // variação ±20% para não bater na API em instantes fixos
        await sleep(Math.round(base * (0.8 + rnd() * 0.4)));
      }
      await beat("STOPPING").catch(() => undefined);
    },
    stop(): void {
      running = false;
    },
  };
}
