import { env } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { toBase64Url } from "../../shared/kdf";
import { processPush, PUSH_MAX_SENDS_PER_RUN } from "../jobs/push";
import { fromBase64Url, vapidAuthorization, vapidFromEnv } from "../lib/webpush";
import type { Bindings } from "../env";
import { one, openRecruitment, register, rows, setupFounder } from "./helpers";

const dec = new TextDecoder();
const buf = (u: Uint8Array): ArrayBuffer => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;

/** O aparelho: gera as chaves que o navegador entregaria na inscrição e sabe abrir o que o servidor cifrou (RFC 8291). */
async function device() {
  const pair = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
    "deriveBits",
  ])) as CryptoKeyPair;
  const pub = new Uint8Array((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer);
  const authSecret = crypto.getRandomValues(new Uint8Array(16));
  const endpoint = `https://push.example.test/send/${toBase64Url(crypto.getRandomValues(new Uint8Array(12)))}`;
  async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, n: number) {
    const k = await crypto.subtle.importKey("raw", buf(ikm), "HKDF", false, ["deriveBits"]);
    return new Uint8Array(
      await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: buf(salt), info: buf(info) }, k, n * 8),
    );
  }
  const cat = (...p: Uint8Array[]) => Uint8Array.from(p.flatMap((x) => [...x]));
  return {
    endpoint,
    keys: { p256dh: toBase64Url(pub), auth: toBase64Url(authSecret) },
    async open(body: Uint8Array): Promise<string> {
      const salt = body.slice(0, 16);
      const idlen = body[20]!;
      const asPub = body.slice(21, 21 + idlen);
      const cipher = body.slice(21 + idlen);
      const asKey = await crypto.subtle.importKey("raw", buf(asPub), { name: "ECDH", namedCurve: "P-256" }, false, []);
      const shared = new Uint8Array(
        await crypto.subtle.deriveBits(
          { name: "ECDH", public: asKey } as unknown as SubtleCryptoDeriveKeyAlgorithm,
          pair.privateKey,
          256,
        ),
      );
      const ikm = await hkdf(authSecret, shared, cat(new TextEncoder().encode("WebPush: info\0"), pub, asPub), 32);
      const cek = await hkdf(salt, ikm, new TextEncoder().encode("Content-Encoding: aes128gcm\0"), 16);
      const nonce = await hkdf(salt, ikm, new TextEncoder().encode("Content-Encoding: nonce\0"), 12);
      const aes = await crypto.subtle.importKey("raw", buf(cek), "AES-GCM", false, ["decrypt"]);
      const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: buf(nonce) }, aes, buf(cipher)));
      expect(plain[plain.length - 1]).toBe(2); // delimitador do último registro
      return dec.decode(plain.slice(0, -1));
    },
  };
}

interface Sent {
  url: string;
  headers: Record<string, string>;
  body: Uint8Array;
}
function fakePushService(statusFor: (url: string) => number = () => 201) {
  const sent: Sent[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      sent.push({
        url,
        headers: init.headers as Record<string, string>,
        body: new Uint8Array(init.body as ArrayBuffer),
      });
      return new Response(null, { status: statusFor(url) });
    }),
  );
  return sent;
}
afterEach(() => vi.unstubAllGlobals());

const subscribe = (
  c: { post: (p: string, b: unknown) => Promise<{ status: number }> },
  d: Awaited<ReturnType<typeof device>>,
) => c.post("/api/push/subscribe", { endpoint: d.endpoint, keys: d.keys });

describe("VAPID", () => {
  it("o cabeçalho traz um JWT ES256 assinado, com o público do servidor push como audiência", async () => {
    const v = vapidFromEnv(env as unknown as Bindings)!;
    const header = await vapidAuthorization("https://push.example.test/send/abc", v, 1_800_000_000_000);
    const m = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(header)!;
    expect(m[4]).toBe(v.publicKey);
    const claims = JSON.parse(dec.decode(fromBase64Url(m[2]!)));
    expect(claims).toMatchObject({ aud: "https://push.example.test", sub: "mailto:teste@example.com" });
    expect(claims.exp).toBe(1_800_000_000 + 12 * 3600);
    const pub = fromBase64Url(v.publicKey);
    const key = await crypto.subtle.importKey("raw", buf(pub), { name: "ECDSA", namedCurve: "P-256" }, false, [
      "verify",
    ]);
    const ok = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      buf(fromBase64Url(m[3]!)),
      new TextEncoder().encode(`${m[1]}.${m[2]}`),
    );
    expect(ok).toBe(true);
  });
});

describe("inscrição do aparelho", () => {
  it("só com sessão; valida o formato; mover o aparelho para outra conta apaga a antiga; limite por pessoa", async () => {
    await openRecruitment();
    const a = await register("10000050");
    const b = await register("10000051");
    const d = await device();
    expect((await a.client.get("/api/push/config")).json).toMatchObject({ enabled: true, subscribed: false });
    expect((await a.client.get("/api/push/config")).json.publicKey).toBeTruthy();
    expect(
      (await a.client.post("/api/push/subscribe", { endpoint: "http://inseguro.example/x", keys: d.keys })).status,
    ).toBe(400);
    expect(
      (await a.client.post("/api/push/subscribe", { endpoint: d.endpoint, keys: { p256dh: "x", auth: "y" } })).status,
    ).toBe(400);
    expect((await subscribe(a.client, d)).status).toBe(200);
    expect((await a.client.get(`/api/push/config?endpoint=${encodeURIComponent(d.endpoint)}`)).json.subscribed).toBe(
      true,
    );
    expect((await subscribe(b.client, d)).status).toBe(200); // o mesmo navegador entrou na outra conta
    expect(await rows("SELECT player_id FROM push_subscriptions")).toEqual([{ player_id: b.id }]);
    for (let i = 0; i < 10; i++) await subscribe(a.client, await device());
    expect(await rows("SELECT id FROM push_subscriptions WHERE player_id = ?", a.id)).toHaveLength(8);
    expect((await a.client.post("/api/push/unsubscribe", { endpoint: d.endpoint })).status).toBe(200);
    expect(await rows("SELECT id FROM push_subscriptions WHERE player_id = ?", b.id)).toHaveLength(1); // não mexe na conta alheia
  });
});

describe("envio (cron)", () => {
  it("aviso da equipe e acontecimento do jogador geram push CIFRADO e GENÉRICO, só para quem é o destinatário", async () => {
    const f = await setupFounder();
    const d = await device();
    expect((await subscribe(f.client, d)).status).toBe(200);
    const p = await register("10000060", { name: "Fulano da Silva", nick: "fulaninho" });
    const dp = await device();
    await subscribe(p.client, dp);
    const sent = fakePushService();

    await processPush(env as unknown as Bindings); // nada novo ainda (a migração zerou os cursores)
    const before = sent.length;

    // novo cadastro avisa a equipe (Fundador); aprovar avisa o jogador
    const another = await register("10000061", { name: "Beltrano Souza", nick: "beltra" });
    await f.client.post(`/api/staff/players/${p.id}/application`, { decision: "APPROVE", note: "ok" });
    await processPush(env as unknown as Bindings);
    expect(sent.length).toBeGreaterThan(before);
    const toFounder = sent.filter((s) => s.url === d.endpoint);
    const toPlayer = sent.filter((s) => s.url === dp.endpoint);
    expect(toFounder.length).toBeGreaterThan(0);
    expect(toPlayer).toHaveLength(1);
    for (const s of [...toFounder, ...toPlayer]) {
      expect(s.headers["Content-Encoding"]).toBe("aes128gcm");
      expect(s.headers["Authorization"]).toMatch(/^vapid t=.+, k=.+$/);
      expect(dec.decode(s.body)).not.toContain("Fulano"); // cifrado: nada legível no corpo
    }
    const staffMsg = JSON.parse(await d.open(toFounder[0]!.body));
    const playerMsg = JSON.parse(await dp.open(toPlayer[0]!.body));
    expect(staffMsg).toMatchObject({ title: "7DS E-SPORTS", url: "/gestao/notificacoes" });
    expect(playerMsg).toMatchObject({ title: "7DS E-SPORTS", url: "/painel" });
    for (const m of [staffMsg, playerMsg]) {
      const text = JSON.stringify(m);
      for (const secret of ["Fulano", "Beltrano", "fulaninho", "beltra", "10000060", "10000061", "7DS-C"])
        expect(text).not.toContain(secret);
    }
    // quem não tem inscrição não recebe; o cursor andou: rodar de novo não repete
    const count = sent.length;
    await processPush(env as unknown as Bindings);
    expect(sent.length).toBe(count);
    expect(another.id).toBeGreaterThan(0);
  });

  it("inscrição morta (404/410) é apagada; falhas seguidas apagam depois de 5; sucesso zera o contador", async () => {
    const f = await setupFounder();
    const d = await device();
    await subscribe(f.client, d);
    const sent = fakePushService(() => 410);
    await register("10000070");
    await processPush(env as unknown as Bindings);
    expect(sent.length).toBeGreaterThan(0);
    expect(await rows("SELECT id FROM push_subscriptions")).toHaveLength(0);

    await subscribe(f.client, d);
    fakePushService(() => 500);
    for (let i = 0; i < 4; i++) {
      await register(`1000008${i}`);
      await processPush(env as unknown as Bindings);
    }
    expect((await one("SELECT fail_count FROM push_subscriptions")).fail_count).toBe(4);
    fakePushService(() => 201);
    await register("10000090");
    await processPush(env as unknown as Bindings);
    expect(await one("SELECT fail_count, last_ok_at FROM push_subscriptions")).toMatchObject({ fail_count: 0 });
  });

  it("sem chaves VAPID o envio não faz nada (e o site continua igual)", async () => {
    await setupFounder();
    const sent = fakePushService();
    await register("10000095");
    const semChave = { ...(env as unknown as Bindings), VAPID_PUBLIC_KEY: undefined, VAPID_PRIVATE_KEY: undefined };
    expect(await processPush(semChave)).toEqual({ sent: 0 });
    expect(sent).toHaveLength(0);
  });

  it("respeita o limite por execução e continua o resto na seguinte", async () => {
    const f = await setupFounder();
    await subscribe(f.client, await device());
    const sent = fakePushService();
    const n = PUSH_MAX_SENDS_PER_RUN + 5;
    for (let i = 0; i < n; i++) await register(`2000${String(i).padStart(4, "0")}`);
    await processPush(env as unknown as Bindings);
    expect(sent.length).toBeLessThanOrEqual(PUSH_MAX_SENDS_PER_RUN);
    const first = sent.length;
    await processPush(env as unknown as Bindings);
    expect(sent.length).toBeGreaterThan(first);
  });
});
