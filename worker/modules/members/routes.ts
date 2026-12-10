import { Hono } from "hono";
import {
  banListQuerySchema,
  banRequestSchema,
  banReviewSchema,
  divisionCreateSchema,
  divisionDeactivateSchema,
  divisionLeaderSchema,
  divisionLeadershipSchema,
  divisionMoveSchema,
  divisionPatchSchema,
  flagsPatchSchema,
  staffDiscordChangeSchema,
  memberPatchSchema,
  membersQuerySchema,
  staffEventsQuerySchema,
  transferRequestSchema,
} from "../../../shared/schemas";
import type { AppEnv } from "../../env";
import { OK, readBody, readId, readQuery } from "../../lib/http";
import { ApiError } from "../../lib/http-error";
import { permit, requireAuth, requirePermission, scopeOf } from "../../middleware/permit";
import { sqlf } from "../../db/sqlf";
import { queryFirst } from "../../db/raw";
import { staffEvents } from "../staff/service";
import * as divisions from "../divisions/service";
import * as svc from "./service";

export const memberRoutes = new Hono<AppEnv>();

// ----- Membros ---------------------------------------------------------------------------------------------------
const MEMBERS = { admin: ["viewMembers"], subadmin: ["viewDivisionMembers"] } as const;

memberRoutes.get("/manage/members", permit("staff", MEMBERS), async (c) => {
  const a = requireAuth(c);
  const q = readQuery(c, membersQuerySchema);
  return c.json(await svc.listMembers(c.env.DB, scopeOf(a, "viewMembers", "viewDivisionMembers"), q));
});

memberRoutes.patch(
  "/manage/members/:id",
  permit("staff", { admin: ["changeMemberStatus"], subadmin: ["changeDivisionMemberStatus"] }),
  async (c) => {
    const body = await readBody(c, memberPatchSchema);
    const actor = requireAuth(c);
    const id = readId(c);
    if (body.status !== undefined) await svc.changeMemberStatus(c.env.DB, actor, id, body.status);
    else {
      requirePermission(c, "founder"); // criar/remover Administrador é só do Fundador
      await svc.setAdminRole(c.env.DB, actor, id, body.admin === true);
    }
    return c.json(OK);
  },
);

memberRoutes.put(
  "/manage/members/:id/discord",
  permit("staff", { admin: ["manageMemberFlags"], subadmin: ["manageDivisionMemberFlags"] }),
  async (c) => {
    const body = await readBody(c, staffDiscordChangeSchema);
    await svc.changeDiscordContact(c.env.DB, requireAuth(c), readId(c), body);
    return c.json(OK);
  },
);

memberRoutes.put(
  "/manage/members/:id/flags",
  permit("staff", { admin: ["manageMemberFlags"], subadmin: ["manageDivisionMemberFlags"] }),
  async (c) => {
    const body = await readBody(c, flagsPatchSchema);
    return c.json({ flags: await svc.setFlags(c.env.DB, requireAuth(c), readId(c), body) });
  },
);

memberRoutes.post(
  "/manage/players/:id/integration",
  permit("staff", { admin: ["manageMemberFlags"], subadmin: ["manageDivisionMemberFlags"] }),
  async (c) => {
    await svc.confirmIntegration(c.env.DB, requireAuth(c), readId(c));
    return c.json(OK);
  },
);

memberRoutes.post(
  "/manage/members/:id/transfer-request",
  permit("staff", { admin: ["assignMembersToDivisions"], subadmin: ["requestMemberTransfer"] }),
  async (c) => {
    const body = await readBody(c, transferRequestSchema);
    await svc.requestTransfer(c.env.DB, requireAuth(c), readId(c), body.toDivisionId, body.note);
    return c.json(OK);
  },
);

// ----- Pedidos de banimento (o Subadmin pede; só o Fundador/Administrador autorizado decide) ----------------------
const BANS = { admin: ["reviewBanRequests"], subadmin: ["requestMemberBan"] } as const;

memberRoutes.post("/manage/members/:id/ban-request", permit("staff", BANS), async (c) => {
  const body = await readBody(c, banRequestSchema);
  return c.json({ id: await svc.requestBan(c.env.DB, requireAuth(c), readId(c), body.reason) }, 201);
});

memberRoutes.get("/manage/ban-requests", permit("staff", BANS), async (c) =>
  c.json(await svc.listBanRequests(c.env.DB, requireAuth(c), readQuery(c, banListQuerySchema).status)),
);

memberRoutes.post("/manage/ban-requests/:id/review", permit("staff", { admin: ["reviewBanRequests"] }), async (c) => {
  const body = await readBody(c, banReviewSchema);
  await svc.reviewBanRequest(c.env.DB, requireAuth(c), readId(c), body.decision, body.note);
  return c.json(OK);
});

// ----- Divisões --------------------------------------------------------------------------------------------------
const DIVISION_VIEW = {
  admin: ["viewDivisionManagement"],
  subadmin: ["viewDivisionMembers", "viewOwnDivisionHistory"],
} as const;

memberRoutes.get("/manage/divisions", permit("staff", DIVISION_VIEW), async (c) => {
  const a = requireAuth(c);
  const adminScope = scopeOf(a, "viewDivisionManagement", null);
  const scope = adminScope.all
    ? adminScope
    : {
        all: false as const,
        divisionIds: a.subadmin
          .filter(
            (s) => s.permissions.includes("viewDivisionMembers") || s.permissions.includes("viewOwnDivisionHistory"),
          )
          .map((s) => s.divisionId),
      };
  return c.json(
    await divisions.listDivisions(c.env.DB, a, scope, a.isFounder || a.adminPermissions.includes("viewMembers")),
  );
});

memberRoutes.post("/manage/divisions", permit("founder"), async (c) => {
  const body = await readBody(c, divisionCreateSchema);
  return c.json(await divisions.createDivision(c.env.DB, requireAuth(c), body), 201);
});

// `move` vem antes de `/:id` para não ser lida como identificador.
memberRoutes.post("/manage/divisions/move", permit("staff", { admin: ["assignMembersToDivisions"] }), async (c) => {
  const body = await readBody(c, divisionMoveSchema);
  return c.json(
    await divisions.moveMembers(c.env.DB, requireAuth(c), {
      toDivisionId: body.toDivisionId,
      playerIds: body.playerIds,
      preview: body.preview === true,
    }),
  );
});

memberRoutes.patch(
  "/manage/divisions/:id",
  permit("staff", { admin: ["manageDivisionCapacity", "manageDivisionActivation"] }),
  async (c) => {
    const body = await readBody(c, divisionPatchSchema);
    return c.json(await divisions.patchDivision(c.env.DB, requireAuth(c), readId(c), body));
  },
);

memberRoutes.delete("/manage/divisions/:id", permit("founder"), async (c) => {
  await divisions.deleteDivision(c.env.DB, requireAuth(c), readId(c));
  return c.json(OK);
});

// Histórico da divisão: Administrador com viewGlobalHistory ou Subadmin DA divisão com viewOwnDivisionHistory.
memberRoutes.get(
  "/manage/divisions/:id/events",
  permit("staff", { admin: ["viewGlobalHistory"], subadmin: ["viewOwnDivisionHistory"] }),
  async (c) => {
    const a = requireAuth(c);
    const id = readId(c);
    const allowed =
      a.isFounder ||
      a.adminPermissions.includes("viewGlobalHistory") ||
      a.subadmin.some((s) => s.divisionId === id && s.permissions.includes("viewOwnDivisionHistory"));
    if (!allowed) throw new ApiError("FORBIDDEN"); // IDOR entre divisões: 403 mesmo sabendo o ID
    const exists = await queryFirst<{ id: number }>(c.env.DB, sqlf`SELECT id FROM divisions WHERE id = ${id}`);
    if (!exists) throw new ApiError("NOT_FOUND");
    return c.json(await staffEvents(c.env.DB, a, { ...readQuery(c, staffEventsQuerySchema), divisionId: id }));
  },
);

// ----- Liderança e desativação: EXCLUSIVO do Fundador --------------------------------------------------------------
memberRoutes.post("/founder/divisions/:id/leaders", permit("founder"), async (c) => {
  const body = await readBody(c, divisionLeaderSchema);
  await divisions.assignLeader(c.env.DB, requireAuth(c), readId(c), body.playerId);
  return c.json(OK, 201);
});

memberRoutes.delete("/founder/divisions/:id/leaders/:playerId", permit("founder"), async (c) => {
  await divisions.removeLeader(c.env.DB, requireAuth(c), readId(c), readId(c, "playerId"));
  return c.json(OK);
});

memberRoutes.put("/founder/divisions/:id/leadership", permit("founder"), async (c) => {
  const body = await readBody(c, divisionLeadershipSchema);
  await divisions.registerLeadership(c.env.DB, requireAuth(c), readId(c), body.playerIds);
  return c.json(OK);
});

memberRoutes.post("/founder/divisions/:id/leadership/rearm", permit("founder"), async (c) => {
  await divisions.rearmLeadershipReview(c.env.DB, requireAuth(c), readId(c));
  return c.json(OK);
});

memberRoutes.get("/founder/divisions/:id/deactivation", permit("founder"), async (c) =>
  c.json(await divisions.deactivationPreview(c.env.DB, requireAuth(c), readId(c))),
);

memberRoutes.post("/founder/divisions/:id/deactivate", permit("founder"), async (c) => {
  const body = await readBody(c, divisionDeactivateSchema);
  return c.json(await divisions.deactivateDivision(c.env.DB, requireAuth(c), readId(c), body.mode));
});
