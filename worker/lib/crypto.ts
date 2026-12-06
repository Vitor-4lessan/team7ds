import { toBase64Url } from "../../shared/kdf";

const enc = new TextEncoder();

export { toBase64Url };

export function randomBytes(length: number): Uint8Array {
  const out = new Uint8Array(length);
  crypto.getRandomValues(out);
  return out;
}

export function randomToken(bytes = 32): string {
  return toBase64Url(randomBytes(bytes));
}

export function toHex(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let out = "";
  for (const b of arr) out += b.toString(16).padStart(2, "0");
  return out;
}

export async function sha256Hex(value: string): Promise<string> {
  return toHex(await crypto.subtle.digest("SHA-256", enc.encode(value)));
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
}

export async function hmacSha256(secret: string, message: string): Promise<Uint8Array> {
  const key = await hmacKey(secret);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(message)));
}

export async function hmacHex(secret: string, message: string): Promise<string> {
  return toHex(await hmacSha256(secret, message));
}

/** Comparação em tempo constante (independe de onde as strings diferem). */
export function timingSafeEqual(a: string, b: string): boolean {
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  const len = Math.max(x.length, y.length);
  for (let i = 0; i < len; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

/** auth_hash = HMAC-SHA-256(PEPPER, auth_salt ‖ chave), em base64url. */
export async function hashKey(pepper: string, salt: string, key: string): Promise<string> {
  return toBase64Url(await hmacSha256(pepper, `${salt}.${key}`));
}

export function newSalt(): string {
  return toBase64Url(randomBytes(16));
}

/** IP guardado só como HMAC(PEPPER, "ip:" + IP). */
export async function hashIp(pepper: string, ip: string): Promise<string> {
  return toBase64Url((await hmacSha256(pepper, `ip:${ip}`)).slice(0, 18));
}

export async function sessionHash(token: string): Promise<string> {
  return sha256Hex(token);
}
