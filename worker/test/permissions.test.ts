import { describe, expect, it } from "vitest";
import { createApp } from "../app";
import {
  allow,
  Client,
  login,
  makeAdmin,
  makeDivision,
  makeFullAdmin,
  makeSubadmin,
  openRecruitment,
  register,
  setupFounder,
} from "./helpers";

type RouteInfo = { permitLevel?: string; permitRequires?: { admin?: string[]; subadmin?: string[] } };

function declaredRoutes() {
  const app = createApp();
  const byRoute = new Map<string, RouteInfo | null>();
  for (const r of app.routes) {
    if (r.method === "ALL") continue; // middlewares globais
    const key = `${r.method} ${r.path}`;
    const fn = r.handler as unknown as RouteInfo & { [k: symbol]: unknown };
    const composed = Object.getOwnPropertySymbols(fn)
      .map((s) => fn[s])
      .find((v) => typeof v === "function") as RouteInfo | undefined;
    const info = fn.permitLevel ? fn : composed?.permitLevel ? composed : null;
    if (info) byRoute.set(key, info);
    else if (!byRoute.has(key)) byRoute.set(key, null);
  }
  return byRoute;
}

describe("permissão: toda rota declara a sua", () => {
  it("nenhuma rota registrada fica sem permit()", () => {
    const routes = declaredRoutes();
    expect(routes.size).toBeGreaterThanOrEqual(60);
    expect([...routes].filter(([, v]) => v === null).map(([k]) => k)).toEqual([]);
  });

  it("toda rota 'staff' declara quais permissões a liberam (sem 'staff' genérico)", () => {
    const bad = [...declaredRoutes()]
      .filter(([, v]) => v?.permitLevel === "staff")
      .filter(([, v]) => !(v?.permitRequires?.admin?.length || v?.permitRequires?.subadmin?.length))
      .map(([k]) => k);
    expect(bad).toEqual([]);
  });

  it("rotas de gestão ficam sob /manage, /staff, /notifications; exclusivas do Fundador sob /founder; nada usa /mod", () => {
    for (const [key, v] of declaredRoutes()) {
      const path = key.split(" ")[1]!;
      expect(path.startsWith("/api/mod") || path.startsWith("/mod")).toBe(false);
      if (path.includes("/founder/")) expect(v?.permitLevel).toBe("founder");
    }
  });
});

type Probe = [string, string, unknown?];

const ADMIN_ROUTES: Probe[] = [
  ["GET", "/api/staff/summary"],
  ["GET", "/api/staff/players"],
  ["GET", "/api/staff/evaluation"],
  ["GET", "/api/staff/events"],
  ["GET", "/api/manage/members"],
  ["GET", "/api/manage/divisions"],
  ["GET", "/api/manage/slots"],
  ["GET", "/api/manage/ban-requests"],
  ["GET", "/api/manage/integrations/sheet"],
  ["GET", "/api/manage/integrations/discord"],
  ["GET", "/api/notifications"],
  ["PUT", "/api/staff/recruitment", { open: true }],
];
const FOUNDER_ROUTES: Probe[] = [
  ["GET", "/api/founder/settings"],
  ["PATCH", "/api/founder/settings", { autoAllocationEnabled: true }],
  ["GET", "/api/founder/permissions"],
  ["PUT", "/api/founder/permissions/defaults", { permission: "viewMembers", enabled: true }],
  ["PUT", "/api/founder/admin-fields", { fields: [] }],
  ["POST", "/api/manage/divisions", { name: "Nova", capacity: 10 }],
  ["POST", "/api/founder/divisions/1/leaders", { playerId: 1 }],
  ["GET", "/api/founder/divisions/1/deactivation"],
];

async function status(c: Client, [m, url, body]: Probe) {
  return (await c.call(m as "GET", url, body)).status;
}

describe("permissão: cargo × rota", () => {
  it("visitante: 401 em tudo que exige sessão", async () => {
    const c = new Client();
    for (const p of [...ADMIN_ROUTES, ...FOUNDER_ROUTES]) expect(await status(c, p), p.join(" ")).toBe(401);
  });

  it("jogador comum: 403 em todas as rotas de equipe e do Fundador", async () => {
    await setupFounder();
    const p = await register("10000003");
    for (const probe of [...ADMIN_ROUTES, ...FOUNDER_ROUTES])
      expect(await status(p.client, probe), probe.join(" ")).toBe(403);
  });

  it("Administrador RECÉM-PROMOVIDO (nenhuma permissão): 403 em todas as rotas de gestão", async () => {
    await setupFounder();
    await register("10000002");
    await makeAdmin("10000002");
    const a = await login("10000002");
    expect((await a.get("/api/me")).json).toMatchObject({ role: "ADMIN", permissions: [] });
    for (const probe of [...ADMIN_ROUTES, ...FOUNDER_ROUTES]) expect(await status(a, probe), probe.join(" ")).toBe(403);
  });

  it("exceção ALLOW libera SÓ a rota daquela permissão; o padrão global libera para todos os Administradores", async () => {
    const f = await setupFounder();
    await register("10000002");
    await register("10000004");
    await makeAdmin("10000002");
    await makeAdmin("10000004");
    await allow("10000002", "viewMembers");
    const a = await login("10000002");
    expect(await status(a, ["GET", "/api/manage/members"])).toBe(200);
    expect(await status(a, ["GET", "/api/manage/ban-requests"])).toBe(403);
    expect(await status(a, ["GET", "/api/founder/permissions"])).toBe(403);
    const b = await login("10000004");
    expect(await status(b, ["GET", "/api/manage/members"])).toBe(403);
    // o Fundador liga o padrão global: vale para o outro Administrador (e para quem tem exceção DENY, não)
    expect(
      (await f.client.put("/api/founder/permissions/defaults", { permission: "viewMembers", enabled: true })).status,
    ).toBe(200);
    expect(await status(b, ["GET", "/api/manage/members"])).toBe(200);
    expect(
      (
        await f.client.put(`/api/founder/permissions/admins/${(await a.get("/api/me")).json.id}`, {
          permission: "viewMembers",
          choice: "DENY",
        })
      ).status,
    ).toBe(200);
    expect(await status(a, ["GET", "/api/manage/members"])).toBe(403);
  });

  it("Administrador com tudo ligado acessa a gestão, mas NUNCA as rotas do Fundador", async () => {
    await setupFounder();
    await register("10000002");
    await makeFullAdmin("10000002");
    const a = await login("10000002");
    for (const probe of ADMIN_ROUTES) expect([200, 204], probe.join(" ")).toContain(await status(a, probe));
    for (const probe of FOUNDER_ROUTES) expect(await status(a, probe), probe.join(" ")).toBe(403);
  });

  it("Subadmin sem grants: sem acesso a nada; com grant, só na PRÓPRIA divisão (IDOR entre divisões = 403)", async () => {
    const f = await setupFounder();
    const dA = await makeDivision("Alfa");
    const dB = await makeDivision("Beta");
    const s = await register("10000003");
    await makeSubadmin("10000003", dA);
    for (const probe of ADMIN_ROUTES) expect(await status(s.client, probe), probe.join(" ")).toBe(403);
    expect(
      (
        await f.client.put(
          `/api/founder/permissions/subadmins/${(await (await import("./helpers")).one<{ id: number }>("SELECT id FROM division_subadmins")).id}`,
          { permission: "viewOwnDivisionHistory", enabled: true },
        )
      ).status,
    ).toBe(200);
    expect((await s.client.get(`/api/manage/divisions/${dA}/events`)).status).toBe(200);
    expect((await s.client.get(`/api/manage/divisions/${dB}/events`)).status).toBe(403);
    expect((await s.client.get("/api/founder/permissions")).status).toBe(403);
  });

  it("cargo só vale com membro ACTIVE: inativo perde os poderes sem perder as escolhas", async () => {
    const f = await setupFounder();
    const p = await register("10000002");
    await makeFullAdmin("10000002");
    const a = await login("10000002");
    expect(await status(a, ["GET", "/api/manage/members"])).toBe(200);
    const grants = (
      await (
        await import("./helpers")
      ).one<{ n: number }>("SELECT count(*) AS n FROM admin_permission_overrides WHERE player_id = ?", p.id)
    ).n;
    expect(grants).toBeGreaterThan(0);
    // v2: o Fundador (e só ele) altera a situação de outro Admin; INACTIVE tira os poderes, mas NÃO apaga as escolhas feitas
    expect((await f.client.patch(`/api/manage/members/${p.id}`, { status: "INACTIVE" })).status).toBe(200);
    expect(await status(a, ["GET", "/api/manage/members"])).toBe(403);
    expect(
      (
        await (
          await import("./helpers")
        ).one<{ n: number }>("SELECT count(*) AS n FROM admin_permission_overrides WHERE player_id = ?", p.id)
      ).n,
    ).toBe(grants);
    expect((await f.client.patch(`/api/manage/members/${p.id}`, { status: "ACTIVE" })).status).toBe(200);
    expect(await status(a, ["GET", "/api/manage/members"])).toBe(200); // reativado: os poderes voltam como estavam
  });

  it("o Fundador é imutável pelo site; só ele cria Administradores; banimento não é um valor aceito em PATCH", async () => {
    const f = await setupFounder();
    const p = await register("10000002");
    await makeFullAdmin("10000002");
    const a = await login("10000002");
    expect((await a.patch(`/api/manage/members/${f.id}`, { status: "INACTIVE" })).status).toBe(403);
    expect((await a.patch(`/api/manage/members/${p.id}`, { admin: true })).status).toBe(403);
    expect((await f.client.patch(`/api/manage/members/${p.id}`, { status: "BANNED" })).status).toBe(400);
    expect(
      (await f.client.post(`/api/manage/members/${f.id}/ban-request`, { reason: "tentativa inválida" })).status,
    ).toBe(403);
  });
});

describe("permissão: visibilidade de campos e histórico", () => {
  it("Administrador só vê os campos liberados pelo Fundador; busca respeita a visibilidade", async () => {
    const f = await setupFounder();
    const p = await register("10000003", { name: "Fulano Secreto", age: 27 });
    await register("10000002");
    await makeAdmin("10000002");
    await allow("10000002", "viewApplications");
    const admin = await login("10000002");
    let d = (await admin.get(`/api/staff/players/${p.id}`)).json;
    expect(d).toMatchObject({ uid: "10000003", name: null, age: null, whatsappNumber: null });
    expect(d.hiddenFields).toEqual(["name", "age", "discord", "whatsapp"]);
    expect(JSON.stringify(d)).not.toMatch(/auth_|authHash|authSalt|Fulano Secreto/);
    expect((await admin.get("/api/staff/players?q=Secreto")).json.items).toHaveLength(0);
    expect((await f.client.put("/api/founder/admin-fields", { fields: ["name"] })).json).toEqual({ fields: ["name"] });
    d = (await admin.get(`/api/staff/players/${p.id}`)).json;
    expect(d).toMatchObject({ name: "Fulano Secreto", age: null });
    const full = (await f.client.get(`/api/staff/players/${p.id}`)).json;
    expect(full).toMatchObject({ name: "Fulano Secreto", age: 27, hiddenFields: [] });
  });

  it("histórico: viewMemberHistory não enxerga SYSTEM; viewGlobalHistory enxerga", async () => {
    const f = await setupFounder();
    await register("10000002");
    await makeAdmin("10000002");
    await allow("10000002", "viewMemberHistory");
    const a = await login("10000002");
    await f.client.patch("/api/founder/settings", { whatsappEnabled: false }); // gera SETTINGS_CHANGED (SYSTEM)
    const items = (await a.get("/api/staff/events")).json.items;
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((e: any) => e.scope !== "SYSTEM")).toBe(true);
    expect((await a.get("/api/staff/events?scope=SYSTEM")).status).toBe(403);
    await allow("10000002", "viewGlobalHistory");
    expect((await a.get("/api/staff/events?scope=SYSTEM")).status).toBe(200);
  });

  it("jogador não lê dado de outro por id; /me usa só a sessão", async () => {
    await openRecruitment();
    const a = await register("10000003");
    const b = await register("10000004");
    expect((await a.client.get(`/api/staff/players/${b.id}`)).status).toBe(403);
    expect((await a.client.get("/api/me")).json.uid).toBe("10000003");
    expect((await a.client.post("/api/me/evaluation/platform", { platform: "DISCORD", playerId: b.id })).status).toBe(
      400,
    );
  });

  it("rotas do bot exigem a chave de serviço (ausente/errada = 403)", async () => {
    const c = new Client();
    for (const path of ["/api/bot/config", "/api/bot/discord/jobs"]) {
      expect((await c.get(path)).status).toBe(403);
      expect((await c.call("GET", path, undefined, { headers: { authorization: "Bearer errada" } })).status).toBe(403);
      expect(
        (await c.call("GET", path, undefined, { headers: { authorization: "Bearer chave-do-bot-de-teste" } })).status,
      ).toBe(200);
    }
  });
});
