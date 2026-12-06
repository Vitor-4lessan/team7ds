import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { createApp } from "../app";
import { BASE, Client, keyFor, openRecruitment, register, rows, setSlotLinks, setupFounder } from "./helpers";

describe("endurecimento (revisão de 06/11/2026)", () => {
  it("rajada paralela de logins errados não passa do limite de 10 por UID + IP", async () => {
    await openRecruitment();
    await register("10000003");
    const bad = await keyFor("10000003", "senha completamente errada");
    const results = await Promise.all(
      Array.from({ length: 25 }, () =>
        new Client("192.0.2.100").post("/api/auth/login", { uid: "10000003", key: bad }),
      ),
    );
    const wrong = results.filter((r) => r.status === 401).length;
    const limited = results.filter((r) => r.status === 429).length;
    expect(wrong).toBeLessThanOrEqual(10);
    expect(wrong + limited).toBe(25);
  });

  it("outro IP errando a senha de um UID não tranca esse UID para quem está em outro IP", async () => {
    await openRecruitment();
    await register("10000003");
    const bad = await keyFor("10000003", "senha completamente errada");
    const attacker = new Client("192.0.2.101");
    for (let i = 0; i < 10; i++) await attacker.post("/api/auth/login", { uid: "10000003", key: bad });
    expect((await attacker.post("/api/auth/login", { uid: "10000003", key: bad })).status).toBe(429);
    const owner = new Client("192.0.2.102");
    expect((await owner.post("/api/auth/login", { uid: "10000003", key: await keyFor("10000003") })).status).toBe(200);
  });

  it("guarda no máximo 5 sessões por jogador e apaga as mais antigas", async () => {
    await openRecruitment();
    await register("10000003"); // o cadastro já cria a 1ª sessão
    const tokens: string[] = [];
    for (let i = 0; i < 7; i++) {
      const c = new Client("192.0.2.103");
      const r = await c.post("/api/auth/login", { uid: "10000003", key: await keyFor("10000003") });
      expect(r.status).toBe(200);
      tokens.push(c.cookie);
      await new Promise((ok) => setTimeout(ok, 5));
    }
    expect(await rows("SELECT id_hash FROM sessions")).toHaveLength(5);
    const newest = new Client("192.0.2.103");
    newest.cookie = tokens[6]!;
    expect((await newest.get("/api/me")).status).toBe(200);
    const oldest = new Client("192.0.2.103");
    oldest.cookie = tokens[0]!;
    expect((await oldest.get("/api/me")).status).toBe(401);
  });

  it("login correto não conta como falha para o IP", async () => {
    await openRecruitment();
    await register("10000003");
    const c = new Client("192.0.2.50");
    for (let i = 0; i < 35; i++)
      expect((await c.post("/api/auth/login", { uid: "10000003", key: await keyFor("10000003") })).status).toBe(200);
    expect((await rows("SELECT fails FROM throttle WHERE key LIKE 'ip:%'"))[0]?.fails ?? 0).toBe(0);
  });

  it("corpo enviado em pedaços e sem Content-Length é cortado em 413", async () => {
    const app = createApp();
    const chunk = new Uint8Array(8 * 1024).fill(120);
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(ctrl) {
        if (sent++ >= 100) return ctrl.close();
        ctrl.enqueue(chunk);
      },
    });
    const ctx = createExecutionContext();
    const res = await app.fetch(
      new Request(`${BASE}/api/auth/login`, {
        method: "POST",
        headers: { origin: BASE, "content-type": "application/json", "cf-connecting-ip": "192.0.2.60" },
        body,
        duplex: "half",
      } as RequestInit),
      env,
      ctx,
    );
    await waitOnExecutionContext(ctx);
    expect(res.status).toBe(413);
    expect(sent).toBeLessThan(10); // parou de ler logo depois de passar de 16 KB
  });

  it("busca da equipe: texto com dígito não casa com todos os números de WhatsApp", async () => {
    const f = await setupFounder();
    await register("10000002"); // WhatsApp (11) 91234-5678 → 11912345678
    const none = await f.client.get("/api/staff/players?q=zzz1");
    expect(none.json.items).toHaveLength(0);
    const phone = await f.client.get("/api/staff/players?q=(11)%2091234");
    // O Fundador (setupFounder) e o jogador 10000002 usam o mesmo número de teste: casam os dois.
    expect(phone.json.items.length).toBe(2);
  });

  it("nick com caractere que inverte o texto é recusado", async () => {
    await openRecruitment();
    const c = new Client("192.0.2.70");
    const body = {
      name: "Fulano",
      age: 20,
      gamePlatform: "PC",
      commPlatform: "WHATSAPP",
      nick: "ab\u202Ecd",
      uid: "10000009",
      key: await keyFor("10000009"),
      whatsappName: "Zap",
      whatsappNumber: "(11) 91234-5678",
    };
    const res = await c.post("/api/applications", body);
    expect(res.status).toBe(400);
    expect(res.json.error.fields.nick).toBeTruthy();
  });

  it("avaliações da equipe: cada vaga informa se tem link de convite, sem vazar o endereço", async () => {
    const f = await setupFounder();
    const before = await f.client.get("/api/staff/evaluation");
    expect(before.status).toBe(200);
    for (const kind of ["WHATSAPP", "DISCORD"] as const)
      expect(before.json[kind].slots.every((s: { hasInvite: boolean }) => s.hasInvite === false)).toBe(true);
    await setSlotLinks([
      ["DISCORD", 1],
      ["WHATSAPP", 2],
    ]);
    const after = await f.client.get("/api/staff/evaluation");
    expect(after.json.DISCORD.slots.map((s: { hasInvite: boolean }) => s.hasInvite)).toEqual([
      true,
      false,
      false,
      false,
      false,
    ]);
    expect(after.json.WHATSAPP.slots.map((s: { hasInvite: boolean }) => s.hasInvite)).toEqual([
      false,
      true,
      false,
      false,
      false,
    ]);
    expect(JSON.stringify(after.json)).not.toMatch(/discord\.gg|chat\.whatsapp\.com/);
  });
});
