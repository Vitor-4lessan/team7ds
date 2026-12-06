import { Hono } from "hono";
import { notificationsQuerySchema, resolveNotificationSchema } from "../../../shared/schemas";
import type { AppEnv } from "../../env";
import { OK, readBody, readId, readQuery } from "../../lib/http";
import { permit, requireAuth } from "../../middleware/permit";
import * as svc from "./service";

export const notificationRoutes = new Hono<AppEnv>();

// A caixa é pessoal: cada pessoa só enxerga e age sobre as linhas em que é DESTINATÁRIA (outra pessoa -> 404).
const NOTIF = { admin: ["viewNotifications"], subadmin: ["resolveDivisionNotifications"] } as const;

notificationRoutes.get("/notifications", permit("staff", NOTIF), async (c) =>
  c.json(await svc.listNotifications(c.env.DB, requireAuth(c), readQuery(c, notificationsQuerySchema))),
);

notificationRoutes.post("/notifications/:id/read", permit("staff", NOTIF), async (c) => {
  await svc.markRead(c.env.DB, requireAuth(c), readId(c));
  return c.json(OK);
});

notificationRoutes.post("/notifications/:id/resolve", permit("staff", NOTIF), async (c) => {
  const body = await readBody(c, resolveNotificationSchema);
  await svc.resolveNotification(c.env.DB, requireAuth(c), readId(c), body.note);
  return c.json(OK);
});
