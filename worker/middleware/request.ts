import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../env";

/** Id da requisição + uma linha JSON de log (sem query, corpo, cookie ou segredos). */
export const requestContext: MiddlewareHandler<AppEnv> = async (c, next) => {
  const requestId = crypto.randomUUID();
  c.set("requestId", requestId);
  c.set("auth", null);
  const started = Date.now();
  try {
    await next();
  } finally {
    c.res.headers.set("X-Request-Id", requestId);
    const url = new URL(c.req.url);
    console.log(
      JSON.stringify({
        requestId,
        method: c.req.method,
        path: url.pathname.slice(0, 200),
        status: c.res.status,
        ms: Date.now() - started,
        playerId: c.get("auth")?.player.id ?? null,
        code: c.get("errorCode") ?? null,
      }),
    );
  }
};

/** Cabeçalhos de toda resposta da API. */
export const apiHeaders: MiddlewareHandler<AppEnv> = async (c, next) => {
  await next();
  c.res.headers.set("Cache-Control", "no-store");
  c.res.headers.set("X-Content-Type-Options", "nosniff");
  c.res.headers.set("Cross-Origin-Resource-Policy", "same-origin");
};
