import { Hono } from "hono";
import { adminFieldsSchema, settingsPatchSchema, slotPatchSchema } from "../../../shared/schemas";
import type { AppEnv } from "../../env";
import { OK, readBody, readId } from "../../lib/http";
import { permit, requireAuth } from "../../middleware/permit";
import { releaseSlot } from "../evaluation/service";
import * as svc from "./service";

export const settingsRoutes = new Hono<AppEnv>();

// Configurações globais: EXCLUSIVAS do Fundador (inclusive por URL direta).
settingsRoutes.get("/founder/settings", permit("founder"), async (c) => c.json(await svc.getSettings(c.env.DB)));

settingsRoutes.patch("/founder/settings", permit("founder"), async (c) => {
  const body = await readBody(c, settingsPatchSchema);
  return c.json(await svc.patchSettings(c.env.DB, requireAuth(c), body));
});

// Vagas de recrutamento: Administrador com manageRecruitmentSlots (o Fundador sempre).
settingsRoutes.get("/manage/slots", permit("staff", { admin: ["manageRecruitmentSlots"] }), async (c) =>
  c.json(await svc.listSlots(c.env.DB)),
);

settingsRoutes.patch("/manage/slots/:id", permit("staff", { admin: ["manageRecruitmentSlots"] }), async (c) => {
  const body = await readBody(c, slotPatchSchema);
  return c.json(await svc.patchSlot(c.env.DB, requireAuth(c), readId(c), body));
});

settingsRoutes.post("/manage/slots/:id/release", permit("staff", { admin: ["manageRecruitmentSlots"] }), async (c) => {
  await releaseSlot(c.env.DB, requireAuth(c), readId(c));
  return c.json(OK);
});

settingsRoutes.put("/founder/admin-fields", permit("founder"), async (c) => {
  const body = await readBody(c, adminFieldsSchema);
  return c.json({ fields: await svc.setAdminVisibleFields(c.env.DB, requireAuth(c), body.fields) });
});
