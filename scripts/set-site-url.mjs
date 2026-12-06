// Troca o endereço público do site em todos os lugares que o repetem (use se o Cloudflare der um endereço diferente de
// https://team7ds.pages.dev, por exemplo "team7ds-abc.pages.dev", ou ao passar para um domínio próprio). O endereço atual é lido
// de SITE_URL em src/content/site.ts:
//   node scripts/set-site-url.mjs https://team7ds-abc.pages.dev
// Arquivos: src/content/site.ts, index.html, public/robots.txt, public/sitemap.xml, e a API_URL citada em bot/.env.example.
// Depois rode `npm run test:all` (o teste worker/test-node/seo.test.ts confere que tudo ficou igual) e `npm run deploy`.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const arg = process.argv[2] ?? "";
let url;
try {
  url = new URL(arg);
} catch {
  console.error("Uso: node scripts/set-site-url.mjs https://seu-endereco.pages.dev");
  process.exit(1);
}
if (url.protocol !== "https:" || url.pathname !== "/" || url.search || url.hash) {
  console.error("Informe só o endereço com https:// e sem caminho (exemplo: https://team7ds.pages.dev).");
  process.exit(1);
}
const next = url.origin;
const files = ["src/content/site.ts", "index.html", "public/robots.txt", "public/sitemap.xml", "bot/.env.example"];
const siteTs = readFileSync(path.join(root, "src/content/site.ts"), "utf8");
const current = /SITE_URL\s*=\s*"(https:\/\/[^"/]+)"/.exec(siteTs)?.[1];
if (!current) {
  console.error("Não achei SITE_URL em src/content/site.ts.");
  process.exit(1);
}
let changed = 0;
for (const f of files) {
  const p = path.join(root, f);
  if (!existsSync(p)) continue;
  const before = readFileSync(p, "utf8");
  const after = before.split(current).join(next);
  if (after !== before) {
    writeFileSync(p, after);
    changed++;
    console.log(`atualizado: ${f}`);
  }
}
console.log(changed ? `Pronto: endereço ${next}` : `Nada a mudar (já está ${next}).`);
