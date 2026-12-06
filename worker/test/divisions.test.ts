import { describe, expect, it } from "vitest";
import { one, register, rows, setupFounder, sql } from "./helpers";

async function members(count: number, start = 50000000) {
  const list = [];
  for (let i = 0; i < count; i++) {
    const p = await register(String(start + i));
    list.push(p);
  }
  await sql(`UPDATE players SET member_status='ACTIVE' WHERE id IN (${list.map((p) => p.id).join(",")})`);
  return list;
}

/** Banimento só existe por pedido + revisão (o Fundador pode abrir e decidir). */
async function banViaRequest(
  f: {
    client: {
      post: (u: string, b?: unknown) => Promise<{ status: number; json: any }>;
      get: (u: string) => Promise<{ json: any }>;
    };
  },
  id: number,
) {
  expect(
    (await f.client.post(`/api/manage/members/${id}/ban-request`, { reason: "motivo de teste válido" })).status,
  ).toBe(201);
  const pending = (await f.client.get("/api/manage/ban-requests")).json as Array<{
    id: number;
    target: { id: number };
  }>;
  const req = pending.find((r) => r.target.id === id)!;
  expect((await f.client.post(`/api/manage/ban-requests/${req.id}/review`, { decision: "APPROVE" })).status).toBe(200);
}

describe("divisões", () => {
  it("cria, valida nome único (sem diferenciar maiúsculas) e capacidade 1–100 (padrão 30)", async () => {
    const f = await setupFounder();
    const d = await f.client.post("/api/manage/divisions", { name: "Alfa" });
    expect(d.status).toBe(201);
    expect(d.json).toMatchObject({ name: "Alfa", capacity: 30, active: true, occupied: 0, free: 30 });
    const dup = await f.client.post("/api/manage/divisions", { name: "ALFA", capacity: 5 });
    expect(dup.status).toBe(409);
    expect(dup.json.error.code).toBe("CONFLICT");
    expect((await f.client.post("/api/manage/divisions", { name: "Beta", capacity: 0 })).status).toBe(400);
    expect((await f.client.post("/api/manage/divisions", { name: "Beta", capacity: 101 })).status).toBe(400);
    expect((await f.client.post("/api/manage/divisions", { name: "B", capacity: 5 })).status).toBe(400);
    expect((await f.client.post("/api/manage/divisions", { name: "Beta", capacity: 5, extra: 1 })).status).toBe(400);
  });

  it("renomear, ativar/desativar e capacidade nunca abaixo do número de integrantes", async () => {
    const f = await setupFounder();
    const [a, b, c] = await members(3);
    const d = (await f.client.post("/api/manage/divisions", { name: "Alfa", capacity: 5 })).json;
    await f.client.post("/api/manage/divisions/move", { toDivisionId: d.id, playerIds: [a!.id, b!.id, c!.id] });
    const low = await f.client.patch(`/api/manage/divisions/${d.id}`, { capacity: 2 });
    expect(low.status).toBe(409);
    expect((await f.client.patch(`/api/manage/divisions/${d.id}`, { capacity: 3 })).json).toMatchObject({
      capacity: 3,
      occupied: 3,
      free: 0,
    });
    expect((await f.client.patch(`/api/manage/divisions/${d.id}`, { name: "Alfa Prime" })).json.name).toBe(
      "Alfa Prime",
    );
    expect((await f.client.patch(`/api/manage/divisions/${d.id}`, {})).status).toBe(400);
    // v2: desativar uma divisão OCUPADA só pelo fluxo de redistribuição do Fundador (PATCH direto é recusado e nada muda).
    const refusedOff = await f.client.patch(`/api/manage/divisions/${d.id}`, { active: false });
    expect(refusedOff.status).toBe(409);
    expect((await f.client.get("/api/manage/divisions")).json.divisions[0]).toMatchObject({
      active: true,
      occupied: 3,
    });
    // Desativada (sem integrantes por baixo do pano, via banco): continua sem receber ninguém.
    await sql("UPDATE divisions SET active = 0 WHERE id = ?", d.id);
    const [x] = await members(1, 60000000);
    const blocked = await f.client.post("/api/manage/divisions/move", {
      toDivisionId: d.id,
      playerIds: [x!.id],
      preview: true,
    });
    expect(blocked.json).toMatchObject({ fits: false });
    expect(blocked.json.reason).toMatch(/desativada/);
    expect((await f.client.post("/api/manage/divisions/move", { toDivisionId: d.id, playerIds: [x!.id] })).status).toBe(
      409,
    );
    expect((await f.client.get("/api/manage/divisions")).json.divisions[0].occupied).toBe(3);
  });

  it("remover: só divisão vazia E sem histórico (quem já teve integrantes é desativada, não apagada)", async () => {
    const f = await setupFounder();
    const [a] = await members(1);
    const d = (await f.client.post("/api/manage/divisions", { name: "Alfa", capacity: 5 })).json;
    await f.client.post("/api/manage/divisions/move", { toDivisionId: d.id, playerIds: [a!.id] });
    expect((await f.client.del(`/api/manage/divisions/${d.id}`)).status).toBe(409); // tem integrante
    await f.client.post("/api/manage/divisions/move", { toDivisionId: null, playerIds: [a!.id] });
    const withHistory = await f.client.del(`/api/manage/divisions/${d.id}`);
    expect(withHistory.status).toBe(409); // vazia, mas a entrada ficou no histórico (imutável)
    expect(withHistory.json.error.message).toMatch(/histórico/);
    // divisão que nunca teve ninguém pode ser apagada
    const e = (await f.client.post("/api/manage/divisions", { name: "Beta", capacity: 5 })).json;
    expect((await f.client.del(`/api/manage/divisions/${e.id}`)).status).toBe(200);
    expect((await f.client.get("/api/manage/divisions")).json.divisions.map((x: any) => x.name)).toEqual(["Alfa"]);
    expect((await f.client.del(`/api/manage/divisions/${e.id}`)).status).toBe(404);
  });

  it("prévia não grava; transferência em grupo é tudo ou nada", async () => {
    const f = await setupFounder();
    const [a, b, c] = await members(3);
    const d1 = (await f.client.post("/api/manage/divisions", { name: "Alfa", capacity: 1 })).json;
    const d2 = (await f.client.post("/api/manage/divisions", { name: "Beta", capacity: 5 })).json;

    const preview = await f.client.post("/api/manage/divisions/move", {
      toDivisionId: d1.id,
      playerIds: [a!.id, b!.id],
      preview: true,
    });
    expect(preview.status).toBe(200);
    expect(preview.json).toMatchObject({ preview: true, fits: false, changing: 2 });
    expect(preview.json.reason).toMatch(/1 vaga livre/);
    expect((await one("SELECT count(*) AS n FROM players WHERE division_id IS NOT NULL")).n).toBe(0);
    expect((await rows("SELECT id FROM events WHERE type IN ('DIVISION_CHANGED','DIVISION_ALLOCATED')")).length).toBe(
      0,
    );

    const refused = await f.client.post("/api/manage/divisions/move", {
      toDivisionId: d1.id,
      playerIds: [a!.id, b!.id],
    });
    expect(refused.status).toBe(409);
    expect(refused.json.error.code).toBe("CAPACITY_EXCEEDED");
    expect((await one("SELECT count(*) AS n FROM players WHERE division_id IS NOT NULL")).n).toBe(0);

    // Cabe só um: move um.
    expect(
      (await f.client.post("/api/manage/divisions/move", { toDivisionId: d1.id, playerIds: [a!.id] })).status,
    ).toBe(200);
    // Transferir em grupo para outra divisão registra quem saiu de onde.
    const ok = await f.client.post("/api/manage/divisions/move", {
      toDivisionId: d2.id,
      playerIds: [a!.id, b!.id, c!.id],
    });
    expect(ok.status).toBe(200);
    expect(ok.json.moves.find((m: any) => m.playerId === a!.id).from).toMatchObject({ name: "Alfa" });
    // v2: a 1ª entrada numa divisão é DIVISION_ALLOCATED (conta para o gatilho de 15 entradas em 7 dias); a troca é DIVISION_CHANGED.
    const ev = await rows<{ type: string; detail: string }>(
      "SELECT type, detail FROM events WHERE type IN ('DIVISION_CHANGED','DIVISION_ALLOCATED') AND player_id = ? ORDER BY id",
      a!.id,
    );
    expect(ev.map((e) => [e.type, JSON.parse(e.detail)])).toEqual([
      ["DIVISION_ALLOCATED", { before: null, after: "Alfa" }],
      ["DIVISION_CHANGED", { before: "Alfa", after: "Beta" }],
    ]);
    // Quem já está no destino não conta nem gera evento.
    const again = await f.client.post("/api/manage/divisions/move", {
      toDivisionId: d2.id,
      playerIds: [a!.id],
      preview: true,
    });
    expect(again.json).toMatchObject({ changing: 0, fits: true });
    // Retirar de qualquer divisão.
    expect(
      (await f.client.post("/api/manage/divisions/move", { toDivisionId: null, playerIds: [a!.id, b!.id, c!.id] }))
        .status,
    ).toBe(200);
    expect((await one("SELECT count(*) AS n FROM players WHERE division_id IS NOT NULL")).n).toBe(0);
  });

  it("só membros ativos ou inativos têm divisão; repetidos e inexistentes são recusados", async () => {
    const f = await setupFounder();
    const [a] = await members(1);
    const cand = await register("70000001");
    const d = (await f.client.post("/api/manage/divisions", { name: "Alfa", capacity: 5 })).json;
    expect(
      (await f.client.post("/api/manage/divisions/move", { toDivisionId: d.id, playerIds: [cand.id] })).status,
    ).toBe(400);
    expect(
      (await f.client.post("/api/manage/divisions/move", { toDivisionId: d.id, playerIds: [a!.id, a!.id] })).status,
    ).toBe(400);
    expect((await f.client.post("/api/manage/divisions/move", { toDivisionId: d.id, playerIds: [999] })).status).toBe(
      404,
    );
    expect((await f.client.post("/api/manage/divisions/move", { toDivisionId: 999, playerIds: [a!.id] })).status).toBe(
      404,
    );
    expect((await f.client.post("/api/manage/divisions/move", { toDivisionId: d.id, playerIds: [] })).status).toBe(400);
    // Banir tira da divisão e a divisão volta a ter a vaga.
    await f.client.post("/api/manage/divisions/move", { toDivisionId: d.id, playerIds: [a!.id] });
    await banViaRequest(f, a!.id);
    expect((await f.client.get("/api/manage/divisions")).json.divisions[0]).toMatchObject({ occupied: 0, free: 5 });
  });

  it("membros: listagem filtra por situação e busca por nick, UID e código", async () => {
    const f = await setupFounder();
    const ms = await members(3, 80000000);
    await f.client.patch(`/api/manage/members/${ms[1]!.id}`, { status: "INACTIVE" });
    const all = (await f.client.get("/api/manage/members")).json;
    expect(all.items.length).toBe(4); // inclui o Fundador
    expect((await f.client.get("/api/manage/members?status=INACTIVE")).json.items.map((i: any) => i.uid)).toEqual([
      "80000001",
    ]);
    expect((await f.client.get("/api/manage/members?q=nick80000002")).json.items).toHaveLength(1);
    expect((await f.client.get(`/api/manage/members?q=${ms[0]!.code}`)).json.items[0].uid).toBe("80000000");
    expect((await f.client.get("/api/manage/members?q=800000")).json.items).toHaveLength(3);
    const page = (await f.client.get("/api/manage/members?limit=2")).json;
    expect(page.items).toHaveLength(2);
    expect(page.nextCursor).toBe(page.items[1].id);
    expect((await f.client.get(`/api/manage/members?limit=2&before=${page.nextCursor}`)).json.items).toHaveLength(2);
    // privacidade: nada de nome real, idade, ID/usuário do Discord ou telefone (a lista mostra só se há vínculo e o estado da sincronização)
    expect(JSON.stringify(all)).not.toMatch(/"name"|"age"|discordUserId|discordUsername|"phone"|"userId"/i);
  });
  it("criar, editar e remover divisão gravam SETTINGS_CHANGED (só quem vê o histórico global)", async () => {
    const f = await setupFounder();
    const d = (await f.client.post("/api/manage/divisions", { name: "Alfa", capacity: 5 })).json;
    await f.client.patch(`/api/manage/divisions/${d.id}`, { name: "Alfa Prime", capacity: 6, active: false });
    await f.client.patch(`/api/manage/divisions/${d.id}`, { capacity: 6 }); // nada mudou: sem evento
    const e = (await f.client.post("/api/manage/divisions", { name: "Beta", capacity: 5 })).json;
    expect((await f.client.del(`/api/manage/divisions/${e.id}`)).status).toBe(200); // nunca teve histórico: pode apagar
    // só SETTINGS_CHANGED (editada, desativada): configuração do Fundador não é "histórico" que impeça a exclusão
    expect((await f.client.del(`/api/manage/divisions/${d.id}`)).status).toBe(200);
    const ev = await rows<{ detail: string }>(
      "SELECT detail FROM events WHERE type = 'SETTINGS_CHANGED' AND detail LIKE '%division.%' ORDER BY id",
    );
    // nenhum registro foi apagado: todos os eventos de configuração continuam, mais um por exclusão
    expect(ev.map((x) => JSON.parse(x.detail).setting)).toEqual([
      "division.create",
      "division.name",
      "division.capacity",
      "division.active",
      "division.create",
      "division.delete",
      "division.delete",
    ]);
    expect(await rows("SELECT id FROM divisions")).toHaveLength(0);
  });

  it("excluir divisão vazia só com SETTINGS_CHANGED preserva os eventos e o id nunca é reaproveitado", async () => {
    const f = await setupFounder();
    const d = (await f.client.post("/api/manage/divisions", { name: "Alfa", capacity: 5 })).json;
    await f.client.patch(`/api/manage/divisions/${d.id}`, { autoAllocationEnabled: true });
    await f.client.patch(`/api/manage/divisions/${d.id}`, { name: "Alfa 2" });
    const before = await rows<{ id: number; division_id: number | null; detail: string }>(
      "SELECT id, division_id, detail FROM events WHERE type = 'SETTINGS_CHANGED' ORDER BY id",
    );
    expect(before.filter((e) => e.division_id === d.id).length).toBeGreaterThanOrEqual(2);
    expect((await f.client.del(`/api/manage/divisions/${d.id}`)).status).toBe(200);
    const after = await rows<{ id: number; division_id: number | null; detail: string }>(
      "SELECT id, division_id, detail FROM events WHERE type = 'SETTINGS_CHANGED' ORDER BY id",
    );
    // os registros anteriores continuam idênticos (mesmo id, mesma divisão, mesmo detalhe)
    expect(after.slice(0, before.length)).toEqual(before);
    expect(after.length).toBe(before.length + 1);
    // uma nova divisão não herda o histórico da apagada
    const n = (await f.client.post("/api/manage/divisions", { name: "Gama", capacity: 5 })).json;
    expect(n.id).toBeGreaterThan(d.id);
  });

  it("excluir divisão continua bloqueado (409) com integrantes, histórico de movimentação ou ex-líder", async () => {
    const f = await setupFounder();
    const [a] = await members(1, 51000000);
    const d1 = (await f.client.post("/api/manage/divisions", { name: "Com membro", capacity: 5 })).json;
    await f.client.post("/api/manage/divisions/move", { toDivisionId: d1.id, playerIds: [a!.id] });
    expect((await f.client.del(`/api/manage/divisions/${d1.id}`)).status).toBe(409); // tem integrante
    await f.client.post("/api/manage/divisions/move", { toDivisionId: null, playerIds: [a!.id] });
    expect((await f.client.del(`/api/manage/divisions/${d1.id}`)).status).toBe(409); // vazia, mas a entrada/saída ficou no histórico
    const cnt = (await rows("SELECT id FROM events WHERE division_id = " + d1.id)).length;
    expect(cnt).toBeGreaterThan(0);
    expect(await rows("SELECT id FROM divisions WHERE id = " + d1.id)).toHaveLength(1);
    // ex-líder (linha com removed_at) também é histórico
    const d2 = (await f.client.post("/api/manage/divisions", { name: "Com ex-lider", capacity: 5 })).json;
    const [b] = await members(1, 52000000);
    await sql(
      `INSERT INTO division_subadmins (division_id, player_id, assigned_at, active, removed_at) VALUES (${d2.id}, ${b!.id}, 1, 0, 2)`,
    );
    expect((await f.client.del(`/api/manage/divisions/${d2.id}`)).status).toBe(409);
    expect(await rows("SELECT id FROM division_subadmins WHERE division_id = " + d2.id)).toHaveLength(1);
  });
});
