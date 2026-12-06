import { describe, expect, it } from "vitest";
import { SUBADMIN_PERMISSIONS } from "../../shared/constants";
import { allow, login, makeAdmin, makeDivision, makeSubadmin, one, register, rows, setupFounder, sql } from "./helpers";

/**
 * Desativar divisão OCUPADA exige a autorização explícita do Fundador:
 *  - Administrador sem `manageDivisionActivation` (e Subadmin): 403, sempre, antes de qualquer outra regra (sem revelar o estado);
 *  - Administrador COM a permissão: pode ativar/desativar divisão vazia, mas a ocupada dá 409 (só o fluxo do Fundador, com redistribuição);
 *  - Fundador: PATCH direto em divisão ocupada também dá 409 (nada muda); o caminho é /founder/divisions/:id/deactivate.
 */

async function seat(uid: string, divisionId: number | null) {
  await register(uid);
  await sql(
    `UPDATE players SET member_status='ACTIVE', application_status='APPROVED', integration_status='CONFIRMED',
       member_since=strftime('%s','now')*1000, division_id=? WHERE uid=?`,
    divisionId,
    uid,
  );
}

const TABLES = ["players", "divisions", "events", "division_subadmins", "notifications", "discord_outbox"];
const snap = async () => Promise.all(TABLES.map((t) => rows(`SELECT * FROM ${t} ORDER BY rowid`)));

async function world() {
  const f = await setupFounder();
  const full = await makeDivision("Cheia", 5, 0);
  const empty = await makeDivision("Vazia", 5, 0);
  await seat("40000001", full);
  await seat("40000002", full);
  await register("40000003");
  await makeAdmin("40000003"); // Administrador SEM nenhuma permissão
  await register("40000004");
  await makeAdmin("40000004");
  await allow("40000004", "manageDivisionActivation"); // Administrador COM a permissão
  await register("40000005");
  await makeSubadmin("40000005", full, ...SUBADMIN_PERMISSIONS);
  return {
    f,
    full,
    empty,
    noPerm: await login("40000003"),
    withPerm: await login("40000004"),
    sub: await login("40000005"),
  };
}

describe("desativação de divisão: autorização do Fundador", () => {
  it("Administrador sem a permissão e Subadmin: 403 na ocupada e na vazia, e o banco não muda", async () => {
    const w = await world();
    const before = await snap();
    for (const c of [w.noPerm, w.sub]) {
      for (const id of [w.full, w.empty]) {
        const r = await c.patch(`/api/manage/divisions/${id}`, { active: false });
        expect(r.status, `divisão ${id}`).toBe(403);
        expect(r.json.error.code).toBe("FORBIDDEN");
      }
    }
    expect(await snap()).toEqual(before);
  });

  it("Administrador COM a permissão: divisão vazia desativa/reativa (200); ocupada dá 409 e nada muda", async () => {
    const w = await world();
    const r1 = await w.withPerm.patch(`/api/manage/divisions/${w.empty}`, { active: false });
    expect(r1.status).toBe(200);
    expect(r1.json.active).toBe(false);
    expect((await w.withPerm.patch(`/api/manage/divisions/${w.empty}`, { active: true })).status).toBe(200);

    const before = await snap();
    const r2 = await w.withPerm.patch(`/api/manage/divisions/${w.full}`, { active: false });
    expect(r2.status).toBe(409);
    expect(r2.json.error.code).toBe("CONFLICT");
    expect(r2.json.error.message).toMatch(/Fundador/);
    expect(await snap()).toEqual(before);
    expect((await one("SELECT active FROM divisions WHERE id = ?", w.full)).active).toBe(1);
  });

  it("Fundador: PATCH direto em divisão ocupada também é 409 (sem redistribuir não desativa) e nada muda", async () => {
    const w = await world();
    const before = await snap();
    const r = await w.f.client.patch(`/api/manage/divisions/${w.full}`, { active: false });
    expect(r.status).toBe(409);
    expect(await snap()).toEqual(before);
    // vazia: o Fundador desativa normalmente
    expect((await w.f.client.patch(`/api/manage/divisions/${w.empty}`, { active: false })).status).toBe(200);
  });

  it("só o Fundador usa a desativação com redistribuição (Administrador com a permissão = 403 na prévia e na ação)", async () => {
    const w = await world();
    const before = await snap();
    expect((await w.withPerm.get(`/api/founder/divisions/${w.full}/deactivation`)).status).toBe(403);
    expect((await w.withPerm.post(`/api/founder/divisions/${w.full}/deactivate`, { mode: "MANUAL" })).status).toBe(403);
    expect((await w.withPerm.post(`/api/founder/divisions/${w.full}/deactivate`, { mode: "AUTO" })).status).toBe(403);
    expect(await snap()).toEqual(before);
  });

  it("Fundador, modo AUTO sem vagas nas outras divisões: recusa tudo-ou-nada (409) e ninguém é movido", async () => {
    const w = await world();
    // a única outra divisão não aceita distribuição automática: não há para onde mandar os 2 integrantes
    const before = await snap();
    const r = await w.f.client.post(`/api/founder/divisions/${w.full}/deactivate`, { mode: "AUTO" });
    expect(r.status).toBe(409);
    expect(r.json.error.code).toBe("CAPACITY_EXCEEDED");
    expect(await snap()).toEqual(before);
  });

  it("Fundador, modo AUTO com vagas: move todos, encerra a liderança, desativa e registra os eventos (nada apagado)", async () => {
    const w = await world();
    await sql("UPDATE divisions SET auto_allocation_enabled = 1 WHERE id = ?", w.empty);
    const eventsBefore = (await rows("SELECT id FROM events")).length;
    const r = await w.f.client.post(`/api/founder/divisions/${w.full}/deactivate`, { mode: "AUTO" });
    expect(r.status).toBe(200);
    expect(r.json.moved).toBe(2);
    expect(await rows("SELECT id FROM players WHERE division_id = ?", w.full)).toHaveLength(0);
    expect(await rows("SELECT id FROM players WHERE division_id = ?", w.empty)).toHaveLength(2);
    const d = await one("SELECT active, auto_allocation_enabled FROM divisions WHERE id = ?", w.full);
    expect(d).toMatchObject({ active: 0, auto_allocation_enabled: 0 });
    const leader = await one("SELECT active, removed_at FROM division_subadmins WHERE division_id = ?", w.full);
    expect(leader.active).toBe(0);
    expect(leader.removed_at).not.toBeNull();
    const types = (await rows<{ type: string }>("SELECT type FROM events WHERE id > ?", 0)).map((e) => e.type);
    expect(types).toContain("DIVISION_DEACTIVATED");
    expect((await rows("SELECT id FROM events")).length).toBeGreaterThan(eventsBefore); // só cresce
  });

  it("Fundador, modo MANUAL: integrantes ficam sem divisão (continuam membros) e o histórico fica", async () => {
    const w = await world();
    const r = await w.f.client.post(`/api/founder/divisions/${w.full}/deactivate`, { mode: "MANUAL" });
    expect(r.status).toBe(200);
    const ms = await rows<{ division_id: number | null; member_status: string }>(
      "SELECT division_id, member_status FROM players WHERE uid IN ('40000001','40000002')",
    );
    expect(ms.every((m) => m.division_id === null && m.member_status === "ACTIVE")).toBe(true);
    // já inativa: repetir a ação é recusado (não duplica eventos)
    const again = await w.f.client.post(`/api/founder/divisions/${w.full}/deactivate`, { mode: "MANUAL" });
    expect(again.status).toBe(409);
    // reativar depois é permitido a quem tem a permissão
    expect((await w.withPerm.patch(`/api/manage/divisions/${w.full}`, { active: true })).status).toBe(200);
  });
});
