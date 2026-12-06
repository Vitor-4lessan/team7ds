import type { Context } from "hono";
import type { z } from "zod";
import { LIMITS } from "../../shared/constants";
import { idParamSchema } from "../../shared/schemas";
import type { AppEnv } from "../env";
import { readTextCapped } from "./body";
import { ApiError } from "./http-error";

export function validationError(error: z.ZodError, message?: string): ApiError {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.length ? issue.path.map(String).join(".") : "_";
    if (!(key in fields)) fields[key] = issue.message;
  }
  return new ApiError("VALIDATION_FAILED", { fields, message });
}

/** Lê e valida o corpo JSON (≤ 16 KB, application/json, só campos conhecidos). */
export async function readBody<S extends z.ZodType>(c: Context<AppEnv>, schema: S): Promise<z.infer<S>> {
  const type = (c.req.header("content-type") ?? "").toLowerCase();
  if (!type.startsWith("application/json"))
    throw new ApiError("VALIDATION_FAILED", { message: "Envie o corpo como application/json." });
  const declared = Number(c.req.header("content-length") ?? 0);
  if (declared > LIMITS.bodyMaxBytes) throw new ApiError("PAYLOAD_TOO_LARGE");
  // Leitura em pedaços, com teto de bytes e prazo: um corpo gigante ou lento (sem Content-Length)
  // é cortado na hora, sem ser guardado inteiro na memória.
  const raw = await readTextCapped(c.req.raw.body, LIMITS.bodyMaxBytes, LIMITS.bodyReadTimeoutMs);
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new ApiError("VALIDATION_FAILED", { message: "JSON inválido." });
  }
  if (typeof data !== "object" || data === null || Array.isArray(data))
    throw new ApiError("VALIDATION_FAILED", { message: "O corpo deve ser um objeto JSON." });
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw validationError(parsed.error);
  return parsed.data;
}

export function readQuery<S extends z.ZodType>(c: Context<AppEnv>, schema: S): z.infer<S> {
  const parsed = schema.safeParse(c.req.query());
  if (!parsed.success) throw validationError(parsed.error);
  return parsed.data;
}

export function readId(c: Context<AppEnv>, name = "id"): number {
  const parsed = idParamSchema.safeParse(c.req.param(name));
  if (!parsed.success) throw new ApiError("VALIDATION_FAILED", { message: "Identificador inválido." });
  return parsed.data;
}

/** Resposta de sucesso simples. */
export const OK = { ok: true } as const;
