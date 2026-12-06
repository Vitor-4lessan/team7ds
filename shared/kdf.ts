import { KDF_ITERATIONS, KDF_SALT_PREFIX } from "./constants";

export class KdfUnsupportedError extends Error {
  constructor() {
    super("crypto.subtle indisponível");
    this.name = "KdfUnsupportedError";
  }
}

export function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Deriva a chave que o servidor recebe no lugar da senha.
 * chave = PBKDF2-HMAC-SHA-256(NFKC(senha) em UTF-8, sal = "team7ds:v1:" + uid, 600.000 iterações, 32 bytes), em base64url.
 * O parâmetro `iterations` existe só para testes; o site usa sempre o padrão.
 */
export async function deriveKey(password: string, uid: string, iterations: number = KDF_ITERATIONS): Promise<string> {
  const subtle = typeof crypto === "undefined" ? undefined : crypto.subtle;
  if (!subtle) throw new KdfUnsupportedError();
  const enc = new TextEncoder();
  const material = await subtle.importKey("raw", enc.encode(password.normalize("NFKC")), "PBKDF2", false, [
    "deriveBits",
  ]);
  const bits = await subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: enc.encode(KDF_SALT_PREFIX + uid), iterations },
    material,
    256,
  );
  return toBase64Url(new Uint8Array(bits));
}
