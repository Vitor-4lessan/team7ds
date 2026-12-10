// Cliente da API do site para as tarefas do Discord. Nunca registra a chave nem corpos de resposta.
import type { BotConfig } from "../config.ts";
import type { ApiResult, BotEvent, DiscordErrorCode, DivisionStructure, LeasedJob } from "./types.ts";

export interface BotApiV2 {
  divisions(): Promise<ApiResult<Array<{ divisionId: number } & DivisionStructure>>>;
  leaseJobs(limit: number, botId: string): Promise<ApiResult<LeasedJob[]>>;
  complete(id: number, leaseToken: string, result?: DivisionStructure): Promise<ApiResult<null>>;
  fail(id: number, leaseToken: string, errorCode: DiscordErrorCode): Promise<ApiResult<null>>;
  heartbeat(h: {
    startedAt: number;
    version: string;
    state: "READY" | "DEGRADED" | "STOPPING";
    guildId: string;
    errorCode?: DiscordErrorCode;
  }): Promise<ApiResult<null>>;
  completeLink(code: string, discordUserId: string): Promise<ApiResult<{ code: string }>>;
  event(e: BotEvent): Promise<ApiResult<null>>;
}

const TIMEOUT_MS = 10_000;

export function createApiV2(
  config: Pick<BotConfig, "apiUrl" | "botApiKey">,
  fetchImpl: typeof fetch = fetch,
): BotApiV2 {
  const base = { Authorization: `Bearer ${config.botApiKey}`, Accept: "application/json" };

  async function call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<ApiResult<T>> {
    let res: Response;
    try {
      res = await fetchImpl(`${config.apiUrl}/api${path}`, {
        method,
        headers: body === undefined ? base : { ...base, "Content-Type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      return { ok: false, status: 0 };
    }
    let json: unknown = null;
    try {
      json = await res.json();
    } catch {
      /* corpo vazio ou não-JSON */
    }
    if (!res.ok) {
      const message =
        typeof (json as { error?: { message?: unknown } } | null)?.error?.message === "string"
          ? (json as { error: { message: string } }).error.message
          : undefined;
      return { ok: false, status: res.status, ...(message ? { message } : {}) };
    }
    return { ok: true, value: json as T };
  }

  return {
    async divisions() {
      const r = await call<{ divisions?: Array<{ divisionId: number } & DivisionStructure> }>(
        "GET",
        "/bot/discord/divisions",
      );
      if (!r.ok) return r;
      return { ok: true, value: Array.isArray(r.value?.divisions) ? r.value.divisions : [] };
    },
    async leaseJobs(limit, botId) {
      const r = await call<{ jobs?: LeasedJob[] }>(
        "GET",
        `/bot/discord/jobs?limit=${limit}&botId=${encodeURIComponent(botId)}`,
      );
      if (!r.ok) return r;
      return { ok: true, value: Array.isArray(r.value?.jobs) ? r.value.jobs : [] };
    },
    complete: async (id, leaseToken, result) =>
      mapNull(await call("POST", `/bot/discord/jobs/${id}/complete`, result ? { leaseToken, result } : { leaseToken })),
    fail: async (id, leaseToken, errorCode) =>
      mapNull(await call("POST", `/bot/discord/jobs/${id}/fail`, { leaseToken, errorCode })),
    heartbeat: async (h) => mapNull(await call("POST", "/bot/discord/heartbeat", h)),
    async completeLink(code, discordUserId) {
      const r = await call<{ code?: string }>("POST", "/bot/discord/link/complete", { code, discordUserId });
      return r.ok ? { ok: true, value: { code: String(r.value?.code ?? "") } } : r;
    },
    event: async (e) => mapNull(await call("POST", "/bot/discord/events", e)),
  };
}

function mapNull(r: ApiResult<unknown>): ApiResult<null> {
  return r.ok ? { ok: true, value: null } : r;
}
