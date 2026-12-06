// Cliente da API do site para as tarefas do Discord. Nunca registra a chave nem corpos de resposta.
import type { BotConfig } from "../config.ts";
import type { ApiResult, BotEvent, BotSettings, DiscordErrorCode, LeasedJob } from "./types.ts";

export interface BotApiV2 {
  settings(): Promise<ApiResult<BotSettings>>;
  leaseJobs(limit: number, botId: string): Promise<ApiResult<LeasedJob[]>>;
  complete(id: number, leaseToken: string): Promise<ApiResult<null>>;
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
  welcomeReport(result: "SENT" | "FAILED", detail?: string): Promise<ApiResult<null>>;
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
    async settings() {
      const r = await call<Partial<BotSettings>>("GET", "/bot/config");
      if (!r.ok) return r;
      const v = r.value ?? {};
      if (typeof v.enabled !== "boolean") return { ok: false, status: 502 };
      return {
        ok: true,
        value: {
          enabled: v.enabled,
          channelId: typeof v.channelId === "string" ? v.channelId : null,
          text: typeof v.text === "string" ? v.text : null,
          syncEnabled: v.syncEnabled !== false,
          techLogEnabled: v.techLogEnabled !== false,
        },
      };
    },
    async leaseJobs(limit, botId) {
      const r = await call<{ jobs?: LeasedJob[] }>(
        "GET",
        `/bot/discord/jobs?limit=${limit}&botId=${encodeURIComponent(botId)}`,
      );
      if (!r.ok) return r;
      return { ok: true, value: Array.isArray(r.value?.jobs) ? r.value.jobs : [] };
    },
    complete: async (id, leaseToken) => mapNull(await call("POST", `/bot/discord/jobs/${id}/complete`, { leaseToken })),
    fail: async (id, leaseToken, errorCode) =>
      mapNull(await call("POST", `/bot/discord/jobs/${id}/fail`, { leaseToken, errorCode })),
    heartbeat: async (h) => mapNull(await call("POST", "/bot/discord/heartbeat", h)),
    async completeLink(code, discordUserId) {
      const r = await call<{ code?: string }>("POST", "/bot/discord/link/complete", { code, discordUserId });
      return r.ok ? { ok: true, value: { code: String(r.value?.code ?? "") } } : r;
    },
    event: async (e) => mapNull(await call("POST", "/bot/discord/events", e)),
    welcomeReport: async (result, detail) =>
      mapNull(
        await call("POST", "/bot/welcome-report", detail ? { result, detail: detail.slice(0, 200) } : { result }),
      ),
  };
}

function mapNull(r: ApiResult<unknown>): ApiResult<null> {
  return r.ok ? { ok: true, value: null } : r;
}
