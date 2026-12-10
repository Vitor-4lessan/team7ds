import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router";
import { vi } from "vitest";
import type { MeResponse, StaffPlayerDetail } from "@shared/api-types";
import { createQueryClient } from "@/lib/query";

export function renderWithProviders(
  ui: ReactElement,
  opts: { route?: string | { pathname: string; state?: unknown }; client?: QueryClient } = {},
) {
  const client = opts.client ?? createQueryClient();
  client.setDefaultOptions({ queries: { retry: false, staleTime: 30_000 } });
  return {
    client,
    ...render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[opts.route ?? "/"]}>{ui}</MemoryRouter>
      </QueryClientProvider>,
    ),
  };
}

type Handler = (
  url: string,
  init: RequestInit,
) => { status?: number; body?: unknown; headers?: Record<string, string> } | undefined;

/** Converte a descrição de `GET /me` na de `GET /session`: erro (401) vira `{ me: null }`; corpo vira `{ me: corpo }`. */
function sessionFromMe(h: Handler | unknown): Handler {
  return (url, init) => {
    const r =
      typeof h === "function"
        ? (h as Handler)(url, init)
        : typeof h === "object" && h !== null && "body" in h
          ? (h as ReturnType<Handler>)
          : { body: h };
    const status = r?.status ?? 200;
    return status >= 400 ? { body: { me: null } } : { body: { me: r?.body ?? null } };
  };
}

/** `fetch` falso: cada rota devolve o que o teste quiser; rota sem resposta falha o teste. */
export function mockApi(routes: Record<string, Handler | unknown>) {
  const calls: Array<{ method: string; url: string; body: unknown }> = [];
  const fn = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    const method = (init.method ?? "GET").toUpperCase();
    calls.push({ method, url, body: init.body ? JSON.parse(String(init.body)) : undefined });
    const key = `${method} ${url.replace(/^\/api/, "").split("?")[0]}`;
    // O site pergunta `GET /session` (sempre 200); os testes continuam descrevendo `GET /me` (401 = visitante).
    const h =
      key === "GET /session" && routes[key] === undefined && routes["GET /me"] !== undefined
        ? sessionFromMe(routes["GET /me"])
        : routes[key];
    if (h === undefined) throw new Error(`Rota sem resposta no teste: ${key}`);
    const isDescriptor = typeof h === "object" && h !== null && "body" in h;
    const r =
      typeof h === "function" ? (h as Handler)(url, init) : isDescriptor ? (h as ReturnType<Handler>) : { body: h };
    const status = r?.status ?? 200;
    return new Response(JSON.stringify(r?.body ?? {}), {
      status,
      headers: { "Content-Type": "application/json", ...(r?.headers ?? {}) },
    });
  });
  vi.stubGlobal("fetch", fn);
  return { fn, calls };
}

export const err = (status: number, code: string, message = "msg", extra: object = {}) => ({
  status,
  body: { error: { code, message, requestId: "r", ...extra } },
});

export function makeMe(over: Partial<MeResponse> = {}): MeResponse {
  return {
    id: 1,
    code: "7DS-C0001",
    nick: "Maria",
    uid: "10000001",
    createdAt: "2026-11-01T12:00:00.000Z",
    gamePlatform: "MOBILE",
    commPlatform: "WHATSAPP",
    applicationStatus: "PENDING",
    memberStatus: "NOT_MEMBER",
    role: "PLAYER",
    isFounder: false,
    permissions: [],
    subadminOf: [],
    waitingDivision: false,
    discord: { linked: false, linkedAt: null, syncStatus: "NOT_LINKED" },
    contacts: { discord: null, whatsapp: { name: "Maria Zap", number: "11912345678" } },
    notificationsUnread: 0,
    division: null,
    integrationStatus: "NOT_APPLICABLE",
    integrationLinks: null,
    evaluation: null,
    unseenNotices: 0,
    ...over,
  } as MeResponse;
}

/** Simula `matchMedia` nos testes (ex.: `setMedia((q) => q.includes("min-width"))` para tela larga). */
export function setMedia(matches: (query: string) => boolean) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: matches(query),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
      onchange: null,
    }),
  });
}

export function makeDetail(over: Partial<StaffPlayerDetail> = {}): StaffPlayerDetail {
  return {
    id: 5,
    code: "7DS-C0005",
    uid: "10000005",
    nick: "Zeca",
    gamePlatform: "PC",
    commPlatform: "BOTH",
    createdAt: "2026-11-02T12:00:00.000Z",
    role: "PLAYER",
    isFounder: false,
    applicationStatus: "PENDING",
    applicationDecidedAt: null,
    applicationDecidedBy: null,
    memberStatus: "NOT_MEMBER",
    memberSince: null,
    integrationStatus: "NOT_APPLICABLE",
    division: null,
    flags: { inGameClan: false, whatsappJoined: false, discordJoined: false, gameTagApplied: false },
    discord: { linked: false, syncStatus: "NOT_LINKED" },
    waitingDivision: false,
    subadminOf: [],
    name: "José Souza",
    age: 22,
    discordDisplay: "Zeca",
    discordUsername: "zeca.5",
    whatsappName: "Zeca",
    whatsappNumber: "11912345678",
    hiddenFields: [],
    attempts: [],
    events: [],
    ...over,
  };
}
