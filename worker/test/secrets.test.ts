import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { processOutbox } from "../integrations/sheets";
import { Client, keyFor, login, makeAdmin, register, rows, setSlotLinks, setupFounder, slotId } from "./helpers";

afterEach(() => vi.restoreAllMocks());

const FORBIDDEN_WORDS = /password|passwd|auth_?hash|auth_?salt|\bhash\b|\bsalt\b|token|pepper|e-?mail/i;

describe("API pública: links de convite nunca saem sem sessão (C09)", () => {
  it("GET /api/public/status devolve só recruitmentOpen, mesmo com os links cadastrados nas configurações", async () => {
    const f = await setupFounder();
    await f.client.patch("/api/founder/settings", {
      discordInviteUrl: "https://discord.gg/segredo123",
      whatsappCommunityUrl: "https://chat.whatsapp.com/segredo456",
    });
    const r = await new Client().get("/api/public/status");
    expect(r.status).toBe(200);
    expect(Object.keys(r.json)).toEqual(["recruitmentOpen"]);
    expect(JSON.stringify(r.json)).not.toMatch(/discord|whatsapp|invite|https?:/i);
  });
});

describe("segredos: nada sensível em respostas, outbox, planilha ou logs", () => {
  it("percorre um fluxo completo e procura palavras e valores secretos", async () => {
    const captured: string[] = [];
    const f = await setupFounder();
    const a = await register("10000003");
    const b = await register("10000004", { comm: "BOTH" });
    await makeAdmin("10000004");
    await setSlotLinks([["WHATSAPP", 1]]);

    const clients: Array<[string, Client]> = [
      ["founder", f.client],
      ["player", a.client],
      ["admin", await login("10000004")],
    ];
    const grab = async (c: Client, path: string) => void captured.push(JSON.stringify((await c.get(path)).json));
    await f.client.post(`/api/staff/players/${a.id}/application`, { decision: "APPROVE", note: "ok" });
    const attempt = (await a.client.get("/api/me")).json.evaluation.attemptId;
    await f.client.post(`/api/staff/attempts/${attempt}/result`, { result: "APPROVED" });
    await f.client.post(`/api/manage/slots/${await slotId("WHATSAPP", 1)}/release`);
    await f.client.post(`/api/manage/players/${a.id}/integration`);
    await f.client.patch("/api/founder/settings", {
      welcomeChannelId: "123456789012345678",
      welcomeText: "Oi {usuario}",
    });

    for (const [, c] of clients) {
      for (const p of ["/api/me", "/api/me/events", "/api/public/status"]) await grab(c, p);
    }
    for (const p of [
      "/api/staff/summary",
      "/api/staff/players",
      `/api/staff/players/${a.id}`,
      `/api/staff/players/${b.id}`,
      "/api/staff/evaluation",
      "/api/staff/events",
      "/api/manage/slots",
      "/api/founder/settings",
      "/api/manage/members",
      "/api/manage/divisions",
      "/api/manage/integrations/sheet",
    ])
      await grab(f.client, p);
    await grab(clients[2]![1], "/api/staff/players");
    // Erros também não vazam.
    for (const r of [
      await new Client("198.18.1.1").post("/api/auth/login", {
        uid: "10000003",
        key: await keyFor("10000003", "errada errada errada"),
      }),
      await a.client.get("/api/staff/summary"),
      await f.client.post("/api/staff/players/999/application", { decision: "APPROVE" }),
      await f.client.post("/api/manage/divisions", { name: "x" }),
    ])
      captured.push(JSON.stringify(r.json));

    // Carga enviada à planilha e itens do outbox.
    const sheetBodies: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_u, init) => {
      const sent = JSON.parse(String((init as RequestInit).body)) as { payload: string };
      sheetBodies.push(sent.payload);
      const items = (JSON.parse(sent.payload) as { items: Array<{ key: string }> }).items;
      return Response.json({ ok: true, results: items.map((i) => ({ key: i.key, ok: true })) });
    });
    await processOutbox(env);
    captured.push(...sheetBodies, JSON.stringify(await rows("SELECT * FROM outbox")));
    captured.push(...globalThis.__logs);

    const all = captured.join("\n");
    expect(all.length).toBeGreaterThan(5000);
    expect(all).not.toMatch(FORBIDDEN_WORDS);
    // Valores secretos nunca aparecem.
    for (const secret of [
      env.PEPPER,
      env.SHEETS_HMAC_SECRET,
      env.BOT_API_KEY,
      await keyFor("10000003"),
      await keyFor("10000001"),
      env.SHEETS_WEBAPP_URL,
    ]) {
      expect(all).not.toContain(secret);
    }
    // Nem o cookie de sessão.
    for (const [, c] of clients) expect(all).not.toContain(c.cookie.split("=")[1]!);
    // O log tem uma linha por requisição, sem query, corpo ou cookie.
    expect(globalThis.__logs.length).toBeGreaterThan(20);
    for (const line of globalThis.__logs.filter((l) => l.startsWith("{") && l.includes("requestId"))) {
      const o = JSON.parse(line);
      if (o.method)
        expect(Object.keys(o).sort()).toEqual(["code", "method", "ms", "path", "playerId", "requestId", "status"]);
    }
  });

  it("o banco não guarda a senha nem a chave derivada: só o HMAC com PEPPER", async () => {
    await setupFounder();
    const key = await keyFor("10000001");
    const row = (
      await rows<{ auth_salt: string; auth_hash: string }>(
        "SELECT auth_salt, auth_hash FROM players WHERE uid = '10000001'",
      )
    )[0]!;
    expect(row.auth_hash).not.toBe(key);
    expect(row.auth_hash).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(row.auth_salt).toMatch(/^[A-Za-z0-9_-]{22}$/);
    const dump = JSON.stringify(await rows("SELECT * FROM players"));
    expect(dump).not.toContain(key);
    expect(dump).not.toContain("uma frase longa");
  });

  it("mensagens de erro de validação e do banco não vazam SQL", async () => {
    const f = await setupFounder();
    const r = await f.client.post("/api/manage/divisions/move", { toDivisionId: 1, playerIds: [1] });
    expect(JSON.stringify(r.json)).not.toMatch(/SQLITE|constraint|SELECT|INSERT|D1_ERROR/i);
  });
});
