import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getSheetStatus } from "../integrations/sheet-status";
import { backoffMs, processOutbox } from "../integrations/sheets";
import { hmacHex } from "../lib/crypto";
import { makeDivision, one, register, rows, setupFounder, sql } from "./helpers";

type Sent = { ts: number; payload: string; sig: string };

function mockSheet(handler?: (sent: Sent, items: any[]) => Response | Promise<Response | void> | void) {
  const calls: Sent[] = [];
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
    const sent = JSON.parse(String((init as RequestInit).body)) as Sent;
    calls.push(sent);
    const items = (JSON.parse(sent.payload) as { items: Array<{ key: string }> }).items;
    const custom = handler ? await handler(sent, items) : undefined;
    if (custom) return custom;
    return Response.json({ ok: true, results: items.map((i) => ({ key: i.key, ok: true })) });
  });
  return { calls, spy };
}

afterEach(() => vi.restoreAllMocks());

const dueNow = () => sql("UPDATE outbox SET next_try_at = 0 WHERE status = 'PENDING'");

describe("planilha: outbox", () => {
  it("toda mudança enfileira uma linha por cadastro e um item por evento, sem duplicar", async () => {
    const f = await setupFounder();
    const p = await register("10000003");
    // Várias mudanças no mesmo jogador antes de enviar: continua um único item ROW pendente.
    await f.client.post(`/api/staff/players/${p.id}/application`, { decision: "REJECT" });
    await f.client.post(`/api/staff/players/${p.id}/application`, { decision: "REOPEN" });
    const rowItems = await rows(
      "SELECT dedupe_key FROM outbox WHERE kind = 'ROW' AND status = 'PENDING' ORDER BY dedupe_key",
    );
    expect(rowItems.map((r: any) => r.dedupe_key)).toEqual([`row:7DS-C0001`, `row:7DS-C0002`]);
    const eventItems = await rows("SELECT dedupe_key FROM outbox WHERE kind = 'EVENT'");
    const events = await rows("SELECT id FROM events");
    expect(eventItems).toHaveLength(events.length);
    // O outbox guarda só a referência: nada de dados pessoais.
    expect(JSON.stringify(await rows("SELECT * FROM outbox"))).not.toMatch(/nick100|Nome 100|Zap|91234/);
  });

  it("envia um único POST assinado, marca cada item e atualiza o último sucesso", async () => {
    const f = await setupFounder();
    await register("10000003");
    const { calls } = mockSheet();
    await dueNow();
    const run = await processOutbox(env);
    expect(calls).toHaveLength(1);
    expect(run.sent).toBe(run.claimed);

    const sent = calls[0]!;
    expect(sent.sig).toBe(await hmacHex(env.SHEETS_HMAC_SECRET!, `${sent.ts}.${sent.payload}`));
    const items = (JSON.parse(sent.payload) as { items: any[] }).items;
    const row = items.find((i) => i.key === "row:7DS-C0002");
    expect(row.data).toMatchObject({
      id: "7DS-C0002",
      uid: "10000003",
      age: 20,
      whatsappNumber: "11912345678",
      state: "Cadastro pendente",
      role: "Candidato",
      active: "Não",
    });
    expect(
      items.some((i) => i.kind === "EVENT" && i.data.type === "Cadastro recebido" && i.data.uid === "10000003"),
    ).toBe(true);
    // Sem senha, chave, sal, token, e-mail ou notas internas.
    expect(sent.payload).not.toMatch(/password|auth|hash|salt|token|pepper|email|"note"/i);

    expect(await rows("SELECT id FROM outbox WHERE status = 'PENDING'")).toHaveLength(0);
    expect(await getSheetStatus(env)).toMatchObject({ status: "SYNCED", pending: 0, failed: 0 });
    expect((await getSheetStatus(env)).lastOkAt).toBeTruthy();
    expect((await f.client.get("/api/manage/integrations/sheet")).json.status).toBe("SYNCED");
    // Reenvio sem mudanças não manda nada.
    mockSheet();
    expect((await processOutbox(env)).claimed).toBe(0);
  });

  it("uma alteração durante o envio não se perde: vira um novo item pendente", async () => {
    const f = await setupFounder();
    const p = await register("10000003");
    await dueNow();
    mockSheet(async () => {
      // O jogador muda enquanto a requisição está em voo.
      await f.client.post(`/api/staff/players/${p.id}/application`, { decision: "REJECT" });
    });
    await processOutbox(env);
    const pending = await rows<{ dedupe_key: string }>(
      "SELECT dedupe_key FROM outbox WHERE status = 'PENDING' AND kind = 'ROW'",
    );
    expect(pending.map((r) => r.dedupe_key)).toContain("row:7DS-C0002");
    // O próximo envio leva o estado novo.
    const { calls } = mockSheet();
    await dueNow();
    await processOutbox(env);
    const row = (JSON.parse(calls[0]!.payload) as { items: any[] }).items.find((i) => i.key === "row:7DS-C0002");
    expect(row.data.state).toBe("Cadastro recusado");
  });

  it("falha: a espera cresce, depois de 10 tentativas vira FAILED com um único SHEET_FAILED; nova tentativa recupera", async () => {
    const f = await setupFounder();
    await register("10000003");
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("planilha fora do ar"));
    const delays: number[] = [];
    for (let i = 1; i <= 10; i++) {
      await dueNow();
      await processOutbox(env);
      if (i < 10) {
        const it = await one<{ tries: number; next_try_at: number; last_error: string }>(
          "SELECT tries, next_try_at, last_error FROM outbox WHERE status = 'PENDING' ORDER BY id LIMIT 1",
        );
        expect(it.tries).toBe(i);
        expect(it.last_error).toContain("planilha fora do ar");
        delays.push(it.next_try_at - Date.now());
      }
    }
    // Espera crescente (1 min dobrando, ±20%).
    expect(delays[1]!).toBeGreaterThan(delays[0]!);
    expect(delays[4]!).toBeGreaterThan(delays[2]!);
    expect(delays[0]!).toBeGreaterThan(40_000);
    expect(delays[0]!).toBeLessThan(75_000);

    expect(await rows("SELECT id FROM outbox WHERE status = 'FAILED'")).not.toHaveLength(0);
    expect(await rows("SELECT id FROM events WHERE type = 'SHEET_FAILED'")).toHaveLength(1);
    const status = await getSheetStatus(env);
    expect(status.status).toBe("FAILED");
    expect((await f.client.get("/api/staff/summary")).json.sheet.status).toBe("FAILED");
    // Os dados do site continuam salvos e a decisão não foi bloqueada.
    expect((await one("SELECT count(*) AS n FROM players")).n).toBe(2);

    // Administrador pede nova tentativa: zera os itens e, com a planilha de volta, tudo é enviado.
    vi.restoreAllMocks();
    const { calls } = mockSheet();
    expect((await f.client.post("/api/manage/integrations/sheet/retry")).status).toBe(200);
    await processOutbox(env);
    expect(calls.length).toBeGreaterThan(0);
    expect(await rows("SELECT id FROM outbox WHERE status IN ('FAILED','PENDING')")).toHaveLength(0);
    expect(await rows("SELECT id FROM events WHERE type = 'SHEET_RECOVERED'")).toHaveLength(1);
    expect((await getSheetStatus(env)).status).toBe("SYNCED");
    // SHEET_* nunca viram item do outbox.
    expect(
      await rows(
        "SELECT id FROM outbox WHERE dedupe_key IN (SELECT 'evt:' || id FROM events WHERE type LIKE 'SHEET_%')",
      ),
    ).toHaveLength(0);
  });

  it("resultado por item: o que a planilha recusa fica para nova tentativa e o resto é marcado", async () => {
    await setupFounder();
    mockSheet((_s, items) =>
      Response.json({
        ok: true,
        results: items.map((i, n) =>
          n === 0 ? { key: i.key, ok: false, error: "linha inválida" } : { key: i.key, ok: true },
        ),
      }),
    );
    await dueNow();
    const run = await processOutbox(env);
    expect(run.retried).toBe(1);
    expect(run.sent).toBe(run.claimed - 1);
    const left = await one<{ tries: number; last_error: string }>(
      "SELECT tries, last_error FROM outbox WHERE status = 'PENDING'",
    );
    expect(left).toMatchObject({ tries: 1, last_error: "linha inválida" });
  });

  it("resposta inválida ou HTTP de erro contam como falha", async () => {
    await setupFounder();
    mockSheet(() => new Response("boom", { status: 500 }));
    await dueNow();
    expect((await processOutbox(env)).retried).toBeGreaterThan(0);
    mockSheet(() => Response.json({ ok: false }));
    await dueNow();
    expect((await processOutbox(env)).retried).toBeGreaterThan(0);
  });

  it("lote recusado pelo Apps Script: o motivo exato é guardado, aparece no status e não traz caracteres estranhos", async () => {
    const f = await setupFounder();
    mockSheet(() => Response.json({ ok: false, error: "assinatura inválida\n<script>x</script>" }));
    await dueNow();
    await processOutbox(env);
    const left = await one<{ last_error: string }>("SELECT last_error FROM outbox WHERE status = 'PENDING' LIMIT 1");
    expect(left.last_error).toBe("rejeitado pela planilha: assinatura inválida script x /script");
    const st = await getSheetStatus(env);
    expect(st.lastError).toBe("rejeitado pela planilha: assinatura inválida script x /script");
    expect((await f.client.get("/api/manage/integrations/sheet")).json.lastError).toBe(st.lastError);
    // sem motivo informado: mantém a mensagem curta de antes
    mockSheet(() => Response.json({ ok: false }));
    await dueNow();
    await processOutbox(env);
    expect((await getSheetStatus(env)).lastError).toBe("rejeitado pela planilha");
  });

  it("sem SHEETS_WEBAPP_URL: NOT_CONFIGURED, itens ficam PENDING e nada é enviado", async () => {
    const f = await setupFounder();
    const { calls } = mockSheet();
    const bare = { ...env, SHEETS_WEBAPP_URL: undefined } as typeof env;
    await dueNow();
    expect((await processOutbox(bare)).claimed).toBe(0);
    expect(calls).toHaveLength(0);
    expect((await getSheetStatus(bare)).status).toBe("NOT_CONFIGURED");
    expect((await rows("SELECT id FROM outbox WHERE status = 'PENDING'")).length).toBeGreaterThan(0);
    void f;
  });

  it("o endereço e o conteúdo da planilha nunca aparecem no site", async () => {
    const f = await setupFounder();
    const r = JSON.stringify([
      (await f.client.get("/api/manage/integrations/sheet")).json,
      (await f.client.get("/api/staff/summary")).json,
      (await f.client.get("/api/founder/settings")).json,
    ]);
    expect(r).not.toContain("script.example.invalid");
    expect(r).not.toContain(env.SHEETS_HMAC_SECRET!);
  });

  it("backoffMs: 1 min dobrando até 6 h, ±20%", () => {
    expect(backoffMs(1, 0.5)).toBe(60_000);
    expect(backoffMs(2, 0.5)).toBe(120_000);
    expect(backoffMs(4, 0.5)).toBe(480_000);
    expect(backoffMs(20, 0.5)).toBe(6 * 3600 * 1000);
    expect(backoffMs(1, 0)).toBe(48_000);
    expect(backoffMs(1, 0.999999)).toBeLessThanOrEqual(72_000);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Conteúdo dos itens enviados: estrutura REAL da planilha (Membros A–S, Divisões A–H, Histórico A–G)
// ---------------------------------------------------------------------------------------------------------------------

type Item = { key: string; kind: string; data: Record<string, unknown> };

/** Envia TUDO que está pendente (em quantos lotes forem precisos) e devolve os itens, do mais antigo ao mais novo. */
async function drain(): Promise<Item[]> {
  const all: Item[] = [];
  mockSheet((_s, items) => {
    all.push(...(items as Item[]));
  });
  for (let i = 0; i < 20; i++) {
    await dueNow();
    if ((await processOutbox(env)).claimed === 0) break;
  }
  return all;
}
const last = (items: Item[], key: string) => [...items].reverse().find((i) => i.key === key);

const ROW_KEYS = [
  "id",
  "createdAt",
  "uid",
  "nick",
  "discordUsername",
  "discordDisplay",
  "whatsappNumber",
  "whatsappName",
  "age",
  "device",
  "whatsappJoined",
  "discordJoined",
  "inGameClan",
  "gameTagApplied",
  "active",
  "state",
  "role",
  "division",
].sort();
const EVENT_KEYS = ["id", "uid", "nick", "type", "description", "actor", "at"].sort();
const DIVISION_KEYS = ["id", "name", "leader1", "leader2", "members", "capacity", "status"].sort();

describe("planilha: conteúdo dos itens (estrutura real)", () => {
  it("cada tipo de item leva EXATAMENTE os campos da planilha (e nenhum a mais)", async () => {
    const f = await setupFounder();
    const div = await makeDivision("Alfa", 30, 0);
    const p = await register("10000003");
    await sql(
      "UPDATE players SET member_status='ACTIVE', application_status='APPROVED', division_id=? WHERE id=?",
      div,
      p.id,
    );
    await f.client.patch(`/api/manage/members/${p.id}`, { status: "INACTIVE" });
    const items = await drain();
    const row = items.find((i) => i.kind === "ROW")!;
    const ev = items.find((i) => i.kind === "EVENT")!;
    const dv = items.find((i) => i.kind === "DIVISION")!;
    expect(Object.keys(row.data).sort()).toEqual(ROW_KEYS);
    expect(Object.keys(ev.data).sort()).toEqual(EVENT_KEYS);
    expect(Object.keys(dv.data).sort()).toEqual(DIVISION_KEYS);
    // as colunas que a planilha não recebe do site (P, T–W e C de Divisões) nunca aparecem
    const all = JSON.stringify(items);
    expect(all).not.toMatch(/score|pontua|unique|painel|description"?:\s*"descri/i);
  });

  it("cadastro novo: vocabulário em português, Sim/Não, data ISO e valores opcionais nulos", async () => {
    await setupFounder();
    await register("10000003", { comm: "DISCORD", game: "BOTH" });
    const row = last(await drain(), "row:7DS-C0002")!;
    expect(row.data).toMatchObject({
      id: "7DS-C0002",
      uid: "10000003",
      nick: "nick10000003".slice(0, 12),
      discordUsername: "user10000003",
      discordDisplay: "disp10000003",
      whatsappNumber: null,
      whatsappName: null,
      age: 20,
      device: "Ambos",
      whatsappJoined: "Não",
      discordJoined: "Não",
      inGameClan: "Não",
      gameTagApplied: "Não",
      active: "Não",
      state: "Cadastro pendente",
      role: "Candidato",
      division: null,
    });
    expect(row.data.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });

  it("dispositivo: PC -> Computador, MOBILE -> Mobile, BOTH -> Ambos", async () => {
    await setupFounder();
    await register("10000003", { game: "PC" });
    await register("10000004", { game: "MOBILE" });
    await register("10000005", { game: "BOTH" });
    const items = await drain();
    expect(["7DS-C0002", "7DS-C0003", "7DS-C0004"].map((c) => last(items, `row:${c}`)!.data.device)).toEqual([
      "Computador",
      "Mobile",
      "Ambos",
    ]);
  });

  it("mudança de situação: Situação (O), Estado (Q) e Cargo (R) acompanham o banco", async () => {
    const f = await setupFounder();
    const div = await makeDivision("Alfa", 30, 0);
    const p = await register("10000003");
    await sql(
      "UPDATE players SET member_status='ACTIVE', application_status='APPROVED', integration_status='CONFIRMED', division_id=? WHERE id=?",
      div,
      p.id,
    );
    let items = await drain();
    expect(last(items, "row:7DS-C0002")!.data).toMatchObject({
      active: "Sim",
      state: "Membro ativo",
      role: "Membro",
      division: "Alfa",
    });
    expect((await f.client.patch(`/api/manage/members/${p.id}`, { status: "INACTIVE" })).status).toBe(200);
    items = await drain();
    expect(last(items, "row:7DS-C0002")!.data).toMatchObject({
      active: "Não",
      state: "Membro inativo",
      role: "Membro",
    });
    // e o evento correspondente vai para o Histórico com quem fez
    const ev = items.find((i) => i.kind === "EVENT" && i.data.type === "Situação do membro alterada")!;
    expect(ev.data).toMatchObject({ uid: "10000003", actor: "nick10000001" });
  });

  it("marcações (WH, DS, CLÃ, TAG) enfileiram o cadastro e viram Sim/Não nas colunas K–N", async () => {
    const f = await setupFounder();
    const div = await makeDivision("Alfa", 30, 0);
    const p = await register("10000003");
    await sql(
      "UPDATE players SET member_status='ACTIVE', application_status='APPROVED', division_id=? WHERE id=?",
      div,
      p.id,
    );
    await drain();
    expect(await rows("SELECT id FROM outbox WHERE status='PENDING'")).toHaveLength(0);
    expect(
      (
        await f.client.put(`/api/manage/members/${p.id}/flags`, {
          inGameClan: true,
          whatsappJoined: true,
          discordJoined: false,
          gameTagApplied: true,
        })
      ).status,
    ).toBe(200);
    expect(await rows("SELECT id FROM outbox WHERE status='PENDING' AND dedupe_key='row:7DS-C0002'")).toHaveLength(1);
    const row = last(await drain(), "row:7DS-C0002")!;
    expect(row.data).toMatchObject({
      inGameClan: "Sim",
      whatsappJoined: "Sim",
      discordJoined: "Não",
      gameTagApplied: "Sim",
    });
  });

  it("cargo: Fundador, Administrador, Subadmin, Membro e Candidato", async () => {
    await setupFounder();
    const div = await makeDivision("Alfa", 30, 0);
    const a = await register("10000003");
    const s = await register("10000004");
    const m = await register("10000005");
    await sql(
      "UPDATE players SET role='ADMIN', member_status='ACTIVE', application_status='APPROVED' WHERE id=?",
      a.id,
    );
    await sql(
      "UPDATE players SET member_status='ACTIVE', application_status='APPROVED', division_id=? WHERE id IN (?, ?)",
      div,
      s.id,
      m.id,
    );
    await sql("INSERT INTO division_subadmins (division_id, player_id, assigned_at) VALUES (?, ?, 1)", div, s.id);
    const items = await drain();
    const role = (c: string) => last(items, `row:${c}`)!.data.role;
    expect([role("7DS-C0001"), role("7DS-C0002"), role("7DS-C0003"), role("7DS-C0004")]).toEqual([
      "Fundador",
      "Administrador",
      "Subadmin",
      "Membro",
    ]);
  });

  it("estados do candidato: pendente, recusado, aprovado aguardando teste e banido", async () => {
    const f = await setupFounder();
    const a = await register("10000003");
    const b = await register("10000004");
    const c = await register("10000005");
    await f.client.post(`/api/staff/players/${b.id}/application`, { decision: "REJECT" });
    await sql("UPDATE players SET application_status='APPROVED' WHERE id=?", c.id);
    await sql("UPDATE players SET member_status='BANNED' WHERE id=?", a.id);
    const items = await drain();
    const st = (code: string) => last(items, `row:${code}`)!.data.state;
    expect([st("7DS-C0002"), st("7DS-C0003"), st("7DS-C0004")]).toEqual([
      "Banido",
      "Cadastro recusado",
      "Aprovado - aguardando teste",
    ]);
  });

  it("Divisões: quantidade de membros vem do D1; líderes na ordem da designação; apagada vira 'removed'", async () => {
    await setupFounder();
    const div = await makeDivision("Alfa", 12, 0);
    const empty = await makeDivision("Vazia", 5, 0);
    const l1 = await register("10000003");
    const l2 = await register("10000004");
    const m = await register("10000005");
    await sql(
      "UPDATE players SET member_status='ACTIVE', application_status='APPROVED', division_id=? WHERE id IN (?, ?, ?)",
      div,
      l1.id,
      l2.id,
      m.id,
    );
    await sql("INSERT INTO division_subadmins (division_id, player_id, assigned_at) VALUES (?, ?, 10)", div, l2.id);
    await sql("INSERT INTO division_subadmins (division_id, player_id, assigned_at) VALUES (?, ?, 20)", div, l1.id);
    let items = await drain();
    expect(last(items, `div:${div}`)!.data).toEqual({
      id: div,
      name: "Alfa",
      leader1: "nick10000004",
      leader2: "nick10000003",
      members: 3,
      capacity: 12,
      status: "ativa",
    });
    expect(last(items, `div:${empty}`)!.data).toMatchObject({ members: 0, leader1: null, leader2: null });
    // saída de um membro: a contagem acompanha
    await sql("UPDATE players SET division_id=NULL WHERE id=?", m.id);
    items = await drain();
    expect(last(items, `div:${div}`)!.data).toMatchObject({ members: 2 });
  });

  it("divisão vazia apagada pelo Fundador avisa a planilha (a linha lá fica, marcada como inativa)", async () => {
    const f = await setupFounder();
    const empty = await makeDivision("Vazia", 5, 0);
    await drain();
    expect((await f.client.del(`/api/manage/divisions/${empty}`)).status).toBe(200);
    const items = await drain();
    expect(last(items, `div:${empty}`)!.data).toEqual({ id: empty, removed: 1 });
  });

  it("Histórico: só eventos da pessoa, em lista fechada; eventos de sistema e internos não são enviados", async () => {
    const f = await setupFounder();
    const p = await register("10000003");
    await sql(
      "INSERT INTO events (at, type, scope, actor_id, player_id, subject_code, player_visible, detail) VALUES (1, 'SUBADMIN_PERMISSION_CHANGED', 'MEMBER', ?, ?, '7DS-C0002', 0, '{\"permission\":\"x\"}')",
      f.id,
      p.id,
    );
    await sql(
      "INSERT INTO events (at, type, scope, actor_id, detail) VALUES (1, 'SETTINGS_CHANGED', 'SYSTEM', ?, '{\"setting\":\"x\"}')",
      f.id,
    );
    const items = await drain();
    const types = items.filter((i) => i.kind === "EVENT").map((i) => i.data.type);
    expect(types).toContain("Cadastro recebido");
    expect(types).not.toContain("Marcações de acompanhamento alteradas");
    expect(JSON.stringify(types)).not.toMatch(/permiss|configura/i);
    // o item não espelhado é dado como entregue (não fica preso na fila) e diz por quê
    expect(await rows("SELECT id FROM outbox WHERE status IN ('PENDING','FAILED')")).toHaveLength(0);
    expect(await rows("SELECT id FROM outbox WHERE last_error = 'evento não espelhado'")).not.toHaveLength(0);
  });

  it("Histórico: responsável 'Sistema' quando não há autor, nick da pessoa e data ISO", async () => {
    await setupFounder();
    await register("10000003");
    const ev = (await drain()).find((i) => i.kind === "EVENT" && i.data.uid === "10000003")!;
    expect(ev.data).toMatchObject({
      uid: "10000003",
      nick: "nick10000003".slice(0, 12),
      type: "Cadastro recebido",
      actor: "Sistema",
    });
    expect(ev.data.at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("o ID do Discord NUNCA vai para a planilha, nem vinculado, nem escrito numa nota", async () => {
    const f = await setupFounder();
    const p = await register("10000003", { comm: "DISCORD" });
    const snow = "123456789012345678";
    await sql(
      "UPDATE players SET discord_user_id=?, discord_sync_status='SYNCED', discord_username=? WHERE id=?",
      snow,
      "pessoa",
      p.id,
    );
    await sql(
      "INSERT INTO events (at, type, scope, actor_id, player_id, subject_code, player_visible, note) VALUES (?, 'MEMBER_STATUS_CHANGED', 'MEMBER', ?, ?, '7DS-C0002', 1, ?)",
      Date.now(),
      f.id,
      p.id,
      `conferido o usuario ${snow} ok`,
    );
    const items = await drain();
    const all = JSON.stringify(items);
    expect(all).not.toContain(snow);
    expect(all).toContain("[removido]");
    expect(all).not.toMatch(/discordUserId|discord_user_id|snowflake/i);
  });

  it("nenhuma senha, chave, sal ou hash em nenhum item", async () => {
    await setupFounder();
    await register("10000003");
    const all = JSON.stringify((await drain()).map((i) => i.data));
    expect(all).not.toMatch(/auth_?salt|auth_?hash|password|"key"|pepper|token|secret/i);
  });

  it("sem mudança nada é reenviado (idempotente), e uma mudança reenvia SÓ o cadastro afetado", async () => {
    await setupFounder();
    const p = await register("10000003");
    await register("10000004");
    await drain();
    expect(await drain()).toHaveLength(0);
    await sql("UPDATE players SET age = 30 WHERE id = ?", p.id);
    const items = await drain();
    expect(items.map((i) => i.key)).toEqual(["row:7DS-C0002"]);
    expect(items[0]!.data.age).toBe(30);
  });
});
