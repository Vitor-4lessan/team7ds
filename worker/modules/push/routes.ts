import { Hono } from "hono";
import { pushSubscribeSchema, pushUnsubscribeSchema } from "../../../shared/schemas";
import type { AppEnv } from "../../env";
import { OK, readBody } from "../../lib/http";
import { permit, requireAuth } from "../../middleware/permit";
import * as svc from "./service";

export const pushRoutes = new Hono<AppEnv>();

// O navegador pergunta se há push e qual é a chave pública (o endpoint do aparelho vem na consulta, só para saber se já está inscrito).
pushRoutes.get("/push/config", permit("session"), async (c) =>
  c.json(await svc.pushConfig(c.env, requireAuth(c), c.req.query("endpoint")?.slice(0, 600) ?? null)),
);

pushRoutes.post("/push/subscribe", permit("session"), async (c) => {
  await svc.subscribe(c.env, requireAuth(c), await readBody(c, pushSubscribeSchema));
  return c.json(OK);
});

pushRoutes.post("/push/unsubscribe", permit("session"), async (c) => {
  const body = await readBody(c, pushUnsubscribeSchema);
  await svc.unsubscribe(c.env.DB, requireAuth(c), body.endpoint);
  return c.json(OK);
});
