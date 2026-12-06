import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../env";
import { ApiError } from "../lib/http-error";

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Proteção contra CSRF: em POST/PUT/PATCH/DELETE o `Origin` deve ser o do próprio site;
 * sem `Origin`, exige `Sec-Fetch-Site: same-origin`. As rotas do bot usam chave no cabeçalho.
 */
export const originCheck: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (SAFE.has(c.req.method)) return next();
  const url = new URL(c.req.url);
  if (url.pathname.startsWith("/api/bot/")) return next();
  const origin = c.req.header("origin");
  if (origin) {
    if (origin !== url.origin) throw new ApiError("FORBIDDEN");
    return next();
  }
  if (c.req.header("sec-fetch-site") === "same-origin") return next();
  throw new ApiError("FORBIDDEN");
};
