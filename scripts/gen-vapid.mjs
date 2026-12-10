// Gera o par de chaves VAPID (push no navegador). Rode UMA vez, na sua máquina.
//   node scripts/gen-vapid.mjs
// Mostra duas linhas. A PÚBLICA pode aparecer em qualquer lugar; a PRIVADA é um SEGREDO: guarde-a só no .dev.vars (local) e no
// Cloudflare (npx wrangler secret put VAPID_PRIVATE_KEY), nunca no Git nem em conversa.
import { webcrypto as c } from "node:crypto";

const b64url = (buf) => Buffer.from(buf).toString("base64url");
const pair = await c.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const jwk = await c.subtle.exportKey("jwk", pair.privateKey);
const pub = new Uint8Array(await c.subtle.exportKey("raw", pair.publicKey));
console.log(`VAPID_PUBLIC_KEY=${b64url(pub)}`);
console.log(`VAPID_PRIVATE_KEY=${jwk.d}`);
console.log("VAPID_SUBJECT=mailto:seu-email@exemplo.com   (ou https://team7ds.pages.dev)");
