// Códigos → textos em português (arquitetura do front-end, seção 4.5). Todo estado aparece com texto;
// código desconhecido vira "Estado desconhecido", nunca o código cru.
import { EVENT_LABELS } from "@shared/event-labels";
import type { PlayerEventView, StaffEventView } from "@shared/api-types";
import type {
  ApplicationStatus,
  AttemptState,
  CommPlatform,
  EvalPlatform,
  EventScope,
  EventType,
  GamePlatform,
  IntegrationStatus,
  MemberStatus,
  PlayerFilter,
  Role,
  SheetStatus,
  WelcomeResult,
} from "@shared/constants";

export type Tone = "neutral" | "info" | "ok" | "warn" | "danger" | "brand";
export interface Entry {
  text: string;
  tone: Tone;
}

export const UNKNOWN_LABEL = "Estado desconhecido";
const UNKNOWN: Entry = { text: UNKNOWN_LABEL, tone: "neutral" };

const e = (text: string, tone: Tone): Entry => ({ text, tone });

export const APPLICATION: Record<ApplicationStatus, Entry> = {
  PENDING: e("Pendente", "warn"),
  APPROVED: e("Cadastro aprovado", "ok"),
  REJECTED: e("Reprovado", "danger"),
};
export const ATTEMPT: Record<AttemptState, Entry> = {
  CHOOSE_PLATFORM: e("Escolher plataforma", "info"),
  QUEUED: e("Aguardando vaga", "warn"),
  ASSIGNED: e("Em avaliação", "brand"),
  APPROVED: e("Aprovado", "ok"),
  REJECTED: e("Reprovado", "danger"),
  ABSENT: e("Ausente", "neutral"),
};
export const MEMBER: Record<MemberStatus, Entry> = {
  NOT_MEMBER: e("Não é membro", "neutral"),
  ACTIVE: e("Ativo", "ok"),
  INACTIVE: e("Inativo", "neutral"),
  BANNED: e("Banido", "danger"),
};
export const INTEGRATION: Record<IntegrationStatus, Entry> = {
  NOT_APPLICABLE: e("Não se aplica", "neutral"),
  PENDING: e("Pendente", "warn"),
  CONFIRMED: e("Confirmada", "ok"),
};
/** Vaga: os três estados do servidor, mais "Desativada" (vaga desligada). */
export const SLOT: Record<"AVAILABLE" | "OCCUPIED" | "WAITING_RELEASE" | "DISABLED", Entry> = {
  AVAILABLE: e("Disponível", "ok"),
  OCCUPIED: e("Ocupada", "brand"),
  WAITING_RELEASE: e("Aguardando liberação", "warn"),
  DISABLED: e("Desativada", "neutral"),
};
export const SHEET: Record<SheetStatus, Entry> = {
  SYNCED: e("Sincronizado", "ok"),
  PENDING: e("Pendente", "warn"),
  FAILED: e("Com falha", "danger"),
  NOT_CONFIGURED: e("Não configurada", "neutral"),
};
/** Boas-vindas: resultado do bot, mais "desligada" e "ligada, sem relatório do bot". */
export const WELCOME: Record<WelcomeResult | "OFF" | "NONE", Entry> = {
  SENT: e("Enviada", "ok"),
  FAILED: e("Falhou", "danger"),
  OFF: e("Desativada", "neutral"),
  NONE: e("Ainda sem envio", "neutral"),
};
export const ROLE: Record<Role | "FOUNDER", Entry> = {
  PLAYER: e("Jogador", "neutral"),
  ADMIN: e("Administrador", "info"),
  FOUNDER: e("Fundador", "brand"),
};

export const AXES = {
  application: APPLICATION,
  attempt: ATTEMPT,
  member: MEMBER,
  integration: INTEGRATION,
  slot: SLOT,
  sheet: SHEET,
  welcome: WELCOME,
  role: ROLE,
} as const;
export type Axis = keyof typeof AXES;

export function statusEntry(axis: Axis, code: string | null | undefined): Entry {
  const table = AXES[axis] as Record<string, Entry>;
  return code != null && Object.hasOwn(table, code) ? (table[code] as Entry) : UNKNOWN;
}

export const welcomeCode = (enabled: boolean, last: WelcomeResult | null): keyof typeof WELCOME =>
  !enabled ? "OFF" : (last ?? "NONE");
export const roleCode = (role: Role, isFounder: boolean): keyof typeof ROLE => (isFounder ? "FOUNDER" : role);

// ----- Textos simples por código (plataformas, filtros, escopos) -----
export const GAME_PLATFORM: Record<GamePlatform, string> = { PC: "Computador (PC)", MOBILE: "Mobile", BOTH: "Ambos" };
export const COMM_PLATFORM: Record<CommPlatform, string> = { WHATSAPP: "WhatsApp", DISCORD: "Discord", BOTH: "Ambos" };
export const EVAL_PLATFORM: Record<EvalPlatform, string> = { WHATSAPP: "WhatsApp", DISCORD: "Discord" };
export const PLAYER_FILTER: Record<PlayerFilter, string> = {
  PENDING_APPLICATION: "Cadastros pendentes",
  AWAITING_RESULT: "Aguardando resultado",
  QUEUED: "Na fila",
  ALL: "Todos",
};
export const EVENT_SCOPE: Record<EventScope, string> = {
  APPLICATION: "Cadastros",
  EVALUATION: "Avaliações",
  MEMBER: "Membros",
  SYSTEM: "Sistema",
};

export function labelOf(table: Record<string, string>, code: string | null | undefined): string {
  return code != null && Object.hasOwn(table, code) ? (table[code] as string) : UNKNOWN_LABEL;
}

// ----- Próximo passo mostrado ao jogador -----
export interface NextStepInput {
  applicationStatus: ApplicationStatus;
  integrationStatus: IntegrationStatus;
  evaluation: { state: AttemptState; platform: EvalPlatform | null; queuePosition: number | null } | null;
}

export function nextStepText(me: NextStepInput): string {
  if (me.applicationStatus === "PENDING") return "Aguarde a equipe verificar seu cadastro.";
  if (me.applicationStatus === "REJECTED") return "Seu cadastro não foi aprovado.";
  const ev = me.evaluation;
  if (ev?.state === "APPROVED" || me.integrationStatus === "PENDING" || me.integrationStatus === "CONFIRMED") {
    if (me.integrationStatus === "CONFIRMED") return "Tudo certo: você está integrado ao clã.";
    if (me.integrationStatus === "PENDING")
      return "Entre nas comunidades pelos links abaixo. A equipe vai confirmar sua entrada.";
  }
  switch (ev?.state) {
    case "CHOOSE_PLATFORM":
      return "Escolha onde fará o teste: WhatsApp ou Discord.";
    case "QUEUED":
      return `Você está na fila de ${labelOf(EVAL_PLATFORM, ev.platform)}, na posição ${ev.queuePosition ?? "—"}. Avisaremos aqui quando houver vaga.`;
    case "ASSIGNED":
      return "Entre pelo convite abaixo e aguarde a equipe conduzir o teste.";
    case "REJECTED":
    case "ABSENT":
      return "Para tentar de novo, a equipe precisa autorizar uma nova tentativa.";
    default:
      return "Acompanhe seu processo por aqui.";
  }
}

// ----- Frases da linha do tempo -----
type Detail = Record<string, string | number | null> | null;
const str = (d: Detail, k: string): string | null => {
  const v = d?.[k];
  return v == null ? null : String(v);
};
const platformText = (d: Detail) => labelOf(EVAL_PLATFORM, str(d, "platform"));
const memberText = (code: string | null) => (code ? statusEntry("member", code).text.toLowerCase() : "—");
const roleText = (code: string | null) => (code ? statusEntry("role", code).text : "—");

/** Frase do jogador (segunda pessoa), a partir de `type` e `detail`. */
export function playerEventText(ev: Pick<PlayerEventView, "type" | "detail">): string {
  const d = ev.detail;
  switch (ev.type) {
    case "APPLICATION_RECEIVED":
      return "Cadastro recebido.";
    case "APPLICATION_APPROVED":
      return "Cadastro aprovado. Próxima etapa: avaliação.";
    case "APPLICATION_REJECTED":
      return "Cadastro reprovado.";
    case "APPLICATION_REOPENED":
      return "Cadastro reaberto para nova análise.";
    case "PLATFORM_CHOSEN":
      return `Plataforma do teste escolhida: ${platformText(d)}.`;
    case "QUEUED":
      return `Você entrou na fila de ${platformText(d)}.`;
    case "SLOT_ASSIGNED":
      return `Vaga liberada para você: ${str(d, "slot") ?? "—"}.`;
    case "RESULT_APPROVED":
      return "Aprovado na avaliação.";
    case "RESULT_REJECTED":
      return "Reprovado na avaliação.";
    case "RESULT_ABSENT":
      return "Ausência registrada na avaliação.";
    case "ATTEMPT_AUTHORIZED":
      return "Nova tentativa de avaliação autorizada.";
    case "MEMBER_CREATED":
      return "Você agora é membro do clã.";
    case "INTEGRATION_CONFIRMED":
      return "Entrada nas comunidades confirmada.";
    case "MEMBER_STATUS_CHANGED":
      return `Sua situação de membro agora é ${memberText(str(d, "after"))}.`;
    case "ROLE_CHANGED":
      return "Seu cargo foi alterado.";
    case "DIVISION_CHANGED":
      return `Sua divisão agora é ${str(d, "after") ?? "Não atribuída"}.`;
    case "DIVISION_ALLOCATED":
      return `Você foi alocado(a) na divisão ${str(d, "after") ?? "do clã"}.`;
    case "DIVISION_WAITLISTED":
      return "Você foi aprovado(a) e aguarda uma vaga em divisão. Avisaremos quando houver.";
    case "SUBADMIN_ASSIGNED":
      return `Você foi designado(a) Subadministrador(a)${str(d, "division") ? ` da divisão ${str(d, "division")}` : ""}.`;
    case "SUBADMIN_REMOVED":
      return `Sua função de Subadministrador(a)${str(d, "division") ? ` da divisão ${str(d, "division")}` : ""} foi encerrada.`;
    case "DISCORD_LINKED":
      return "Seu Discord foi vinculado à conta.";
    case "DISCORD_UNLINKED":
      return "Seu Discord foi desvinculado da conta.";
    default:
      return "Atualização no seu processo.";
  }
}

const STAFF_SHORT: Partial<Record<EventType, string>> = {
  RECRUITMENT_OPENED: "Recrutamento aberto.",
  RECRUITMENT_PAUSED: "Recrutamento pausado.",
  DISCORD_JOINED_MARKED: 'Marcou "Já entrei" no Discord.',
  SLOT_WAITING_RELEASE: "Vaga aguardando liberação.",
  SLOT_RELEASED: "Vaga liberada.",
  SETTINGS_CHANGED: "Configuração alterada.",
  SHEET_FAILED: "Planilha com falha.",
  SHEET_RECOVERED: "Planilha recuperada.",
};

/** Frase da equipe (terceira pessoa; o ator aparece à parte). */
export function staffEventText(ev: Pick<StaffEventView, "type" | "detail">): string {
  const d = ev.detail;
  const short = STAFF_SHORT[ev.type];
  if (short) return short;
  switch (ev.type) {
    case "APPLICATION_RECEIVED":
      return "Cadastro recebido.";
    case "APPLICATION_APPROVED":
      return "Cadastro aprovado.";
    case "APPLICATION_REJECTED":
      return "Cadastro reprovado.";
    case "APPLICATION_REOPENED":
      return "Cadastro reaberto para nova análise.";
    case "PLATFORM_CHOSEN":
      return `Plataforma do teste escolhida: ${platformText(d)}.`;
    case "QUEUED":
      return `Entrou na fila de ${platformText(d)}.`;
    case "SLOT_ASSIGNED":
      return `Vaga atribuída: ${str(d, "slot") ?? "—"}.`;
    case "RESULT_APPROVED":
      return "Aprovado na avaliação.";
    case "RESULT_REJECTED":
      return "Reprovado na avaliação.";
    case "RESULT_ABSENT":
      return "Ausência registrada na avaliação.";
    case "ATTEMPT_AUTHORIZED":
      return "Nova tentativa de avaliação autorizada.";
    case "MEMBER_CREATED":
      return "Passou a ser membro do clã.";
    case "INTEGRATION_CONFIRMED":
      return "Entrada nas comunidades confirmada.";
    case "MEMBER_STATUS_CHANGED":
      return `Situação de membro: ${memberText(str(d, "before"))} → ${memberText(str(d, "after"))}.`;
    case "ROLE_CHANGED":
      return `Cargo: ${roleText(str(d, "before"))} → ${roleText(str(d, "after"))}.`;
    case "DIVISION_CHANGED":
      return `Divisão: ${str(d, "before") ?? "Não atribuída"} → ${str(d, "after") ?? "Não atribuída"}.`;
    case "WELCOME_RESULT":
      return `Boas-vindas: ${str(d, "result") === "SENT" ? "enviada" : "falhou"}.`;
    default:
      return EVENT_LABELS[ev.type] ? `${EVENT_LABELS[ev.type]}.` : "Evento registrado.";
  }
}

/** Antes/depois do evento, quando houver (valores curtos, só para a equipe). */
export function staffEventChange(
  ev: Pick<StaffEventView, "type" | "detail">,
): { setting?: string; before: string; after: string } | null {
  const d = ev.detail;
  if (!d || (!("before" in d) && !("after" in d))) return null;
  const clip = (v: string | null) => (v == null || v === "" ? "—" : v.length > 120 ? `${v.slice(0, 117)}…` : v);
  const setting = str(d, "setting");
  return { ...(setting ? { setting } : {}), before: clip(str(d, "before")), after: clip(str(d, "after")) };
}
