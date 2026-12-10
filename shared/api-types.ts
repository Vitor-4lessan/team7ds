// Contrato das respostas da API (datas em ISO-8601, UTC). Usado pelo site e pelo Worker.
// Nenhum tipo aqui contém e-mail, senha, chave derivada, sal ou token.

import type {
  AdminPermission,
  BanRequestStatus,
  DiscordJobKind,
  DiscordJobStatus,
  DiscordSyncStatus,
  LeadershipReviewState,
  MemberFlag,
  NotificationType,
  OverrideChoice,
  SubadminPermission,
  WaitlistReason,
  AdminField,
  ApplicationStatus,
  AttemptState,
  CommPlatform,
  EvalPlatform,
  EventScope,
  EventType,
  GamePlatform,
  IntegrationStatus,
  MemberStatus,
  PermissionName,
  Role,
  SheetStatus,
  SlotState,
} from "./constants";

export type Iso = string;

/** Formato da resposta de erro da API. */
export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    fields?: Record<string, string>;
    requestId: string;
  };
}

/** Página de uma lista. `nextCursor` é o valor a enviar em `?before=` (null = fim). */
export interface Page<T> {
  items: T[];
  nextCursor: number | null;
}

// ---------------------------------------------------------------------------
// Público
// ---------------------------------------------------------------------------

/**
 * Resposta de `GET /api/session`: o site descobre se há sessão SEM provocar um 401 (que o navegador mostraria como
 * erro vermelho no Console a cada visita de um visitante). `GET /api/me` continua respondendo 401 ao visitante (D21).
 */
export interface SessionResponse {
  me: MeResponse | null;
}

export interface PublicStatus {
  recruitmentOpen: boolean;
}

export interface ApplicationCreated {
  code: string;
}

// ---------------------------------------------------------------------------
// Jogador (/api/me)
// ---------------------------------------------------------------------------

export interface MeEvaluation {
  attemptId: number;
  number: number;
  state: AttemptState;
  platform: EvalPlatform | null;
  /** Plataforma ligada para novos candidatos (null quando ainda não há plataforma). */
  platformEnabled: boolean | null;
  /** Posição na fila (1 = próximo); só em QUEUED. */
  queuePosition: number | null;
  /** Só em ASSIGNED: o convite pertence a este jogador. */
  slot: { name: string; inviteUrl: string } | null;
  /** Só no Discord em ASSIGNED: o jogador já marcou "Já entrei". */
  joinedMarked: boolean;
}

export interface MeResponse {
  id: number;
  code: string; // 7DS-C0001
  uid: string;
  nick: string;
  gamePlatform: GamePlatform;
  commPlatform: CommPlatform;
  /** Cargo efetivo (membro inativo/banido vira PLAYER). */
  role: Role;
  isFounder: boolean;
  applicationStatus: ApplicationStatus;
  memberStatus: MemberStatus;
  integrationStatus: IntegrationStatus;
  division: { id: number; name: string } | null;
  evaluation: MeEvaluation | null;
  /** Links oficiais; só quando a integração é PENDING ou CONFIRMED (conforme commPlatform). */
  integrationLinks: { discord: string | null; whatsapp: string | null } | null;
  permissions: PermissionName[];
  /** Divisões que a pessoa lidera (Subadmin) e as permissões ligadas em cada uma. */
  subadminOf: Array<{ divisionId: number; divisionName: string; permissions: SubadminPermission[] }>;
  /** Aprovado na avaliação, ainda sem divisão (não é membro ativo). */
  waitingDivision: boolean;
  /** Vínculo Discord (o ID técnico nunca é exposto). */
  discord: { linked: boolean; linkedAt: Iso | null; syncStatus: DiscordSyncStatus };
  /** Os contatos da própria pessoa (nunca de terceiros). Bloco ausente = ainda não informado. */
  contacts: {
    discord: { display: string; username: string } | null;
    whatsapp: { name: string; number: string } | null;
  };
  notificationsUnread: number;
  unseenNotices: number;
  createdAt: Iso;
}

export type MemberFlags = Record<MemberFlag, boolean>;

export interface DiscordLinkCode {
  /** Mostrado uma única vez; o servidor só guarda o hash. */
  code: string;
  expiresAt: Iso;
}

export interface PlayerEventView {
  id: number;
  at: Iso;
  type: EventType;
  /** Nomes de exibição e códigos (plataforma, vaga, divisão, situação); nunca dados pessoais. */
  detail: Record<string, string | number | null> | null;
  unseen: boolean;
}

// ---------------------------------------------------------------------------
// Equipe
// ---------------------------------------------------------------------------

export interface SheetStatusView {
  status: SheetStatus;
  lastOkAt: Iso | null;
  pending: number;
  failed: number;
  /** Motivo mais recente de recusa/erro de um item ainda não enviado (texto curto, sem dados pessoais); null se não há. */
  lastError: string | null;
}

export interface StaffSummary {
  recruitmentOpen: boolean;
  pendingApplications: number;
  awaitingResult: number;
  queue: { WHATSAPP: number; DISCORD: number };
  slotsWaitingRelease: number;
  /** Só com viewSheetStatus. */
  sheet?: SheetStatusView;
  waitingDivision: number;
  pendingBanRequests: number;
}

export interface PersonRef {
  id: number;
  code: string;
  nick: string;
}

export interface StaffPlayerListItem {
  id: number;
  code: string;
  nick: string;
  uid: string;
  gamePlatform: GamePlatform;
  commPlatform: CommPlatform;
  createdAt: Iso;
  applicationStatus: ApplicationStatus;
  /** Estado da tentativa mais recente (null = sem tentativa). */
  attemptState: AttemptState | null;
  attemptPlatform: EvalPlatform | null;
  memberStatus: MemberStatus;
  integrationStatus: IntegrationStatus;
}

/** Grupos de campos que o cargo não pode ver (valem para o Administrador). */
export type HiddenField = AdminField;

export interface StaffAttemptView {
  id: number;
  number: number;
  platform: EvalPlatform | null;
  state: AttemptState;
  slot: { id: number; name: string } | null;
  queuedAt: Iso | null;
  assignedAt: Iso | null;
  joinedMarkedAt: Iso | null;
  resultAt: Iso | null;
  resultBy: PersonRef | null;
}

export interface StaffEventView {
  id: number;
  at: Iso;
  type: EventType;
  scope: EventScope;
  actor: PersonRef | null;
  /** Código do cadastro afetado (7DS-C0001), quando houver. */
  subjectCode: string | null;
  detail: Record<string, string | number | null> | null;
  note: string | null;
}

export interface StaffPlayerDetail {
  id: number;
  code: string;
  uid: string;
  nick: string;
  gamePlatform: GamePlatform;
  commPlatform: CommPlatform;
  createdAt: Iso;
  role: Role;
  isFounder: boolean;
  applicationStatus: ApplicationStatus;
  applicationDecidedAt: Iso | null;
  applicationDecidedBy: PersonRef | null;
  memberStatus: MemberStatus;
  memberSince: Iso | null;
  integrationStatus: IntegrationStatus;
  division: { id: number; name: string } | null;
  flags: MemberFlags;
  /** Só informa SE há vínculo (nunca o ID). */
  discord: { linked: boolean; syncStatus: DiscordSyncStatus };
  waitingDivision: boolean;
  subadminOf: Array<{ divisionId: number; divisionName: string }>;
  /** Campos pessoais: null quando ocultos para o cargo (ver hiddenFields). */
  name: string | null;
  age: number | null;
  discordDisplay: string | null;
  discordUsername: string | null;
  whatsappName: string | null;
  whatsappNumber: string | null;
  hiddenFields: HiddenField[];
  attempts: StaffAttemptView[];
  events: StaffEventView[];
}

export interface EvaluationQueueItem {
  position: number;
  attemptId: number;
  playerId: number;
  code: string;
  nick: string;
  since: Iso;
}

export interface EvaluationSlotView {
  id: number;
  name: string;
  position: number;
  sortOrder: number;
  enabled: boolean;
  /** Há link de convite cadastrado? Sem link, a vaga aparece "Disponível" mas nunca é entregue a ninguém. */
  hasInvite: boolean;
  state: SlotState;
  occupant: (PersonRef & { since: Iso | null; joinedMarked: boolean }) | null;
}

export interface EvaluationPlatformBoard {
  kind: EvalPlatform;
  enabled: boolean;
  queue: EvaluationQueueItem[];
  slots: EvaluationSlotView[];
}

export interface StaffEvaluation {
  WHATSAPP: EvaluationPlatformBoard;
  DISCORD: EvaluationPlatformBoard;
}

// ---------------------------------------------------------------------------
// Gestão
// ---------------------------------------------------------------------------

export interface ModSlot {
  id: number;
  kind: EvalPlatform;
  position: number;
  name: string;
  inviteUrl: string | null;
  sortOrder: number;
  enabled: boolean;
  state: SlotState;
}

export interface ModSettings {
  recruitmentOpen: boolean;
  whatsappEnabled: boolean;
  discordEnabled: boolean;
  discordInviteUrl: string;
  whatsappCommunityUrl: string;
  adminVisibleFields: AdminField[];
  /** Interruptores do Fundador (nunca desligam segurança, só automações). */
  autoAllocationEnabled: boolean;
  discordSyncEnabled: boolean;
  msgServerWelcomeEnabled: boolean;
  msgClanWelcomeEnabled: boolean;
  msgDivisionWelcomeEnabled: boolean;
  msgAdminNoticeEnabled: boolean;
  msgSubadminNoticeEnabled: boolean;
  registrationNoticeEnabled: boolean;
  techLogEnabled: boolean;
}

export interface ModMemberItem {
  id: number;
  code: string;
  nick: string;
  uid: string;
  memberStatus: MemberStatus;
  role: Role;
  isFounder: boolean;
  integrationStatus: IntegrationStatus;
  division: { id: number; name: string } | null;
  memberSince: Iso | null;
  commPlatform: CommPlatform;
  flags: MemberFlags;
  discord: { linked: boolean; syncStatus: DiscordSyncStatus };
  waitingDivision: boolean;
  /** Divisões que lidera (Subadmin é uma atribuição adicional, nunca um role). */
  subadminOf: Array<{ divisionId: number; divisionName: string }>;
  pendingBanRequest: boolean;
}

export interface DivisionLeader {
  id: number;
  code: string;
  nick: string;
  /** Só o Fundador enxerga as permissões concedidas. */
  permissions?: SubadminPermission[];
}

export interface DivisionView {
  id: number;
  name: string;
  capacity: number;
  active: boolean;
  occupied: number;
  free: number;
  autoAllocationEnabled: boolean;
  autoAllocationOrder: number;
  leaders: DivisionLeader[];
  leaderCount: number;
  noLeaderAlert: boolean;
  /** Entradas (novas alocações) nos últimos 7 dias, depois do último rearmamento. */
  recentEntries: number;
  leadershipReviewState: LeadershipReviewState;
  leadershipReviewTriggeredAt: Iso | null;
  memberCounts?: { active: number; inactive: number };
}

export interface WaitlistItem {
  id: number;
  playerId: number;
  code: string;
  nick: string;
  reason: WaitlistReason;
  since: Iso;
}

export interface DivisionsOverview {
  divisions: DivisionView[];
  waiting: WaitlistItem[];
  waitingTotal: number;
}

export interface DeactivationPreview {
  division: DivisionView;
  members: Array<{ id: number; code: string; nick: string }>;
  autoPossible: boolean;
  /** Vagas livres nas divisões elegíveis (sem contar a que será desativada). */
  freeElsewhere: number;
  shortfall: number;
}

export interface DivisionMoveResult {
  preview: boolean;
  toDivision: DivisionView | null;
  moves: Array<{ playerId: number; code: string; nick: string; from: { id: number; name: string } | null }>;
  /** Quantos realmente mudariam de divisão (quem já está no destino não conta). */
  changing: number;
  fits: boolean;
  /** Motivo quando não cabe (ou quando o destino não aceita). */
  reason: string | null;
}

export type SheetStatusResponse = SheetStatusView;

// ---------------------------------------------------------------------------
// Notificações, permissões, banimento
// ---------------------------------------------------------------------------

export interface NotificationItem {
  id: number;
  type: NotificationType;
  title: string;
  summary: string;
  /** Caminho interno do site. */
  targetPath: string;
  createdAt: Iso;
  readAt: Iso | null;
  resolvedAt: Iso | null;
  resolutionNote: string | null;
  canResolve: boolean;
}

export interface NotificationPage extends Page<NotificationItem> {
  unread: number;
}

export interface BanRequestView {
  id: number;
  status: BanRequestStatus;
  target: PersonRef;
  requestedBy: PersonRef | null;
  division: { id: number; name: string } | null;
  reason: string;
  createdAt: Iso;
  reviewedBy: PersonRef | null;
  reviewedAt: Iso | null;
  reviewNote: string | null;
  /** O usuário atual pode decidir (permissão + não é o próprio pedido). */
  canReview: boolean;
}

export interface AdminPermissionRow {
  code: AdminPermission;
  /** Padrão global ligado? */
  defaultEnabled: boolean;
}

export interface AdminPersonPermissions {
  player: PersonRef;
  /** Exceção individual por permissão (INHERIT = herda o padrão global). */
  overrides: Record<AdminPermission, OverrideChoice>;
  /** O que de fato vale hoje (exceção > padrão). */
  effective: AdminPermission[];
}

export interface SubadminAssignmentView {
  assignmentId: number;
  division: { id: number; name: string };
  player: PersonRef;
  permissions: SubadminPermission[];
}

export interface PermissionsOverview {
  defaults: AdminPermissionRow[];
  admins: AdminPersonPermissions[];
  subadmins: SubadminAssignmentView[];
}

// ---------------------------------------------------------------------------
// Integrações (Fundador / Administrador autorizado)
// ---------------------------------------------------------------------------

export interface DiscordJobView {
  id: number;
  kind: DiscordJobKind;
  status: DiscordJobStatus;
  tries: number;
  lastErrorCode: string | null;
  player: { code: string } | null;
  createdAt: Iso;
  sentAt: Iso | null;
}

export interface DiscordIntegrationStatus {
  botOnline: boolean;
  lastSeenAt: Iso | null;
  startedAt: Iso | null;
  version: string | null;
  state: "READY" | "DEGRADED" | "STOPPING" | null;
  lastRoleSyncAt: Iso | null;
  lastAdminNoticeAt: Iso | null;
  lastErrorCode: string | null;
  counts: { pending: number; processing: number; failed: number; dead: number };
  recent: DiscordJobView[];
}

// ---------------------------------------------------------------------------
// Bot
// ---------------------------------------------------------------------------

export interface BotConfig {
  enabled: boolean;
  channelId: string | null;
  text: string | null;
}

// ---------------------------------------------------------------------------
// Resposta de cada rota (contrato único entre o site e o Worker)
// ---------------------------------------------------------------------------

export interface Ok {
  ok: true;
}

/**
 * Prefixo /api. Corpos de entrada: shared/schemas.ts. Cursor de listas: `?before=<nextCursor>&limit=`.
 *
 * GET    /health                              -> { ok: true }
 * GET    /public/status                       -> PublicStatus
 * POST   /applications                        -> 201 ApplicationCreated (define o cookie de sessão)
 * POST   /auth/login                          -> Ok (define o cookie)
 * POST   /auth/logout                         -> Ok
 * GET    /session                             -> SessionResponse       (SEMPRE 200; `me: null` = visitante)
 * GET    /me                                  -> MeResponse            (401 = visitante; o site usa /session)
 * GET    /me/events                           -> Page<PlayerEventView>
 * POST   /me/events/seen                      -> Ok
 * POST   /me/evaluation/platform              -> Ok
 * POST   /me/evaluation/joined                -> Ok
 *
 * GET    /staff/summary                       -> StaffSummary
 * GET    /staff/players?filter=&q=            -> Page<StaffPlayerListItem>
 * GET    /staff/players/:id                   -> StaffPlayerDetail
 * POST   /staff/players/:id/application       -> Ok
 * POST   /staff/attempts/:id/result           -> Ok
 * POST   /staff/players/:id/attempts          -> Ok
 * PUT    /staff/recruitment                   -> { recruitmentOpen: boolean }
 * GET    /staff/evaluation                    -> StaffEvaluation
 * GET    /staff/events?scope=                 -> Page<StaffEventView>
 *
 * GET    /mod/slots                           -> ModSlot[]
 * PATCH  /mod/slots/:id                       -> ModSlot
 * POST   /mod/slots/:id/release               -> Ok
 * GET    /mod/settings                        -> ModSettings
 * PATCH  /mod/settings                        -> ModSettings
 * GET    /mod/members?status=&q=              -> Page<ModMemberItem>
 * PATCH  /mod/members/:id                     -> Ok
 * POST   /mod/players/:id/integration         -> Ok
 * GET    /mod/divisions                       -> DivisionView[]
 * POST   /mod/divisions                       -> 201 DivisionView
 * PATCH  /mod/divisions/:id                   -> DivisionView
 * DELETE /mod/divisions/:id                   -> Ok
 * POST   /mod/divisions/move                  -> DivisionMoveResult (preview: true não grava)
 * GET    /mod/sheet                           -> SheetStatusView
 * POST   /mod/sheet/retry                     -> SheetStatusView
 *
 * PUT    /founder/admin-fields                -> { fields: AdminField[] }
 * PUT    /founder/moderators/:id              -> Ok
 *
 * GET    /push/config                         -> { enabled, publicKey, subscribed }
 * POST   /push/subscribe                      -> Ok   (aparelho atual)
 * POST   /push/unsubscribe                    -> Ok
 * POST   /me/contact                          -> Ok   (senha + um bloco de contato novo; só membro)
 * PUT    /manage/members/:id/discord          -> Ok   (equipe troca o Discord de um membro)
 * GET    /bot/config                          -> BotConfig             (Authorization: Bearer <BOT_API_KEY>)
 */
export type ApiContractNote = never;
