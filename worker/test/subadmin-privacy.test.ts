import { describe, expect, it } from "vitest";
import { SUBADMIN_PERMISSIONS } from "../../shared/constants";
import {
  login,
  makeAdmin,
  makeDivision,
  makeSubadmin,
  one,
  register,
  rows,
  setupFounder,
  sql,
  type Client,
} from "./helpers";

/**
 * Garantias de privacidade do Subadmin (líder de divisão):
 *  - isolamento por divisão em TODAS as rotas de pessoa (lista, detalhe, ações, histórico, avisos);
 *  - IDOR: conhecer o id de alguém de outra divisão (ou sem divisão, ou da equipe) nunca abre nada;
 *  - dados pessoais (nome, idade, Discord, WhatsApp) só aparecem se o Fundador autorizou, e o ID do Discord NUNCA aparece;
 *  - o que ele não pode ver não muda o banco quando ele tenta mexer.
 */

const DISCORD_ID_A = "111222333444555666";
const DISCORD_ID_B = "777888999000111222";

async function activate(uid: string, divisionId: number | null) {
  await sql(
    `UPDATE players SET member_status='ACTIVE', application_status='APPROVED', integration_status='CONFIRMED',
       member_since=strftime('%s','now')*1000, division_id=? WHERE uid=?`,
    divisionId,
    uid,
  );
}

async function world() {
  const f = await setupFounder();
  const dA = await makeDivision("Alfa", 30, 0);
  const dB = await makeDivision("Beta", 30, 0);
  // membros: A, B, sem divisão
  const mA = await register("30000001", { comm: "BOTH", age: 31 });
  const mB = await register("30000002", { comm: "BOTH", age: 32 });
  const mN = await register("30000003", { comm: "BOTH", age: 33 });
  await activate("30000001", dA);
  await activate("30000002", dB);
  await activate("30000003", null);
  await sql(
    "UPDATE players SET discord_user_id = ?, discord_sync_status = 'SYNCED' WHERE uid = '30000001'",
    DISCORD_ID_A,
  );
  await sql(
    "UPDATE players SET discord_user_id = ?, discord_sync_status = 'SYNCED' WHERE uid = '30000002'",
    DISCORD_ID_B,
  );
  // equipe: Administrador (sem divisão) e o Subadmin (líder de A com TODOS os grants; de B sem nenhum)
  const adm = await register("30000004");
  await makeAdmin("30000004");
  const s = await register("30000005");
  await makeSubadmin("30000005", dA, ...SUBADMIN_PERMISSIONS);
  await makeSubadmin("30000005", dB); // lidera B sem grants: não pode nada lá
  // movimentos reais geram eventos de histórico em cada divisão (feitos pelo Fundador)
  await sql("UPDATE players SET division_id = NULL WHERE uid IN ('30000001','30000002')");
  expect((await f.client.post("/api/manage/divisions/move", { toDivisionId: dA, playerIds: [mA.id] })).status).toBe(
    200,
  );
  expect((await f.client.post("/api/manage/divisions/move", { toDivisionId: dB, playerIds: [mB.id] })).status).toBe(
    200,
  );
  const sc = await login("30000005");
  return { f, dA, dB, mA, mB, mN, adm, s, sc };
}

const dump = (v: unknown) => JSON.stringify(v);

describe("Subadmin: isolamento por divisão", () => {
  it("a lista de membros traz só a divisão dele; busca por nick/UID/código de outra divisão não acha nada", async () => {
    const w = await world();
    const list = (await w.sc.get("/api/manage/members")).json;
    expect(list.items.map((i: any) => i.uid).sort()).toEqual(["30000001"]);
    for (const q of ["nick30000002", "30000002", w.mB.code, "30000003", w.mN.code]) {
      const r = await w.sc.get(`/api/manage/members?q=${encodeURIComponent(q)}`);
      expect(r.status).toBe(200);
      expect(r.json.items, q).toHaveLength(0);
    }
    // filtros que tentam ampliar o escopo continuam dentro dele
    expect((await w.sc.get("/api/manage/members?noDivision=true")).json.items).toHaveLength(0);
    expect((await w.sc.get("/api/manage/members?status=INACTIVE")).json.items).toHaveLength(0);
    expect((await w.sc.get("/api/manage/members?limit=50&before=999999")).json.items.map((i: any) => i.uid)).toEqual([
      "30000001",
    ]);
  });

  it("a lista de divisões mostra só a(s) divisão(ões) em que ele tem poder (a de Beta, sem grants, não aparece)", async () => {
    const w = await world();
    const res = (await w.sc.get("/api/manage/divisions")).json;
    expect(res.divisions.map((d: any) => d.name)).toEqual(["Alfa"]);
    expect(dump(res)).not.toContain("Beta");
    // permissões concedidas aos líderes só o Fundador enxerga
    expect(dump(res)).not.toMatch(/"permissions"/);
    const asFounder = (await w.f.client.get("/api/manage/divisions")).json;
    expect(asFounder.divisions.map((d: any) => d.name).sort()).toEqual(["Alfa", "Beta"]);
  });

  it("IDOR: detalhe de pessoa de outra divisão, sem divisão, da equipe, do Fundador ou inexistente = 403 (nunca 200 nem 404)", async () => {
    const w = await world();
    expect((await w.sc.get(`/api/staff/players/${w.mA.id}`)).status).toBe(200); // a própria divisão
    for (const id of [w.mB.id, w.mN.id, w.adm.id, w.f.id, w.s.id, 99999]) {
      const r = await w.sc.get(`/api/staff/players/${id}`);
      expect(r.status, `id ${id}`).toBe(403);
      expect(dump(r.json)).not.toMatch(/30000\d{3}|nick3000/);
    }
  });

  it("IDOR em ações: status, flags, integração, transferência e pedido de banimento fora da divisão = 403 e o banco não muda", async () => {
    const w = await world();
    const probes: Array<[string, string, unknown?]> = [];
    for (const id of [w.mB.id, w.mN.id]) {
      probes.push(["PATCH", `/api/manage/members/${id}`, { status: "INACTIVE" }]);
      probes.push(["PUT", `/api/manage/members/${id}/flags`, { inGameClan: true }]);
      probes.push(["POST", `/api/manage/players/${id}/integration`, {}]);
      probes.push(["POST", `/api/manage/members/${id}/transfer-request`, { toDivisionId: w.dA }]);
      probes.push(["POST", `/api/manage/members/${id}/ban-request`, { reason: "motivo de teste válido" }]);
    }
    const tables = [
      "players",
      "events",
      "ban_requests",
      "notifications",
      "division_waitlist",
      "discord_outbox",
      "outbox",
    ];
    const snap = async () => Promise.all(tables.map((t) => rows(`SELECT * FROM ${t} ORDER BY rowid`)));
    const before = await snap();
    for (const [m, url, body] of probes) {
      const r = await w.sc.call(m as "GET", url, body);
      expect(r.status, `${m} ${url}`).toBe(403);
    }
    expect(await snap()).toEqual(before);
  });

  it("mesmo na divisão dele, não mexe em Administrador nem no Fundador (cargo/status/banimento)", async () => {
    const w = await world();
    // o Administrador e o Fundador "moram" na divisão Alfa só para este teste
    await sql("UPDATE players SET division_id = ? WHERE id IN (?, ?)", w.dA, w.adm.id, w.f.id);
    for (const id of [w.adm.id, w.f.id]) {
      expect((await w.sc.patch(`/api/manage/members/${id}`, { status: "INACTIVE" })).status, `status ${id}`).toBe(403);
      expect(
        (await w.sc.post(`/api/manage/members/${id}/ban-request`, { reason: "motivo de teste válido" })).status,
        `ban ${id}`,
      ).toBe(403);
      expect((await w.sc.patch(`/api/manage/members/${id}`, { admin: false })).status, `cargo ${id}`).toBe(403);
    }
    expect(await one("SELECT role, member_status FROM players WHERE id = ?", w.adm.id)).toMatchObject({
      role: "ADMIN",
      member_status: "ACTIVE",
    });
  });

  it("histórico: o da própria divisão abre; o de outra divisão (ou de uma sem grant) dá 403; rotas globais dão 403", async () => {
    const w = await world();
    const own = await w.sc.get(`/api/manage/divisions/${w.dA}/events`);
    expect(own.status).toBe(200);
    expect(own.json.items.length).toBeGreaterThan(0);
    expect((await w.sc.get(`/api/manage/divisions/${w.dB}/events`)).status).toBe(403); // tem cargo em Beta, mas sem grant
    expect((await w.sc.get("/api/manage/divisions/99999/events")).status).toBe(403);
    for (const url of ["/api/staff/events", "/api/staff/summary", "/api/staff/players", "/api/staff/evaluation"])
      expect((await w.sc.get(url)).status, url).toBe(403);
    // só movimentação da divisão dele: nada de outra divisão nem eventos de sistema (configuração, permissões)
    const types = own.json.items.map((e: any) => e.type);
    expect(types).toContain("DIVISION_ALLOCATED");
    expect(own.json.items.every((e: any) => e.scope !== "SYSTEM")).toBe(true);
    expect(dump(own.json)).not.toContain("30000002");
    expect(dump(own.json)).not.toContain("Beta");
  });

  it("avisos: só os endereçados a ele; não resolve aviso de outra divisão nem de outra pessoa", async () => {
    const w = await world();
    // o Fundador pede o banimento de alguém de Beta e de Alfa: o Subadmin de Alfa só recebe/vê o que é dele
    await w.f.client.post(`/api/manage/members/${w.mB.id}/ban-request`, { reason: "motivo de teste válido" });
    const mine = (await w.sc.get("/api/notifications?tab=PENDING")).json;
    expect(dump(mine)).not.toMatch(/30000002|nick30000002|Beta/);
    const foreign = await rows<{ id: number }>("SELECT id FROM notifications");
    expect(foreign.length).toBeGreaterThan(0);
    for (const n of foreign) {
      const r = await w.sc.post(`/api/notifications/${n.id}/resolve`, {});
      expect([403, 404], `aviso ${n.id}`).toContain(r.status);
    }
    expect(
      await rows(
        "SELECT notification_id FROM notification_recipients WHERE resolved_at IS NOT NULL AND recipient_player_id = ?",
        w.s.id,
      ),
    ).toHaveLength(0);
  });

  it("pedidos de banimento: ele só enxerga os que ele mesmo abriu", async () => {
    const w = await world();
    await w.f.client.post(`/api/manage/members/${w.mB.id}/ban-request`, { reason: "motivo de teste válido" });
    expect((await w.sc.get("/api/manage/ban-requests?status=ALL")).json).toHaveLength(0);
    expect(
      (await w.sc.post(`/api/manage/members/${w.mA.id}/ban-request`, { reason: "motivo de teste válido" })).status,
    ).toBe(201);
    const list = (await w.sc.get("/api/manage/ban-requests?status=ALL")).json;
    expect(list).toHaveLength(1);
    expect(list[0].target.id).toBe(w.mA.id);
    // revisar/aprovar nunca é com ele
    expect((await w.sc.post(`/api/manage/ban-requests/${list[0].id}/review`, { decision: "APPROVE" })).status).toBe(
      403,
    );
    expect((await one("SELECT member_status FROM players WHERE id = ?", w.mA.id)).member_status).toBe("ACTIVE");
  });
});

describe("Subadmin: dados pessoais e Discord ID", () => {
  const PERSONAL = ["name", "age", "discordDisplay", "discordUsername", "whatsappName", "whatsappNumber"] as const;

  it("por padrão o detalhe esconde TODOS os campos pessoais (null + hiddenFields) e nunca traz o ID do Discord", async () => {
    const w = await world();
    const r = await w.sc.get(`/api/staff/players/${w.mA.id}`);
    expect(r.status).toBe(200);
    for (const k of PERSONAL) expect(r.json[k], k).toBeNull();
    expect([...r.json.hiddenFields].sort()).toEqual(["age", "discord", "name", "whatsapp"]);
    expect(r.json.discord).toEqual({ linked: true, syncStatus: "SYNCED" });
    // nada disso pode vazar em lugar nenhum do corpo
    const body = dump(r.json);
    expect(body).not.toContain(DISCORD_ID_A);
    expect(body).not.toMatch(/Nome 30000001|user30000001|disp30000001|Zap 30000001|91234|"age":31/);
    expect(body).not.toMatch(/discordUserId|discord_user_id|authHash|auth_hash|authSalt/i);
  });

  it("o que o Fundador libera vale por campo; o ID do Discord segue oculto mesmo com tudo liberado", async () => {
    const w = await world();
    expect((await w.f.client.put("/api/founder/admin-fields", { fields: ["age"] })).status).toBe(200);
    const r1 = (await w.sc.get(`/api/staff/players/${w.mA.id}`)).json;
    expect(r1.age).toBe(31);
    for (const k of ["name", "discordDisplay", "discordUsername", "whatsappName", "whatsappNumber"])
      expect(r1[k], k).toBeNull();
    expect(
      (await w.f.client.put("/api/founder/admin-fields", { fields: ["name", "age", "discord", "whatsapp"] })).status,
    ).toBe(200);
    const r2 = await w.sc.get(`/api/staff/players/${w.mA.id}`);
    expect(r2.json.hiddenFields).toEqual([]);
    expect(r2.json.discordUsername).toBe("user30000001");
    expect(dump(r2.json)).not.toContain(DISCORD_ID_A);
    expect(dump(r2.json)).not.toContain(DISCORD_ID_B);
    // a própria divisão do Subadmin: a pessoa de outra continua inacessível, com campos liberados ou não
    expect((await w.sc.get(`/api/staff/players/${w.mB.id}`)).status).toBe(403);
  });

  it("a busca da lista não vaza campo oculto: procurar pelo nome/Discord/WhatsApp (ocultos) não encontra ninguém", async () => {
    const w = await world();
    for (const q of ["Nome 30000001", "user30000001", "disp30000001", "Zap 30000001", "(11) 91234"]) {
      const r = await w.sc.get(`/api/staff/players?q=${encodeURIComponent(q)}`);
      // o Subadmin não tem esta rota (403); e na lista de membros a busca só olha nick/UID/código
      expect(r.status).toBe(403);
      const m = await w.sc.get(`/api/manage/members?q=${encodeURIComponent(q)}`);
      expect(m.json.items, q).toHaveLength(0);
    }
  });

  it("nenhuma rota acessível ao Subadmin devolve o ID do Discord, hash ou salt de ninguém (nem para o Fundador)", async () => {
    const w = await world();
    const reads = [
      "/api/me",
      "/api/session",
      "/api/manage/members",
      "/api/manage/divisions",
      `/api/manage/divisions/${w.dA}/events`,
      `/api/staff/players/${w.mA.id}`,
      "/api/manage/ban-requests?status=ALL",
      "/api/notifications?tab=PENDING",
      "/api/notifications?tab=READ",
      "/api/notifications?tab=RESOLVED",
    ];
    await w.f.client.put("/api/founder/admin-fields", { fields: ["name", "age", "discord", "whatsapp"] });
    const check = async (c: Client, who: string) => {
      for (const url of reads) {
        const r = await c.get(url);
        const body = dump(r.json);
        expect(body, `${who} ${url}`).not.toContain(DISCORD_ID_A);
        expect(body, `${who} ${url}`).not.toContain(DISCORD_ID_B);
        expect(body, `${who} ${url}`).not.toMatch(/discordUserId|discord_user_id|auth_?hash|auth_?salt/i);
      }
    };
    await check(w.sc, "subadmin");
    await check(w.f.client, "fundador");
    await check((await login("30000004")) as Client, "admin");
  });

  it("o jogador comum também não enxerga o Discord ID dele em /api/me (só se está vinculado)", async () => {
    await world();
    const me = await (await login("30000001")).get("/api/me");
    expect(me.status).toBe(200);
    expect(dump(me.json)).not.toContain(DISCORD_ID_A);
  });
});

describe("Subadmin: poder some quando o cargo é retirado", () => {
  it("removido da divisão: perde detalhe, lista, histórico e ações na mesma hora (sem reiniciar a sessão)", async () => {
    const w = await world();
    expect((await w.sc.get(`/api/staff/players/${w.mA.id}`)).status).toBe(200);
    expect((await w.f.client.del(`/api/founder/divisions/${w.dA}/leaders/${w.s.id}`)).status).toBe(200);
    expect((await w.sc.get(`/api/staff/players/${w.mA.id}`)).status).toBe(403);
    expect((await w.sc.get(`/api/manage/divisions/${w.dA}/events`)).status).toBe(403);
    expect((await w.sc.get("/api/manage/members")).status).toBe(403);
    expect((await w.sc.patch(`/api/manage/members/${w.mA.id}`, { status: "INACTIVE" })).status).toBe(403);
    expect((await one("SELECT member_status FROM players WHERE id = ?", w.mA.id)).member_status).toBe("ACTIVE");
  });
});
