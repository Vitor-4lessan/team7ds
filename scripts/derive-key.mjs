// Deriva a "chave" que a API recebe no lugar da senha (mesma conta de shared/kdf.ts):
// PBKDF2-HMAC-SHA-256(NFKC(senha), sal = "team7ds:v1:" + UID, 600.000 iterações, 32 bytes) em base64url.
// Uso (PowerShell):  node scripts/derive-key.mjs 10000001
// A senha é pedida no terminal e nunca é gravada nem mostrada; a saída é só a chave.
import { pbkdf2Sync } from "node:crypto";
import { createInterface } from "node:readline";

const uid = process.argv[2];
if (!uid || !/^[0-9]{8,12}$/.test(uid)) {
  console.error("Uso: node scripts/derive-key.mjs <UID de 8 a 12 dígitos>");
  process.exit(1);
}

function ask() {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stderr, terminal: true });
    rl._writeToOutput = (s) => {
      if (s.includes("Senha:")) process.stderr.write(s);
    }; // não ecoa o que é digitado
    rl.question("Senha: ", (a) => {
      rl.close();
      process.stderr.write("\n");
      resolve(a);
    });
  });
}

const password = process.env.T7DS_PASSWORD ?? (await ask()); // T7DS_PASSWORD só para testes automatizados
const key = pbkdf2Sync(
  Buffer.from(password.normalize("NFKC"), "utf8"),
  Buffer.from(`team7ds:v1:${uid}`, "utf8"),
  600_000,
  32,
  "sha256",
);
console.log(key.toString("base64url"));
