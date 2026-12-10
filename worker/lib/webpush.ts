// Web Push (RFC 8030 + criptografia aes128gcm da RFC 8291 + VAPID da RFC 8292) só com WebCrypto: roda no Worker sem dependências.
// O texto enviado é sempre genérico; quem monta a mensagem (jobs/push.ts) nunca coloca dado pessoal aqui.
import { toBase64Url } from "../../shared/kdf";

const enc = new TextEncoder();

export interface VapidKeys {
  /** Chave pública, ponto P-256 não comprimido (65 bytes) em base64url. */
  publicKey: string;
  /** Parte privada `d` do par P-256 (32 bytes) em base64url. */
  privateKey: string;
  /** `mailto:` ou `https:` de contato do remetente (exigido pelo VAPID). */
  subject: string;
}

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export function fromBase64Url(v: string): Uint8Array {
  const b64 = v.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (v.length % 4)) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const concat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};

const buf = (u: Uint8Array): ArrayBuffer => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", buf(ikm), "HKDF", false, ["deriveBits"]);
  return new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "HKDF", hash: "SHA-256", salt: buf(salt), info: buf(info) },
      key,
      length * 8,
    ),
  );
}

/** Cifra o conteúdo para o aparelho (um único registro; limite de ~3,9 KB, de sobra para o texto genérico). */
export async function encryptPayload(target: PushTarget, payload: Uint8Array): Promise<Uint8Array> {
  const uaPublic = fromBase64Url(target.p256dh);
  const authSecret = fromBase64Url(target.auth);
  if (uaPublic.length !== 65 || uaPublic[0] !== 4 || authSecret.length !== 16) throw new Error("inscrição inválida");
  if (payload.length > 3800) throw new Error("conteúdo grande demais");

  const pair = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
    "deriveBits",
  ])) as CryptoKeyPair;
  const asPublic = new Uint8Array((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer);
  const uaKey = await crypto.subtle.importKey("raw", buf(uaPublic), { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits(
      // o runtime aceita `public`; os tipos do Workers só conhecem o apelido `$public`
      { name: "ECDH", public: uaKey } as unknown as SubtleCryptoDeriveKeyAlgorithm,
      pair.privateKey,
      256,
    ),
  );

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const keyInfo = concat(enc.encode("WebPush: info\0"), uaPublic, asPublic);
  const ikm = await hkdf(authSecret, shared, keyInfo, 32);
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);

  const aes = await crypto.subtle.importKey("raw", buf(cek), "AES-GCM", false, ["encrypt"]);
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: buf(nonce) }, aes, buf(concat(payload, new Uint8Array([2])))),
  );
  const header = new Uint8Array(21);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = 65;
  return concat(header, asPublic, cipher);
}

/** Cabeçalho `Authorization` do VAPID (JWT ES256 válido por 12 h) para o servidor de push do navegador. */
export async function vapidAuthorization(endpoint: string, v: VapidKeys, nowMs = Date.now()): Promise<string> {
  const pub = fromBase64Url(v.publicKey);
  if (pub.length !== 65) throw new Error("chave pública VAPID inválida");
  const key = await crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      x: toBase64Url(pub.slice(1, 33)),
      y: toBase64Url(pub.slice(33, 65)),
      d: v.privateKey,
    },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const head = toBase64Url(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = toBase64Url(
    enc.encode(
      JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(nowMs / 1000) + 12 * 3600, sub: v.subject }),
    ),
  );
  const sig = new Uint8Array(
    await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(`${head}.${claims}`)),
  );
  return `vapid t=${head}.${claims}.${toBase64Url(sig)}, k=${v.publicKey}`;
}

/** Envia um aviso. Devolve o status HTTP do servidor de push (201 = aceito; 404/410 = inscrição morta; 0 = falha de rede). */
export async function sendWebPush(
  target: PushTarget,
  payload: Record<string, string>,
  vapid: VapidKeys,
  fetchImpl: typeof fetch = fetch,
): Promise<number> {
  const body = await encryptPayload(target, enc.encode(JSON.stringify(payload)));
  try {
    const res = await fetchImpl(target.endpoint, {
      method: "POST",
      headers: {
        Authorization: await vapidAuthorization(target.endpoint, vapid),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: "86400",
        Urgency: "normal",
      },
      body: buf(body),
      signal: AbortSignal.timeout(10_000),
    });
    return res.status;
  } catch {
    return 0;
  }
}

export function vapidFromEnv(env: {
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
}): VapidKeys | null {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return null;
  return {
    publicKey: env.VAPID_PUBLIC_KEY,
    privateKey: env.VAPID_PRIVATE_KEY,
    subject: env.VAPID_SUBJECT || "https://team7ds.pages.dev",
  };
}
