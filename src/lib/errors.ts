/** Erro de toda resposta fora de 2xx (ou falha de rede). O corpo da resposta nunca vai ao console. */
export interface ApiErrorInit {
  status: number;
  code: string;
  message: string;
  fields?: Record<string, string> | undefined;
  requestId?: string | undefined;
  retryAfterSec?: number | undefined;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields: Record<string, string> | undefined;
  readonly requestId: string | undefined;
  readonly retryAfterSec: number | undefined;

  constructor(init: ApiErrorInit) {
    super(init.message);
    this.name = "ApiError";
    this.status = init.status;
    this.code = init.code;
    this.fields = init.fields;
    this.requestId = init.requestId;
    this.retryAfterSec = init.retryAfterSec;
  }
}

export const NOTHING_CONFIRMED = "Não foi possível concluir agora. Nada foi confirmado; tente de novo.";

/** Códigos em que não sabemos se o servidor chegou a gravar: nada deve ser dado como confirmado. */
const UNCERTAIN = new Set(["NETWORK", "PAYLOAD_TOO_LARGE", "REQUEST_TIMEOUT", "INTERNAL_ERROR"]);

export function isUncertain(e: unknown): boolean {
  return !(e instanceof ApiError) || UNCERTAIN.has(e.code) || e.status >= 500;
}

/** `STATE_CHANGED`: o registro mudou desde que a tela abriu. (`CONFLICT` é recusa de regra, com mensagem própria do servidor.) */
export function isConflict(e: unknown): boolean {
  return e instanceof ApiError && e.code === "STATE_CHANGED";
}

export function isCode(e: unknown, code: string): boolean {
  return e instanceof ApiError && e.code === code;
}

/** Mensagem em português para cada código (arquitetura do front-end, seção 4.1). */
export function errorMessage(e: unknown): string {
  if (!(e instanceof ApiError)) return NOTHING_CONFIRMED;
  switch (e.code) {
    case "VALIDATION_FAILED":
      return "Confira os campos indicados.";
    case "INVALID_CREDENTIALS":
      return "UID ou senha incorretos.";
    case "ACCOUNT_BLOCKED":
      return "Acesso bloqueado. Procure a equipe do clã.";
    case "RECRUITMENT_CLOSED":
      return "O recrutamento está fechado no momento.";
    case "UID_TAKEN":
      return "Este UID já tem cadastro. Se você acabou de enviar, tente entrar com seu UID e senha; se não, procure a equipe.";
    case "STATE_CHANGED":
      return "Este registro mudou. Atualizamos os dados; confira e tente de novo.";
    case "CONFLICT":
      // O servidor explica a regra (ex.: "A divisão tem integrantes. Mova-os antes de removê-la."): mostramos o motivo.
      return e.message && e.message !== NOTHING_CONFIRMED
        ? e.message
        : "Este registro mudou. Atualizamos os dados; confira e tente de novo.";
    case "CAPACITY_EXCEEDED":
      return "A divisão não tem espaço para todos os selecionados. Ninguém foi movido.";
    case "RATE_LIMITED": {
      const min = Math.max(1, Math.ceil((e.retryAfterSec ?? 60) / 60));
      return `Muitas tentativas. Tente de novo em ${min} ${min === 1 ? "minuto" : "minutos"}.`;
    }
    case "FORBIDDEN":
      return "Você não tem permissão para isso.";
    case "UNAUTHENTICATED":
      return "Sua sessão expirou. Entre novamente.";
    case "NOT_FOUND":
      return "Não encontramos este registro.";
    default:
      return NOTHING_CONFIRMED;
  }
}
