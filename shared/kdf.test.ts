import { pbkdf2Sync } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { KDF_ITERATIONS, KEY_LENGTH_CHARS } from "./constants";
import { KdfUnsupportedError, deriveKey, toBase64Url } from "./kdf";

describe("deriveKey", () => {
  it("vetor fixo: senha e UID de teste geram a chave esperada (600.000 iterações)", async () => {
    expect(KDF_ITERATIONS).toBe(600_000);
    const key = await deriveKey("senha-de-teste-bem-longa", "10000001");
    expect(key).toBe("aXf_NObiwypSiVgyjMVgqhpPIhk9VoWmZU_aJ_rhbCs");
    expect(key).toHaveLength(KEY_LENGTH_CHARS);
  });

  it("bate com o PBKDF2 do Node (implementação independente) e normaliza NFKC", async () => {
    const password = "açaí ① longa senha demais";
    const expected = pbkdf2Sync(password.normalize("NFKC"), "team7ds:v1:10000001", 1000, 32, "sha256").toString(
      "base64url",
    );
    expect(await deriveKey(password, "10000001", 1000)).toBe(expected);
    // "①" (U+2460) vira "1" em NFKC: as duas formas geram a mesma chave.
    expect(await deriveKey("açaí 1 longa senha demais", "10000001", 1000)).toBe(expected);
  });

  it("o UID entra no sal: mesma senha, UID diferente, chave diferente", async () => {
    const a = await deriveKey("mesma senha longa", "10000001", 1000);
    const b = await deriveKey("mesma senha longa", "10000002", 1000);
    expect(a).not.toBe(b);
  });

  it("a saída é base64url sem preenchimento", () => {
    expect(toBase64Url(new Uint8Array([251, 255, 254]))).toBe("-__-");
    expect(toBase64Url(new Uint8Array([1]))).toBe("AQ");
  });
});

describe("sem crypto.subtle", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("falha com KdfUnsupportedError, nunca enviando a senha em claro", async () => {
    vi.stubGlobal("crypto", {});
    await expect(deriveKey("qualquer senha longa", "10000001", 1000)).rejects.toBeInstanceOf(KdfUnsupportedError);
  });
});
