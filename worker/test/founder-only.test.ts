import { describe, expect, it } from "vitest";
import { SUBADMIN_PERMISSIONS } from "../../shared/constants";
import {
  login,
  makeAdmin,
  makeDivision,
  makeFullAdmin,
  makeSubadmin,
  one,
  register,
  rows,
  setupFounder,
  sql,
  type Client,
} from "./helpers";

/**
 * Garantia: as 23 operações abaixo são EXCLUSIVAS do Fundador. Administrador com TODAS as permissões e Subadmin com
 * TODOS os grants (e jogador comum) recebem 403 e o banco fica byte a byte igual. O Fundador chega à regra de negócio
 * (nunca 401/403 por cargo). Nenhuma regra de negócio é alterada aqui: o teste só observa.
 */

interface Ctx {
  div: number; // divisão da pessoa líder e do membro-alvo
  member: number; // membro ACTIVE da divisão
  adminB: number; // outro Administrador (alvo de situação e de banimento)
  adminA: number; // Administrador completo (quem tenta)
  banReq: number; // pedido de banimento pendente contra um Administrador
}
type Op = {
  name: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: (c: Ctx) => string;
  body?: (c: Ctx) => unknown;
};

const OPS: Op[] = [
  { name: "ler configurações do Fundador", method: "GET", path: () => "/api/founder/settings" },
  {
    name: "alterar configurações do Fundador",
    method: "PATCH",
    path: () => "/api/founder/settings",
    body: () => ({ autoAllocationEnabled: true }),
  },
  { name: "ler permissões", method: "GET", path: () => "/api/founder/permissions" },
  {
    name: "padrão global de permissão",
    method: "PUT",
    path: () => "/api/founder/permissions/defaults",
    body: () => ({ permission: "viewMembers", enabled: true }),
  },
  {
    name: "exceção de permissão de Administrador",
    method: "PUT",
    path: (c) => `/api/founder/permissions/admins/${c.adminB}`,
    body: () => ({ permission: "viewMembers", choice: "ALLOW" }),
  },
  {
    name: "grant de Subadmin",
    method: "PUT",
    path: () => "/api/founder/permissions/subadmins/1",
    body: () => ({ permission: "viewOwnDivisionHistory", enabled: true }),
  },
  {
    name: "campos pessoais visíveis ao Administrador",
    method: "PUT",
    path: () => "/api/founder/admin-fields",
    body: () => ({ fields: ["age"] }),
  },
  {
    name: "desvincular Discord de outra pessoa",
    method: "POST",
    path: (c) => `/api/founder/players/${c.member}/discord/unlink`,
  },
  {
    name: "criar divisão",
    method: "POST",
    path: () => "/api/manage/divisions",
    body: () => ({ name: "Nova Div", capacity: 10 }),
  },
  { name: "excluir divisão", method: "DELETE", path: (c) => `/api/manage/divisions/${c.div}` },
  {
    name: "designar líder",
    method: "POST",
    path: (c) => `/api/founder/divisions/${c.div}/leaders`,
    body: (c) => ({ playerId: c.member }),
  },
  { name: "remover líder", method: "DELETE", path: (c) => `/api/founder/divisions/${c.div}/leaders/${c.member}` },
  {
    name: "registrar liderança (até 2)",
    method: "PUT",
    path: (c) => `/api/founder/divisions/${c.div}/leadership`,
    body: (c) => ({ playerIds: [c.member] }),
  },
  {
    name: "rearmar revisão de liderança",
    method: "POST",
    path: (c) => `/api/founder/divisions/${c.div}/leadership/rearm`,
  },
  { name: "prévia de desativação", method: "GET", path: (c) => `/api/founder/divisions/${c.div}/deactivation` },
  {
    name: "desativar divisão com redistribuição",
    method: "POST",
    path: (c) => `/api/founder/divisions/${c.div}/deactivate`,
    body: () => ({ mode: "MANUAL" }),
  },
  {
    name: "dar cargo de Administrador",
    method: "PATCH",
    path: (c) => `/api/manage/members/${c.member}`,
    body: () => ({ admin: true }),
  },
  {
    name: "tirar cargo de Administrador",
    method: "PATCH",
    path: (c) => `/api/manage/members/${c.adminB}`,
    body: () => ({ admin: false }),
  },
  {
    name: "renomear divisão",
    method: "PATCH",
    path: (c) => `/api/manage/divisions/${c.div}`,
    body: () => ({ name: "Outro Nome" }),
  },
  {
    name: "distribuição automática da divisão",
    method: "PATCH",
    path: (c) => `/api/manage/divisions/${c.div}`,
    body: () => ({ autoAllocationEnabled: false }),
  },
  {
    name: "ordem do rodízio da divisão",
    method: "PATCH",
    path: (c) => `/api/manage/divisions/${c.div}`,
    body: () => ({ autoAllocationOrder: 7 }),
  },
  {
    name: "alterar situação de um Administrador",
    method: "PATCH",
    path: (c) => `/api/manage/members/${c.adminB}`,
    body: () => ({ status: "INACTIVE" }),
  },
  {
    name: "aprovar banimento de um Administrador",
    method: "POST",
    path: (c) => `/api/manage/ban-requests/${c.banReq}/review`,
    body: () => ({ decision: "APPROVE" }),
  },
];

/** Foto de TODAS as tabelas de dados (menos sessões e limitador de taxa, que mudam a cada pedido por desenho). */
async function snapshot(): Promise<Record<string, unknown[]>> {
  const tables = await rows<{ name: string }>(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name <> 'd1_migrations'
       AND name NOT IN ('sessions', 'throttle') ORDER BY name`,
  );
  const out: Record<string, unknown[]> = {};
  for (const t of tables) out[t.name] = await rows(`SELECT * FROM "${t.name}" ORDER BY rowid`);
  return out;
}

async function setup() {
  const f = await setupFounder();
  const div = await makeDivision("Alfa", 30, 0);
  await makeDivision("Beta", 30, 0);
  const member = await register("20000001");
  await sql(
    "UPDATE players SET member_status='ACTIVE', application_status='APPROVED', integration_status='CONFIRMED', member_since=1, division_id=? WHERE uid='20000001'",
    div,
  );
  const a = await register("20000002");
  await makeFullAdmin("20000002");
  const b = await register("20000003");
  await makeAdmin("20000003");
  const s = await register("20000004");
  await makeSubadmin("20000004", div, ...SUBADMIN_PERMISSIONS);
  const plain = await register("20000005");
  await sql(
    "INSERT INTO ban_requests (target_player_id, requested_by, division_id, reason, created_at) VALUES (?, ?, NULL, 'motivo de teste', 1)",
    b.id,
    f.id,
  );
  const banReq = (await one<{ id: number }>("SELECT id FROM ban_requests")).id;
  const ctx: Ctx = { div, member: member.id, adminB: b.id, adminA: a.id, banReq };
  return { f, ctx, clients: { admin: await login("20000002"), sub: await login("20000004"), plain: plain.client }, s };
}

async function call(c: Client, op: Op, ctx: Ctx) {
  return c.call(op.method, op.path(ctx), op.body?.(ctx));
}

describe("Fundador: as 23 operações exclusivas", () => {
  it("o catálogo tem exatamente 23 operações distintas", () => {
    expect(OPS).toHaveLength(23);
    expect(new Set(OPS.map((o) => o.name)).size).toBe(23);
  });

  for (const who of ["admin", "sub", "plain"] as const) {
    const label = {
      admin: "Administrador com TODAS as permissões",
      sub: "Subadmin com TODOS os grants da própria divisão",
      plain: "jogador comum",
    }[who];
    it(`${label}: 403 nas 23 e o banco não muda em nada`, async () => {
      const { ctx, clients } = await setup();
      const client = clients[who];
      for (const op of OPS) {
        const before = await snapshot();
        const res = await call(client, op, ctx);
        expect(res.status, `${op.method} ${op.path(ctx)} (${op.name})`).toBe(403);
        expect(res.json?.error?.code, op.name).toBe("FORBIDDEN");
        expect(await snapshot(), `banco alterado por: ${op.name}`).toEqual(before);
      }
    });
  }

  it("visitante (sem sessão): 401 nas 23 e o banco não muda", async () => {
    const { ctx } = await setup();
    const { Client: C } = await import("./helpers");
    const anon = new C("203.0.113.99");
    const before = await snapshot();
    for (const op of OPS) expect((await call(anon, op, ctx)).status, op.name).toBe(401);
    expect(await snapshot()).toEqual(before);
  });

  it("Administrador continua 403 com TODAS as permissões ligadas como padrão global (sem exceções individuais)", async () => {
    // garante que nenhuma permissão de Administrador (inclusive as críticas) abre uma rota do Fundador
    const { ctx, clients } = await setup();
    await sql("DELETE FROM admin_permission_overrides");
    await sql("UPDATE admin_permission_defaults SET enabled = 1");
    for (const op of OPS) expect((await call(clients.admin, op, ctx)).status, op.name).toBe(403);
  });

  it("o Fundador NÃO é barrado pelo cargo: chega à regra de negócio (nunca 401/403 de permissão)", async () => {
    const { f, ctx } = await setup();
    // alvos que só existem para o 403 (liderança já designada etc.) podem dar 409/400 por regra; o que importa é não ser barrado
    const allowed = new Set([200, 201, 400, 404, 409]);
    const seen: Record<string, number> = {};
    for (const op of OPS) {
      const res = await call(f.client, op, ctx);
      seen[op.name] = res.status;
      expect(allowed.has(res.status), `${op.name} -> ${res.status} ${JSON.stringify(res.json)}`).toBe(true);
    }
    // e as que não dependem de estado anterior de fato funcionam
    expect(seen["ler configurações do Fundador"]).toBe(200);
    expect(seen["criar divisão"]).toBe(201);
    expect(seen["ler permissões"]).toBe(200);
  });
});
