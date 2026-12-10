// Verificação estática SEM dependências instaladas: arquivos, imports relativos, migrações, scripts, segredos e paridade
// entre o catálogo de permissões do TypeScript e o do SQL. Saída: JSON em stdout (+ código de saída 1 se houver erro).
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const errors = [];
const warnings = [];
const err = (m) => errors.push(m);
const read = (p) => readFileSync(path.join(root, p), "utf8");
const exists = (p) => existsSync(path.join(root, p));

function walk(dir, out = []) {
  for (const name of readdirSync(path.join(root, dir))) {
    if (["node_modules", ".git", "dist", "e2e-results", ".wrangler", "coverage"].includes(name)) continue;
    const rel = path.posix.join(dir, name);
    const st = statSync(path.join(root, rel));
    if (st.isDirectory()) walk(rel, out);
    else out.push(rel);
  }
  return out;
}
const files = walk(".");

// 1. arquivos obrigatórios
const required = [
  "package.json",
  "wrangler.jsonc",
  "wrangler.test.jsonc",
  "tsconfig.json",
  "vitest.config.ts",
  "vitest.node.config.ts",
  "migrations/0000_init.sql",
  "migrations/0001_integrity.sql",
  "migrations/0002_roles_divisions_discord_notifications.sql",
  "migrations/0003_events_type_idx.sql",
  "worker/index.ts",
  "worker/handlers.ts",
  "worker/pages-entry.ts",
  "worker/cron-entry.ts",
  "scripts/assemble-deploy.mjs",
  "scripts/deploy.mjs",
  "src/content/legal.ts",
  "src/content/site.ts",
  "src/lib/seo.ts",
  "public/robots.txt",
  "public/sitemap.xml",
  "public/og-image.jpg",
  "public/_headers",
  "scripts/set-site-url.mjs",
  "worker/app.ts",
  "shared/constants.ts",
  "shared/schemas.ts",
  "sheets/Code.gs",
  "sheets/appsscript.json",
  "bot/package.json",
  "bot/src/index.ts",
  "e2e/run.mjs",
  "scripts/debug-full.mjs",
  "scripts/check-migrations.mjs",
  ".gitignore",
];
for (const f of required) if (!exists(f)) err(`arquivo obrigatório ausente: ${f}`);

// 2. imports relativos (ts/tsx/mjs) apontam para arquivos reais
const EXTS = ["", ".ts", ".tsx", ".js", ".mjs", ".json", ".css", "/index.ts", "/index.tsx", "/index.js"];
const importRe =
  /(?:import|export)\s+(?:type\s+)?(?:[^'"]*?\sfrom\s+)?["'](\.{1,2}\/[^"']+)["']|import\(\s*["'](\.{1,2}\/[^"']+)["']\s*\)/g;
for (const f of files.filter((x) => /\.(ts|tsx|mjs)$/.test(x) && !x.endsWith(".d.ts"))) {
  const src = read(f);
  let m;
  while ((m = importRe.exec(src))) {
    const spec = (m[1] ?? m[2]).split("?")[0];
    const base = path.posix.normalize(path.posix.join(path.posix.dirname(f), spec));
    if (!EXTS.some((e) => exists(base + e) && statSync(path.join(root, base + e)).isFile()))
      err(`import quebrado em ${f}: ${spec}`);
  }
}

// 3. migrações: sequência sem buracos, nomes e blocos
const migs = readdirSync(path.join(root, "migrations"))
  .filter((f) => /\.sql$/.test(f))
  .sort();
migs.forEach((f, i) => {
  if (!f.startsWith(String(i).padStart(4, "0") + "_"))
    err(`migração fora de sequência: ${f} (esperado prefixo ${String(i).padStart(4, "0")})`);
});
for (const f of migs)
  if (/\bDROP\s+TABLE\s+players\b/i.test(read(`migrations/${f}`)) && !/_mig_bk_/.test(read(`migrations/${f}`)))
    err(`${f}: DROP TABLE players sem backup dos filhos (CASCADE apagaria dados no D1)`);

// 4. paridade catálogo TS x SQL
const c = read("shared/constants.ts");
const arr = (name) => {
  const m = c.match(new RegExp(`export const ${name} = \\[([\\s\\S]*?)\\] as const;`));
  return m ? [...m[1].matchAll(/"([A-Za-z_]+)"/g)].map((x) => x[1]) : [];
};
// Migrações posteriores podem redefinir um CHECK: lê todas e vale a última definição.
const sql = migs.map((f) => read(`migrations/${f}`)).join("\n");
for (const [name, table] of [
  ["ADMIN_PERMISSIONS", "apd_code_ck"],
  ["SUBADMIN_PERMISSIONS", "dsg_code_ck"],
  ["NOTIFICATION_TYPES", "notif_type_ck"],
  ["DISCORD_JOB_KINDS", "dob_kind_ck"],
]) {
  const ts = arr(name).sort().join(",");
  const m = [...sql.matchAll(new RegExp(`CONSTRAINT "${table}" CHECK\\("[a-z_]+" IN \\(([^)]*)\\)`, "g"))].at(-1);
  const db = m
    ? [...m[1].matchAll(/'([A-Za-z_]+)'/g)]
        .map((x) => x[1])
        .sort()
        .join(",")
    : "";
  if (!ts || ts !== db) err(`catálogo ${name} difere do CHECK ${table} da migração`);
}

// 5. scripts do package.json exigidos
const pkg = JSON.parse(read("package.json"));
for (const s of [
  "typecheck",
  "lint",
  "format:check",
  "test",
  "test:node",
  "test:site",
  "typecheck:e2e",
  "e2e",
  "build",
  "debug:full",
])
  if (!pkg.scripts?.[s]) err(`script ausente no package.json: ${s}`);
if (!exists("package-lock.json")) warnings.push("package-lock.json ausente (npm ci não funcionará)");
if (!exists("bot/package-lock.json"))
  warnings.push("bot/package-lock.json ausente (instalação do bot não é reprodutível)");

// 6. segredos: nenhum token/chave real versionado
const secretPatterns = [
  /[MNO][A-Za-z\d]{23,25}\.[\w-]{6}\.[\w-]{27,}/,
  /-----BEGIN (RSA |EC )?PRIVATE KEY-----/,
  /AKIA[0-9A-Z]{16}/,
  /\b(?:sk|pk)_live_[A-Za-z0-9]{16,}/,
];
for (const f of files) {
  if (/\.(png|jpg|jpeg|webp|ico|woff2?|zip|lock)$/.test(f) || f.includes("package-lock")) continue;
  let src;
  try {
    src = read(f);
  } catch {
    continue;
  }
  for (const re of secretPatterns) if (re.test(src)) err(`possível segredo em ${f}`);
}
if (files.some((f) => /(^|\/)\.dev\.vars$|(^|\/)\.env$/.test(f)))
  err("arquivo de segredos local (.dev.vars/.env) dentro do projeto");
const wr = read("wrangler.jsonc");
if (!/"database_id"\s*:\s*"0{8}-0{4}-0{4}-0{4}-0{12}"/.test(wr))
  warnings.push("wrangler.jsonc: database_id não é o valor de marcação (zeros) — confira antes de publicar");

// 7. nenhuma regra antiga (MODERATOR / /api/mod) restante no código-fonte
const legacy = [/["']MODERATOR["']/, /\/api\/mod\b/, /["']\/mod\//, /moderatorSchema/, /adminCanToggle/];
for (const f of files.filter(
  (x) =>
    /^(worker|shared|src|bot\/src|sheets|scripts)\//.test(x) &&
    /\.(ts|tsx|mjs|gs)$/.test(x) &&
    !x.includes("verify-files") &&
    !x.includes("test-node/migration.test") &&
    !x.includes("check-migrations") &&
    !x.includes("sheets/Code.gs") &&
    !x.includes("sheets/code.test.ts") &&
    !x.includes("worker/test/permissions.test.ts") /* mapeamento de dados legados e asserções negativas */,
)) {
  const src = read(f);
  for (const re of legacy) if (re.test(src)) err(`regra antiga (${re}) ainda presente em ${f}`);
}

console.log(
  JSON.stringify(
    { ok: errors.length === 0, checked: { files: files.length, migrations: migs.length }, errors, warnings },
    null,
    2,
  ),
);
process.exit(errors.length ? 1 : 0);
