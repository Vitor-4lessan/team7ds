export type ErrorCode =
  | "VALIDATION_FAILED"
  | "UNAUTHENTICATED"
  | "INVALID_CREDENTIALS"
  | "FORBIDDEN"
  | "ACCOUNT_BLOCKED"
  | "RECRUITMENT_CLOSED"
  | "NOT_FOUND"
  | "UID_TAKEN"
  | "STATE_CHANGED"
  | "CAPACITY_EXCEEDED"
  | "CONFLICT"
  | "PAYLOAD_TOO_LARGE"
  | "REQUEST_TIMEOUT"
  | "RATE_LIMITED"
  | "INTERNAL_ERROR";

const STATUS: Record<ErrorCode, number> = {
  VALIDATION_FAILED: 400,
  UNAUTHENTICATED: 401,
  INVALID_CREDENTIALS: 401,
  FORBIDDEN: 403,
  ACCOUNT_BLOCKED: 403,
  RECRUITMENT_CLOSED: 403,
  NOT_FOUND: 404,
  UID_TAKEN: 409,
  STATE_CHANGED: 409,
  CAPACITY_EXCEEDED: 409,
  CONFLICT: 409,
  PAYLOAD_TOO_LARGE: 413,
  REQUEST_TIMEOUT: 408,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
};

const DEFAULT_MESSAGE: Record<ErrorCode, string> = {
  VALIDATION_FAILED: "Confira os campos indicados.",
  UNAUTHENTICATED: "Sua sessão expirou. Entre novamente.",
  INVALID_CREDENTIALS: "UID ou senha incorretos.",
  FORBIDDEN: "Você não tem permissão para isso.",
  ACCOUNT_BLOCKED: "Acesso bloqueado. Procure a equipe do clã.",
  RECRUITMENT_CLOSED: "O recrutamento está fechado no momento.",
  NOT_FOUND: "Não encontramos este registro.",
  UID_TAKEN: "Este UID já tem cadastro.",
  STATE_CHANGED: "Este registro mudou. Confira os dados e tente de novo.",
  CAPACITY_EXCEEDED: "A divisão não tem espaço para todos os selecionados. Ninguém foi movido.",
  CONFLICT: "Não foi possível concluir por causa de um conflito.",
  PAYLOAD_TOO_LARGE: "O corpo da requisição é grande demais.",
  REQUEST_TIMEOUT: "O corpo da requisição demorou demais para chegar.",
  RATE_LIMITED: "Muitas tentativas. Tente de novo mais tarde.",
  INTERNAL_ERROR: "Não foi possível concluir agora. Nada foi confirmado; tente de novo.",
};

export class ApiError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly fields?: Record<string, string>;
  readonly headers?: Record<string, string>;

  constructor(
    code: ErrorCode,
    options: { message?: string; fields?: Record<string, string>; headers?: Record<string, string> } = {},
  ) {
    super(options.message ?? DEFAULT_MESSAGE[code]);
    this.name = "ApiError";
    this.code = code;
    this.status = STATUS[code];
    this.fields = options.fields;
    this.headers = options.headers;
  }
}

export const err = (code: ErrorCode, message?: string) => new ApiError(code, { message });
