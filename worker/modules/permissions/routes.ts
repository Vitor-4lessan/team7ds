import { Hono } from "hono";
import { adminDefaultSchema, adminOverrideSchema, subadminPermissionSchema } from "../../../shared/schemas";
import type { AppEnv } from "../../env";
import { OK, readBody, readId } from "../../lib/http";
import { permit, requireAuth } from "../../middleware/permit";
import * as svc from "./service";

// Tudo aqui é do Fundador: Administrador e Subadmin recebem 403 até por URL direta.
export const permissionRoutes = new Hono<AppEnv>();

permissionRoutes.get("/founder/permissions", permit("founder"), async (c) =>
  c.json(await svc.overview(c.env.DB, requireAuth(c))),
);

permissionRoutes.put("/founder/permissions/defaults", permit("founder"), async (c) => {
  const b = await readBody(c, adminDefaultSchema);
  await svc.setDefault(c.env.DB, requireAuth(c), b.permission, b.enabled);
  return c.json(OK);
});

permissionRoutes.put("/founder/permissions/admins/:id", permit("founder"), async (c) => {
  const b = await readBody(c, adminOverrideSchema);
  await svc.setOverride(c.env.DB, requireAuth(c), readId(c), b.permission, b.choice);
  return c.json(OK);
});

permissionRoutes.put("/founder/permissions/subadmins/:id", permit("founder"), async (c) => {
  const b = await readBody(c, subadminPermissionSchema);
  await svc.setSubadminPermission(c.env.DB, requireAuth(c), readId(c), b.permission, b.enabled);
  return c.json(OK);
});
