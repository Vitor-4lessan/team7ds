// Publica (ou testa localmente) as pastas montadas por scripts/assemble-deploy.mjs.
//
//   node scripts/deploy.mjs site     → projeto Pages "team7ds"  (https://team7ds.pages.dev): site + API
//   node scripts/deploy.mjs cron     → Worker "team7ds-cron": só os 3 crons
//   node scripts/deploy.mjs preview  → roda o Pages localmente (banco e .dev.vars locais; nada é publicado)
//
// Por que copiar para uma pasta temporária: dentro do projeto o wrangler "sobe" procurando outros wrangler.jsonc e .dev.vars
// (o do projeto tem `assets` sem diretório e os seus segredos locais) e se confunde. Numa pasta temporária ele enxerga só a
// configuração gerada, e o seu .dev.vars nunca chega perto do que é enviado (apenas o `preview` o copia, para testar localmente).
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const target = process.argv[2];
const fail = (m) => {
  console.error(`\n✖ ${m}\n`);
  process.exit(1);
};
if (!["site", "cron", "preview"].includes(target ?? "")) fail("Uso: node scripts/deploy.mjs site | cron | preview");

const wrangler = path.join(root, "node_modules", "wrangler", "bin", "wrangler.js");
if (!existsSync(wrangler)) fail("wrangler não está instalado: rode `npm install`.");
const src = path.join(root, "dist", target === "cron" ? "cron" : "pages");
if (!existsSync(path.join(src, "wrangler.jsonc")))
  fail("Pasta de deploy ausente: rode `npm run build:deploy` (ou `npm run build`) antes.");

const work = mkdtempSync(path.join(tmpdir(), `team7ds-${target}-`));
let code = 1;
try {
  cpSync(src, work, { recursive: true });
  let args;
  if (target === "site") args = ["pages", "deploy", "--project-name", "team7ds", "--branch", "main"];
  else if (target === "cron") args = ["deploy"];
  else {
    const vars = path.join(root, ".dev.vars");
    if (existsSync(vars)) cpSync(vars, path.join(work, ".dev.vars"));
    args = ["pages", "dev", "--port", "8788", "--persist-to", path.join(root, ".wrangler", "state")];
  }
  const r = spawnSync(process.execPath, [wrangler, ...args], { cwd: work, stdio: "inherit" });
  code = r.status ?? 1;
} finally {
  rmSync(work, { recursive: true, force: true });
}
process.exit(code);
