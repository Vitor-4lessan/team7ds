// Único lugar do site com `fetch`. Chamadas relativas (`/api/...`), mesmo endereço do Worker.
import type {
  ApplicationCreated,
  BanRequestView,
  DeactivationPreview,
  DiscordIntegrationStatus,
  DiscordLinkCode,
  DivisionMoveResult,
  DivisionsOverview,
  DivisionView,
  MemberFlags,
  MeResponse,
  NotificationPage,
  PermissionsOverview,
  ModMemberItem,
  ModSettings,
  ModSlot,
  Ok,
  Page,
  PlayerEventView,
  PublicStatus,
  SessionResponse,
  SheetStatusView,
  StaffEvaluation,
  StaffEventView,
  StaffPlayerDetail,
  StaffPlayerListItem,
  StaffSummary,
} from "@shared/api-types";
import type {
  AdminField,
  AdminPermission,
  EvalPlatform,
  EventScope,
  MemberFlag,
  MemberStatus,
  NotificationTab,
  OverrideChoice,
  PlayerFilter,
  SubadminPermission,
} from "@shared/constants";
import type { AddContactBody, ApplicationApiBody, SettingsPatch } from "@shared/schemas";
import { ApiError, NOTHING_CONFIRMED } from "./errors";

export { ApiError } from "./errors";

const TIMEOUT_MS = 15_000;

let onSessionLost: (() => void) | null = null;
/** O App registra aqui o que fazer quando a sessão some (limpar o cache e ir ao login). */
export function setSessionLostHandler(fn: (() => void) | null): void {
  onSessionLost = fn;
}

interface Options {
  /** `401` não é "sessão perdida" (login, cadastro, `GET /me`). */
  ignore401?: boolean;
}

function query(params: Record<string, string | number | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") q.set(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : "";
}

/**
 * Uma linha simples e GENÉRICA no console quando a API recusa algo, para quem abrir o DevTools entender o que houve.
 * Sem dados da pessoa, sem código, sem endereço, sem corpo da resposta. O aviso vermelho "Failed to load resource"
 * que o Chrome mostra para qualquer resposta 4xx/5xx é do próprio navegador e o site não consegue escondê-lo.
 * Visitante sem sessão (`GET /me` → 401) é o caminho normal: não escreve nada.
 */
function friendlyConsole(status: number, path: string): void {
  if (status === 401 && path === "/me") return;
  const msg =
    status === 401 || status === 403
      ? "[7DS] Acesso não autorizado. Entre com a sua conta ou procure a equipe do clã."
      : status === 429
        ? "[7DS] Muitas tentativas. Aguarde um pouco e tente de novo."
        : status >= 500
          ? "[7DS] O servidor teve um problema. Tente de novo em instantes."
          : "[7DS] Não foi possível concluir. Confira os dados informados e tente de novo.";
  console.info(msg);
}

async function request<R>(method: string, path: string, body?: unknown, opts: Options = {}): Promise<R> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    let res: Response;
    try {
      res = await fetch("/api" + path, {
        method,
        credentials: "same-origin",
        headers:
          body === undefined
            ? { Accept: "application/json" }
            : { Accept: "application/json", "Content-Type": "application/json" },
        body: body === undefined ? null : JSON.stringify(body),
        signal: ctrl.signal,
      });
    } catch {
      throw new ApiError({ status: 0, code: "NETWORK", message: NOTHING_CONFIRMED });
    }

    let data: unknown = null;
    try {
      const text = await res.text();
      data = text ? JSON.parse(text) : null;
    } catch {
      if (res.ok) throw new ApiError({ status: res.status, code: "INTERNAL_ERROR", message: NOTHING_CONFIRMED });
    }

    if (!res.ok) {
      const e = (
        data as {
          error?: { code?: string; message?: string; fields?: Record<string, string>; requestId?: string };
        } | null
      )?.error;
      const retry = Number(res.headers.get("Retry-After"));
      const err = new ApiError({
        status: res.status,
        code: typeof e?.code === "string" ? e.code : "INTERNAL_ERROR",
        message: typeof e?.message === "string" ? e.message : NOTHING_CONFIRMED,
        fields: e?.fields,
        requestId: e?.requestId,
        retryAfterSec: Number.isFinite(retry) && retry > 0 ? retry : undefined,
      });
      if (res.status === 401 && !opts.ignore401) onSessionLost?.();
      friendlyConsole(res.status, path);
      throw err;
    }
    return data as R;
  } finally {
    clearTimeout(timer);
  }
}

const get = <R>(path: string, opts?: Options) => request<R>("GET", path, undefined, opts);
const post = <R>(path: string, body: unknown = {}, opts?: Options) => request<R>("POST", path, body, opts);
const put = <R>(path: string, body: unknown) => request<R>("PUT", path, body);
const patch = <R>(path: string, body: unknown) => request<R>("PATCH", path, body);
const del = <R>(path: string) => request<R>("DELETE", path);

export interface PageParams {
  before?: number | undefined;
  limit?: number | undefined;
}

export const api = {
  health: () => get<Ok>("/health"),

  // Público e conta
  publicStatus: () => get<PublicStatus>("/public/status"),
  createApplication: (body: ApplicationApiBody) => post<ApplicationCreated>("/applications", body, { ignore401: true }),
  login: (body: { uid: string; key: string }) => post<Ok>("/auth/login", body, { ignore401: true }),
  logout: () => post<Ok>("/auth/logout", {}, { ignore401: true }),
  /**
   * `null` = visitante. Usa `GET /session`, que responde 200 também ao visitante: assim o Console do navegador não
   * ganha uma linha vermelha de "401 (Unauthorized)" a cada visita. (`GET /me` continua com 401, D21.)
   */
  me: async (): Promise<MeResponse | null> => (await get<SessionResponse>("/session", { ignore401: true })).me,

  // Jogador
  myEvents: (p: PageParams = {}) => get<Page<PlayerEventView>>(`/me/events${query({ ...p })}`),
  markEventsSeen: () => post<Ok>("/me/events/seen"),
  choosePlatform: (platform: EvalPlatform) => post<Ok>("/me/evaluation/platform", { platform }),
  markJoined: () => post<Ok>("/me/evaluation/joined"),

  // Equipe
  staffSummary: () => get<StaffSummary>("/staff/summary"),
  staffPlayers: (p: PageParams & { filter?: PlayerFilter | undefined; q?: string | undefined }) =>
    get<Page<StaffPlayerListItem>>(`/staff/players${query({ ...p })}`),
  staffPlayer: (id: number) => get<StaffPlayerDetail>(`/staff/players/${id}`),
  decideApplication: (id: number, body: { decision: "APPROVE" | "REJECT" | "REOPEN"; note?: string | undefined }) =>
    post<Ok>(`/staff/players/${id}/application`, body),
  registerResult: (
    attemptId: number,
    body: { result: "APPROVED" | "REJECTED" | "ABSENT"; note?: string | undefined },
  ) => post<Ok>(`/staff/attempts/${attemptId}/result`, body),
  authorizeAttempt: (playerId: number) => post<Ok>(`/staff/players/${playerId}/attempts`),
  setRecruitment: (open: boolean) => put<{ recruitmentOpen: boolean }>("/staff/recruitment", { open }),
  staffEvaluation: () => get<StaffEvaluation>("/staff/evaluation"),
  staffEvents: (p: PageParams & { scope?: EventScope | undefined }) =>
    get<Page<StaffEventView>>(`/staff/events${query({ ...p })}`),

  // Gestão (cada rota exige a permissão correspondente no servidor)
  modSlots: () => get<ModSlot[]>("/manage/slots"),
  patchSlot: (id: number, body: { name?: string; inviteUrl?: string | null; sortOrder?: number; enabled?: boolean }) =>
    patch<ModSlot>(`/manage/slots/${id}`, body),
  releaseSlot: (id: number) => post<Ok>(`/manage/slots/${id}/release`),
  modMembers: (
    p: PageParams & { status?: MemberStatus | undefined; q?: string | undefined; noDivision?: boolean | undefined },
  ) => get<Page<ModMemberItem>>(`/manage/members${query({ ...p, noDivision: p.noDivision ? 1 : undefined })}`),
  patchMember: (id: number, body: { status: "ACTIVE" | "INACTIVE" } | { admin: boolean }) =>
    patch<Ok>(`/manage/members/${id}`, body),
  setFlags: (id: number, flags: Partial<Record<MemberFlag, boolean>>) =>
    put<{ flags: MemberFlags }>(`/manage/members/${id}/flags`, flags),
  changeMemberDiscord: (id: number, body: { discordDisplay: string; discordUsername: string }) =>
    put<Ok>(`/manage/members/${id}/discord`, body),
  confirmIntegration: (playerId: number) => post<Ok>(`/manage/players/${playerId}/integration`),
  requestTransfer: (id: number, body: { toDivisionId: number | null; note?: string | undefined }) =>
    post<Ok>(`/manage/members/${id}/transfer-request`, body),
  requestBan: (id: number, reason: string) => post<{ id: number }>(`/manage/members/${id}/ban-request`, { reason }),
  banRequests: (status: "PENDING" | "ALL") => get<BanRequestView[]>(`/manage/ban-requests${query({ status })}`),
  reviewBan: (id: number, body: { decision: "APPROVE" | "REJECT"; note?: string | undefined }) =>
    post<Ok>(`/manage/ban-requests/${id}/review`, body),

  modDivisions: () => get<DivisionsOverview>("/manage/divisions"),
  createDivision: (body: { name: string; capacity: number }) => post<DivisionView>("/manage/divisions", body),
  patchDivision: (
    id: number,
    body: {
      name?: string;
      capacity?: number;
      active?: boolean;
      autoAllocationEnabled?: boolean;
      autoAllocationOrder?: number;
    },
  ) => patch<DivisionView>(`/manage/divisions/${id}`, body),
  deleteDivision: (id: number) => del<Ok>(`/manage/divisions/${id}`),
  moveToDivision: (body: { toDivisionId: number | null; playerIds: number[]; preview?: boolean }) =>
    post<DivisionMoveResult>("/manage/divisions/move", body),
  divisionEvents: (id: number, p: PageParams = {}) =>
    get<Page<StaffEventView>>(`/manage/divisions/${id}/events${query({ ...p })}`),
  assignLeader: (divisionId: number, playerId: number) =>
    post<Ok>(`/founder/divisions/${divisionId}/leaders`, { playerId }),
  removeLeader: (divisionId: number, playerId: number) =>
    del<Ok>(`/founder/divisions/${divisionId}/leaders/${playerId}`),
  registerLeadership: (divisionId: number, playerIds: number[]) =>
    put<Ok>(`/founder/divisions/${divisionId}/leadership`, { playerIds }),
  rearmLeadership: (divisionId: number) => post<Ok>(`/founder/divisions/${divisionId}/leadership/rearm`),
  deactivationPreview: (id: number) => get<DeactivationPreview>(`/founder/divisions/${id}/deactivation`),
  deactivateDivision: (id: number, mode: "MANUAL" | "AUTO") =>
    post<{ moved: number }>(`/founder/divisions/${id}/deactivate`, { mode }),

  // Notificações (caixa pessoal)
  notifications: (p: { tab: NotificationTab; before?: number | undefined }) =>
    get<NotificationPage>(`/notifications${query({ ...p })}`),
  readNotification: (id: number) => post<Ok>(`/notifications/${id}/read`),
  resolveNotification: (id: number, note?: string) => post<Ok>(`/notifications/${id}/resolve`, note ? { note } : {}),

  // Integrações
  modSheet: () => get<SheetStatusView>("/manage/integrations/sheet"),
  retrySheet: () => post<SheetStatusView>("/manage/integrations/sheet/retry"),
  resyncSheet: () => post<{ queued: number }>("/manage/integrations/sheet/resync"),
  discordStatus: () => get<DiscordIntegrationStatus>("/manage/integrations/discord"),
  retryDiscord: (jobId?: number) =>
    post<{ retried: number; status: DiscordIntegrationStatus }>(
      "/manage/integrations/discord/retry",
      jobId ? { jobId } : {},
    ),

  // Vínculo Discord (jogador)
  createLinkCode: () => post<DiscordLinkCode>("/me/discord/link-code"),
  pushConfig: (endpoint: string | null) =>
    get<{ enabled: boolean; publicKey: string | null; subscribed: boolean }>(
      `/push/config${endpoint ? `?endpoint=${encodeURIComponent(endpoint)}` : ""}`,
    ),
  pushSubscribe: (body: { endpoint: string; keys: { p256dh: string; auth: string } }) =>
    post<Ok>("/push/subscribe", body),
  pushUnsubscribe: (endpoint: string) => post<Ok>("/push/unsubscribe", { endpoint }),
  addContact: (body: AddContactBody) => post<Ok>("/me/contact", body),
  unlinkDiscord: (key: string) => post<Ok>("/me/discord/unlink", { key }),

  // Fundador
  modSettings: () => get<ModSettings>("/founder/settings"),
  patchSettings: (body: SettingsPatch) => patch<ModSettings>("/founder/settings", body),
  setAdminFields: (fields: AdminField[]) => put<{ fields: AdminField[] }>("/founder/admin-fields", { fields }),
  permissions: () => get<PermissionsOverview>("/founder/permissions"),
  setPermissionDefault: (permission: AdminPermission, enabled: boolean) =>
    put<Ok>("/founder/permissions/defaults", { permission, enabled }),
  setPermissionOverride: (playerId: number, permission: AdminPermission, choice: OverrideChoice) =>
    put<Ok>(`/founder/permissions/admins/${playerId}`, { permission, choice }),
  setSubadminPermission: (assignmentId: number, permission: SubadminPermission, enabled: boolean) =>
    put<Ok>(`/founder/permissions/subadmins/${assignmentId}`, { permission, enabled }),
  unlinkDiscordAsFounder: (playerId: number) => post<Ok>(`/founder/players/${playerId}/discord/unlink`),
};
