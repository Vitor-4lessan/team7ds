import { Hono } from "hono";
import type { AppEnv } from "./env";
import { botRoutes } from "./integrations/bot";
import { permit } from "./middleware/permit";
import { onError, onNotFound } from "./middleware/errors";
import { originCheck } from "./middleware/origin";
import { apiHeaders, requestContext } from "./middleware/request";
import { sessionLoader } from "./middleware/session";
import { accountRoutes } from "./modules/account/routes";
import { pushRoutes } from "./modules/push/routes";
import { sheetRoutes } from "./modules/history/routes";
import { memberRoutes } from "./modules/members/routes";
import { notificationRoutes } from "./modules/notifications/routes";
import { permissionRoutes } from "./modules/permissions/routes";
import { settingsRoutes } from "./modules/settings/routes";
import { staffRoutes } from "./modules/staff/routes";

export function createApp() {
  const api = new Hono<AppEnv>();
  api.use("*", requestContext);
  api.use("*", apiHeaders);
  api.use("*", originCheck);
  api.use("*", sessionLoader);
  api.get("/health", permit("public"), (c) => c.json({ ok: true }));
  api.route("/", accountRoutes);
  api.route("/", pushRoutes);
  api.route("/", staffRoutes);
  api.route("/", memberRoutes);
  api.route("/", settingsRoutes);
  api.route("/", permissionRoutes);
  api.route("/", notificationRoutes);
  api.route("/", sheetRoutes);
  api.route("/", botRoutes);

  // onError/notFound só no app principal: num sub-app o Hono embrulharia os handlers.
  const app = new Hono<AppEnv>();
  app.onError(onError);
  app.notFound(onNotFound);
  app.route("/api", api);
  return app;
}
