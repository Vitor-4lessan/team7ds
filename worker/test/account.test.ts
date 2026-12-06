import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import {
  Client,
  applyBody,
  keyFor,
  login,
  makeAdmin,
  makeFounder,
  one,
  openRecruitment,
  register,
  rows,
  setupFounder,
  sql,
} from "./helpers";

const DAY = 24 * 3600 * 1000;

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

describe("conta: login e limites", () => {
  it("mesma mensagem para UID inexistente e senha errada", async () => {
    await openRecruitment();
    await register("10000003");
    const c = new Client("192.0.2.1");
    const wrongPass = await c.post("/api/auth/login", {
      uid: "10000003",
      key: await keyFor("10000003", "senha completamente errada"),
    });
    const noUid = await c.post("/api/auth/login", { uid: "19999999", key: await keyFor("19999999") });
    expect(wrongPass.status).toBe(401);
    expect(noUid.status).toBe(401);
    expect(wrongPass.json.error.code).toBe("INVALID_CREDENTIALS");
    expect(noUid.json.error).toMatchObject({ code: "INVALID_CREDENTIALS", message: wrongPass.json.error.message });
  });

  it("10 falhas por UID bloqueiam por 15 min com Retry-After, inclusive para UID inexistente e senha certa", async () => {
    await openRecruitment();
    await register("10000003");
    const c = new Client("192.0.2.2");
    const bad = await keyFor("10000003", "senha completamente errada");
    for (let i = 0; i < 10; i++)
      expect((await c.post("/api/auth/login", { uid: "10000003", key: bad })).status).toBe(401);
    const locked = await c.post("/api/auth/login", { uid: "10000003", key: await keyFor("10000003") });
    expect(locked.status).toBe(429);
    expect(locked.json.error.code).toBe("RATE_LIMITED");
    expect(Number(locked.headers.get("retry-after"))).toBeGreaterThan(800);
    expect(Number(locked.headers.get("retry-after"))).toBeLessThanOrEqual(900);
    expect(locked.json.error.message).toMatch(/15 minutos/);

    // UID que não existe também é limitado.
    const ghost = new Client("192.0.2.3");
    const ghostKey = await keyFor("18888888");
    for (let i = 0; i < 10; i++) await ghost.post("/api/auth/login", { uid: "18888888", key: ghostKey });
    expect((await ghost.post("/api/auth/login", { uid: "18888888", key: ghostKey })).status).toBe(429);

    // Passado o bloqueio, a senha certa entra e zera as falhas.
    await sql("UPDATE throttle SET locked_until = 1 WHERE key LIKE 'uid:10000003:%'");
    expect((await c.post("/api/auth/login", { uid: "10000003", key: await keyFor("10000003") })).status).toBe(200);
    expect((await rows("SELECT * FROM throttle WHERE key LIKE 'uid:10000003:%'")).length).toBe(0);
  });

  it("30 falhas por IP bloqueiam o IP; o IP é guardado só como HMAC", async () => {
    await openRecruitment();
    await register("10000003");
    const c = new Client("192.0.2.4");
    for (let i = 0; i < 30; i++)
      await c.post("/api/auth/login", { uid: `1${String(1000000 + i)}`, key: await keyFor("10000000") });
    const r = await c.post("/api/auth/login", { uid: "10000003", key: await keyFor("10000003") });
    expect(r.status).toBe(429);
    const keys = (await rows<{ key: string }>("SELECT key FROM throttle WHERE key LIKE 'ip:%'")).map((x) => x.key);
    expect(keys).toHaveLength(1);
    expect(keys[0]).not.toContain("192.0.2.4");
  });

  it("10 cadastros por hora por IP", async () => {
    await openRecruitment();
    const c = new Client("192.0.2.5");
    for (let i = 0; i < 10; i++) {
      const res = await c.post("/api/applications", await applyBody(`2000${String(i).padStart(4, "0")}`));
      expect(res.status).toBe(201);
      c.cookie = "";
    }
    const res = await c.post("/api/applications", await applyBody("20000099"));
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBeTruthy();
  });

  it("campo isca preenchido, senha ausente e chave inválida são recusados", async () => {
    await openRecruitment();
    const c = new Client("192.0.2.6");
    expect(
      (await c.post("/api/applications", { ...(await applyBody("10000003")), website: "http://spam" })).status,
    ).toBe(400);
    expect((await c.post("/api/applications", { ...(await applyBody("10000003")), key: "curta" })).status).toBe(400);
    expect(
      (await c.post("/api/applications", { ...(await applyBody("10000003")), uid: "12" })).json.error.fields.uid,
    ).toBeTruthy();
    expect((await c.post("/api/applications", { ...(await applyBody("10000003")), email: "a@b.c" })).status).toBe(400);
    expect((await rows("SELECT id FROM players")).length).toBe(0);
  });
});

describe("conta: sessão", () => {
  it("cookie __Host-, HttpOnly, Secure, SameSite=Lax, Path=/ e sem Domain; só o hash do token no banco", async () => {
    await openRecruitment();
    const c = new Client("192.0.2.7");
    const res = await c.post("/api/applications", await applyBody("10000003"));
    const cookie = res.setCookie ?? "";
    expect(cookie).toMatch(/^__Host-t7ds_sid=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Secure/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Path=\//i);
    expect(cookie).not.toMatch(/Domain=/i);
    const token = cookie.split(";")[0]!.split("=")[1]!;
    const stored = await rows<{ id_hash: string }>("SELECT id_hash FROM sessions");
    expect(stored).toHaveLength(1);
    expect(stored[0]!.id_hash).not.toBe(token);
    expect(stored[0]!.id_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("sessão do jogador vence por ociosidade (7 dias) e por tempo absoluto (30 dias)", async () => {
    await openRecruitment();
    const p = await register("10000003");
    expect((await p.client.get("/api/me")).status).toBe(200);
    await sql("UPDATE sessions SET last_seen_at = ?", Date.now() - 7 * DAY - 1000);
    expect((await p.client.get("/api/me")).status).toBe(401);

    const q = await register("10000004");
    await sql(
      "UPDATE sessions SET created_at = ?, last_seen_at = ? WHERE player_id = ?",
      Date.now() - 30 * DAY - 1000,
      Date.now(),
      q.id,
    );
    expect((await q.client.get("/api/me")).status).toBe(401);
    expect((await rows("SELECT * FROM sessions WHERE player_id = ?", q.id)).length).toBe(0);
  });

  it("sessão da equipe é mais curta: 12 h ociosa e 7 dias absoluta", async () => {
    const f = await setupFounder();
    expect((await f.client.get("/api/staff/summary")).status).toBe(200);
    await sql("UPDATE sessions SET last_seen_at = ?", Date.now() - 13 * 3600 * 1000);
    expect((await f.client.get("/api/me")).status).toBe(401);

    const g = await login("10000001");
    await sql(
      "UPDATE sessions SET created_at = ?, last_seen_at = ? WHERE player_id = 1",
      Date.now() - 8 * DAY,
      Date.now(),
    );
    expect((await g.get("/api/me")).status).toBe(401);
  });

  it("last_seen_at só é atualizado a cada 10 minutos", async () => {
    await openRecruitment();
    const p = await register("10000003");
    const before = (await one<{ last_seen_at: number }>("SELECT last_seen_at FROM sessions")).last_seen_at;
    await p.client.get("/api/me");
    expect((await one<{ last_seen_at: number }>("SELECT last_seen_at FROM sessions")).last_seen_at).toBe(before);
    await sql("UPDATE sessions SET last_seen_at = ?", Date.now() - 11 * 60 * 1000);
    await p.client.get("/api/me");
    expect((await one<{ last_seen_at: number }>("SELECT last_seen_at FROM sessions")).last_seen_at).toBeGreaterThan(
      Date.now() - 60 * 1000,
    );
  });

  it("banido perde as sessões, não entra (só depois de provar a senha) e sai da divisão", async () => {
    const f = await setupFounder();
    const p = await register("10000003");
    await makeAdmin("10000003");
    await sql("UPDATE players SET member_status = 'ACTIVE' WHERE id = ?", p.id);
    await f.client.post("/api/manage/divisions", { name: "Alfa", capacity: 3 });
    const div = (await f.client.get("/api/manage/divisions")).json.divisions[0];
    expect(
      (await f.client.post("/api/manage/divisions/move", { toDivisionId: div.id, playerIds: [p.id] })).status,
    ).toBe(200);
    const second = await login("10000003"); // segunda sessão
    await banViaRequest(f, p.id);
    expect((await p.client.get("/api/me")).status).toBe(401);
    expect((await second.get("/api/me")).status).toBe(401);
    expect((await rows("SELECT * FROM sessions WHERE player_id = ?", p.id)).length).toBe(0);
    expect((await one("SELECT division_id FROM players WHERE id = ?", p.id)).division_id).toBeNull();

    const c = new Client("192.0.2.8");
    const wrong = await c.post("/api/auth/login", {
      uid: "10000003",
      key: await keyFor("10000003", "senha completamente errada"),
    });
    expect(wrong.status).toBe(401); // não revela o bloqueio sem a senha
    const blocked = await c.post("/api/auth/login", { uid: "10000003", key: await keyFor("10000003") });
    expect(blocked.status).toBe(403);
    expect(blocked.json.error.code).toBe("ACCOUNT_BLOCKED");
  });
});

describe("conta: proteções da requisição", () => {
  it("CSRF: Origin diferente ou ausente (sem Sec-Fetch-Site) é recusado", async () => {
    await openRecruitment();
    const c = new Client("192.0.2.9");
    const body = await applyBody("10000003");
    expect((await c.call("POST", "/api/applications", body, { origin: "https://evil.example" })).status).toBe(403);
    expect((await c.call("POST", "/api/applications", body, { origin: null })).status).toBe(403);
    expect(
      (await c.call("POST", "/api/applications", body, { origin: null, headers: { "sec-fetch-site": "same-origin" } }))
        .status,
    ).toBe(201);
    expect(
      (await c.call("POST", "/api/applications", body, { origin: null, headers: { "sec-fetch-site": "cross-site" } }))
        .status,
    ).toBe(403);
  });

  it("corpo > 16 KB, tipo errado e JSON inválido", async () => {
    await openRecruitment();
    const c = new Client("192.0.2.10");
    const big = await c.call("POST", "/api/auth/login", undefined, {
      rawBody: JSON.stringify({ uid: "10000003", key: "A".repeat(43), pad: "x".repeat(17000) }),
    });
    expect(big.status).toBe(413);
    expect(big.json.error.code).toBe("PAYLOAD_TOO_LARGE");
    const text = await c.call("POST", "/api/auth/login", undefined, {
      rawBody: "x",
      headers: { "content-type": "text/plain" },
    });
    expect(text.status).toBe(400);
    const bad = await c.call("POST", "/api/auth/login", undefined, { rawBody: "{nao json" });
    expect(bad.status).toBe(400);
  });

  it("GET /api/session: visitante recebe 200 com me nulo (sem 401); com sessão, o mesmo conteúdo de /api/me", async () => {
    await openRecruitment();
    const visitor = new Client("192.0.2.12");
    const v = await visitor.get("/api/session");
    expect(v.status).toBe(200);
    expect(v.json).toEqual({ me: null });
    expect(v.headers.get("cache-control")).toBe("no-store");
    expect((await visitor.get("/api/me")).status).toBe(401); // D21: /me continua recusando o visitante
    const p = await register("10000007");
    const s = await p.client.get("/api/session");
    expect(s.status).toBe(200);
    expect(s.json.me.uid).toBe("10000007");
    expect(s.json.me).toEqual((await p.client.get("/api/me")).json);
  });

  it("respostas: no-store, X-Request-Id e erro no formato padrão, sem vazar detalhes", async () => {
    const c = new Client("192.0.2.11");
    const r = await c.get("/api/me");
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("x-request-id")).toBeTruthy();
    expect(r.json.error).toMatchObject({ code: "UNAUTHENTICATED", requestId: r.headers.get("x-request-id") });
    const nf = await c.get("/api/nao-existe");
    expect(nf.status).toBe(404);
    expect(nf.json.error.code).toBe("NOT_FOUND");
    const idErr = await (await login("10000001").catch(() => c)).get("/api/staff/players/abc");
    expect([401, 400]).toContain(idErr.status);
    void env;
    void makeFounder;
  });
  it("nick de 3 a 12 caracteres e UID de 8 a 12 dígitos valem no servidor (D01 e D03)", async () => {
    await openRecruitment();
    const c = new Client("192.0.2.8");
    for (const nick of ["ab", "a".repeat(13)]) {
      const res = await c.post("/api/applications", await applyBody("10000003", { nick }));
      expect(res.status).toBe(400);
      expect(res.json.error.fields.nick).toBeTruthy();
    }
    for (const uid of ["1000000", "1".repeat(13)]) {
      const res = await c.post("/api/applications", await applyBody(uid));
      expect(res.status).toBe(400);
      expect(res.json.error.fields.uid).toBeTruthy();
    }
    expect((await rows("SELECT id FROM players")).length).toBe(0);

    expect((await c.post("/api/applications", await applyBody("10000003", { nick: "abc" }))).status).toBe(201);
    c.cookie = "";
    expect((await c.post("/api/applications", await applyBody("100000000012", { nick: "a".repeat(12) }))).status).toBe(
      201,
    );
  });
});
