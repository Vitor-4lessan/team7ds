import { Hono } from "hono";
import {
  addContactSchema,
  applicationApiSchema,
  choosePlatformSchema,
  listQuerySchema,
  loginApiSchema,
} from "../../../shared/schemas";
import { queryFirst } from "../../db/raw";
import { sqlf } from "../../db/sqlf";
import type { AppEnv } from "../../env";
import { OK, readBody, readQuery } from "../../lib/http";
import { ApiError } from "../../lib/http-error";
import { clientIpHash } from "../../lib/ip";
import { clearSessionCookie, setSessionCookie } from "../../middleware/session";
import { permit, requireAuth } from "../../middleware/permit";
import * as svc from "./service";
import { createLinkCode, unlinkOwn } from "../discord/link";
import { unlinkDiscordSchema } from "../../../shared/schemas";

export const accountRoutes = new Hono<AppEnv>();

accountRoutes.get("/public/status", permit("public"), async (c) => {
  // Só o estado do recrutamento: os links de convite NUNCA saem daqui (C09). Quem tem direito a eles
  // os recebe em GET /api/me (`integrationLinks`), só com sessão e integração PENDING/CONFIRMED.
  const s = await queryFirst<{ recruitment_open: number }>(
    c.env.DB,
    sqlf`SELECT recruitment_open FROM settings WHERE id = 1`,
  );
  if (!s) throw new ApiError("INTERNAL_ERROR");
  return c.json({ recruitmentOpen: s.recruitment_open === 1 });
});

accountRoutes.post("/applications", permit("public"), async (c) => {
  const body = await readBody(c, applicationApiSchema);
  // Campo isca: pessoas não o veem; robôs costumam preenchê-lo.
  if (body.website) throw new ApiError("VALIDATION_FAILED");
  await svc.checkRegistrationLimit(c.env.DB, await clientIpHash(c));
  const { code, token } = await svc.createApplication(c.env, body);
  setSessionCookie(c, token);
  return c.json({ code }, 201);
});

accountRoutes.post("/auth/login", permit("public"), async (c) => {
  const body = await readBody(c, loginApiSchema);
  const { token } = await svc.login(c.env, { uid: body.uid, key: body.key, ipHash: await clientIpHash(c) });
  setSessionCookie(c, token);
  return c.json(OK);
});

accountRoutes.post("/auth/logout", permit("session"), async (c) => {
  await svc.logout(c.env.DB, requireAuth(c));
  clearSessionCookie(c);
  return c.json(OK);
});

// Para o site: "tem sessão?" sem 401. Visitante recebe 200 com `me: null`; com sessão, o mesmo conteúdo de GET /me.
accountRoutes.get("/session", permit("public"), async (c) => {
  const auth = c.get("auth");
  return c.json({ me: auth ? await svc.buildMe(c.env.DB, auth) : null });
});

accountRoutes.get("/me", permit("session"), async (c) => c.json(await svc.buildMe(c.env.DB, requireAuth(c))));

accountRoutes.get("/me/events", permit("session"), async (c) =>
  c.json(await svc.myEvents(c.env.DB, requireAuth(c), readQuery(c, listQuerySchema))),
);

accountRoutes.post("/me/events/seen", permit("session"), async (c) => {
  await svc.markNoticesSeen(c.env.DB, requireAuth(c));
  return c.json(OK);
});

accountRoutes.post("/me/evaluation/platform", permit("session"), async (c) => {
  const body = await readBody(c, choosePlatformSchema);
  await svc.chooseEvaluationPlatform(c.env.DB, requireAuth(c), body.platform);
  return c.json(OK);
});

accountRoutes.post("/me/evaluation/joined", permit("session"), async (c) => {
  await svc.markJoined(c.env.DB, requireAuth(c));
  return c.json(OK);
});

// Incluir depois o contato que faltava (senha confirmada; só membro).
accountRoutes.post("/me/contact", permit("session"), async (c) => {
  const body = await readBody(c, addContactSchema);
  await svc.addContact(c.env, requireAuth(c), body);
  return c.json(OK);
});

// Vínculo com o Discord: o código nasce aqui e é digitado no Discord com /vincular.
accountRoutes.post("/me/discord/link-code", permit("session"), async (c) =>
  c.json(await createLinkCode(c.env, requireAuth(c))),
);

accountRoutes.post("/me/discord/unlink", permit("session"), async (c) => {
  const body = await readBody(c, unlinkDiscordSchema);
  await unlinkOwn(c.env, requireAuth(c), body.key);
  return c.json(OK);
});
