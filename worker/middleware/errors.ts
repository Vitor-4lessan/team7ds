import type { ErrorHandler, NotFoundHandler } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { AppEnv } from "../env";
import { ApiError } from "../lib/http-error";

function body(c: Parameters<ErrorHandler<AppEnv>>[1], e: ApiError) {
  return {
    error: {
      code: e.code,
      message: e.message,
      ...(e.fields ? { fields: e.fields } : {}),
      requestId: c.get("requestId") ?? "",
    },
  };
}

/** Resposta de erro sempre no formato { error: { code, message, fields?, requestId } }. */
export const onError: ErrorHandler<AppEnv> = (e, c) => {
  const api = e instanceof ApiError ? e : new ApiError("INTERNAL_ERROR");
  if (!(e instanceof ApiError)) {
    // Só o tipo do erro: a mensagem pode conter trechos de SQL ou dados.
    console.error(JSON.stringify({ requestId: c.get("requestId"), internalError: e?.name ?? "Error" }));
  }
  c.set("errorCode", api.code);
  return c.json(body(c, api), api.status as ContentfulStatusCode, api.headers);
};

export const onNotFound: NotFoundHandler<AppEnv> = (c) => {
  const api = new ApiError("NOT_FOUND");
  c.set("errorCode", api.code);
  return c.json(body(c, api), 404);
};
