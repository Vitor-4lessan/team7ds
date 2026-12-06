import { Hono } from "hono";
import {
  applicationDecisionSchema,
  recruitmentSchema,
  resultSchema,
  staffEventsQuerySchema,
  staffPlayersQuerySchema,
} from "../../../shared/schemas";
import type { AppEnv } from "../../env";
import { OK, readBody, readId, readQuery } from "../../lib/http";
import { permit, requireAuth } from "../../middleware/permit";
import { authorizeAttempt, registerResult } from "../evaluation/service";
import { decideApplication, setRecruitment } from "../recruitment/service";
import * as svc from "./service";

export const staffRoutes = new Hono<AppEnv>();

staffRoutes.get("/staff/summary", permit("staff", { admin: ["viewDashboard"] }), async (c) =>
  c.json(await svc.summary(c.env, requireAuth(c))),
);

staffRoutes.get(
  "/staff/players",
  permit("staff", { admin: ["viewApplications", "viewEvaluations", "viewMembers"] }),
  async (c) => c.json(await svc.listPlayers(c.env.DB, requireAuth(c), readQuery(c, staffPlayersQuerySchema))),
);

// Detalhe: Administrador com permissão de pessoas, ou Subadmin com viewDivisionMemberDetails (a divisão é conferida no serviço).
staffRoutes.get(
  "/staff/players/:id",
  permit("staff", {
    admin: ["viewApplications", "viewEvaluations", "viewMembers"],
    subadmin: ["viewDivisionMemberDetails"],
  }),
  async (c) => c.json(await svc.playerDetail(c.env.DB, requireAuth(c), readId(c))),
);

staffRoutes.post("/staff/players/:id/application", permit("staff", { admin: ["decideApplications"] }), async (c) => {
  const actor = requireAuth(c);
  const body = await readBody(c, applicationDecisionSchema);
  await decideApplication(c.env.DB, actor, readId(c), body.decision, body.note);
  return c.json(OK);
});

staffRoutes.post("/staff/attempts/:id/result", permit("staff", { admin: ["registerEvaluationResults"] }), async (c) => {
  const actor = requireAuth(c);
  const body = await readBody(c, resultSchema);
  await registerResult(c.env.DB, actor, readId(c), body.result, body.note);
  return c.json(OK);
});

staffRoutes.post("/staff/players/:id/attempts", permit("staff", { admin: ["authorizeRetakes"] }), async (c) => {
  const actor = requireAuth(c);
  await authorizeAttempt(c.env.DB, actor, readId(c));
  return c.json(OK);
});

staffRoutes.put("/staff/recruitment", permit("staff", { admin: ["toggleRecruitment"] }), async (c) => {
  const actor = requireAuth(c);
  const body = await readBody(c, recruitmentSchema);
  return c.json({ recruitmentOpen: await setRecruitment(c.env.DB, actor, body.open) });
});

staffRoutes.get("/staff/evaluation", permit("staff", { admin: ["viewEvaluations"] }), async (c) =>
  c.json(await svc.evaluationBoard(c.env.DB)),
);

staffRoutes.get("/staff/events", permit("staff", { admin: ["viewGlobalHistory", "viewMemberHistory"] }), async (c) =>
  c.json(await svc.staffEvents(c.env.DB, requireAuth(c), readQuery(c, staffEventsQuerySchema))),
);
