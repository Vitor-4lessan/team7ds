// Monta, a partir do build (`vite build`), as duas pastas de PRODUÇÃO — sem repetir configuração:
//
//   dist/pages/  → projeto Pages "team7ds" (https://team7ds.pages.dev): site (arquivos estáticos) + API (/api/*, `_worker.js`)
//   dist/cron/   → Worker "team7ds-cron": só os 3 crons (o Pages não tem Cron Triggers), sem URL pública
//
// A fonte única de configuração é wrangler.jsonc (ID do banco D1, data de compatibilidade e horários dos crons); os arquivos
// wrangler.jsonc gerados dentro de dist/ nunca são editados à mão.
//
// Também resolve o `.dev.vars` dentro de dist/: o plugin do Vite o copia para dist/team7ds (serve ao `vite preview`).
// Aqui ele é APAGADO de dist e, antes de terminar, o script confere que nada dentro de dist/pages e dist/cron contém
// arquivos de segredo ou os valores do seu .dev.vars (só os NOMES dos arquivos aparecem na saída, nunca valores).
//
// Uso:  node scripts/assemble-deploy.mjs [--require-real-db]
//   --require-real-db  recusa montar se wrangler.jsonc ainda tem o ID de banco de marcação (zeros) — usado pelos deploys.
import { build } from "esbuild";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const dist = path.join(root, "dist");
const requireRealDb = process.argv.includes("--require-real-db");
const GENERATED =
  "// GERADO por scripts/assemble-deploy.mjs a partir de wrangler.jsonc — não edite (é refeito a cada build).\n";
const PLACEHOLDER_DB = "00000000-0000-0000-0000-000000000000";

const fail = (msg) => {
  console.error(`\n✖ ${msg}\n`);
  process.exit(1);
};

/** Lê JSON com comentários e vírgulas finais, como o wrangler.jsonc. */
function parseJsonc(text) {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
    } else if (c === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end === -1 ? text.length : end + 2;
    } else {
      out += c;
      i++;
    }
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
}

const walk = (dir, out = []) => {
  for (const n of readdirSync(dir)) {
    const p = path.join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
};
const isSecretFile = (p) => /(^|[\\/])(\.dev\.vars[^\\/]*|\.env[^\\/]*)$/.test(p) && !/\.example$/.test(p);

main().catch((e) => fail(e instanceof Error ? e.message : String(e)));

async function main() {
  const clientDir = path.join(dist, "client");
  if (!existsSync(path.join(clientDir, "index.html"))) fail("dist/client não existe: rode `npm run build` antes.");

  const cfg = parseJsonc(readFileSync(path.join(root, "wrangler.jsonc"), "utf8"));
  const d1 = cfg.d1_databases?.find((d) => d.binding === "DB");
  if (!d1) fail('wrangler.jsonc precisa de um d1_databases com binding "DB".');
  if (requireRealDb && (!d1.database_id || d1.database_id === PLACEHOLDER_DB)) {
    fail(
      "wrangler.jsonc ainda tem o database_id de marcação (zeros). Cole o ID real mostrado por `npx wrangler d1 create team7ds-db` (ou `npx wrangler d1 list`).",
    );
  }
  const crons = cfg.triggers?.crons ?? [];
  if (crons.length === 0) fail("wrangler.jsonc não declara nenhum cron.");
  const d1Out = [{ binding: "DB", database_name: d1.database_name, database_id: d1.database_id }];
  const flags = cfg.compatibility_flags ?? [];

  // 1) `.dev.vars` (e .env) não ficam em dist/ — o plugin do Vite os copia só para o `vite preview`
  const removed = [];
  if (existsSync(dist)) {
    for (const f of walk(dist)) {
      if (isSecretFile(f)) {
        rmSync(f);
        removed.push(path.relative(root, f));
      }
    }
  }

  // 1b) O build do Vite deixa .wrangler/deploy/config.json redirecionando o wrangler para dist/team7ds (modelo de Worker único).
  // Ele atrapalha o deploy em duas partes (o wrangler recusa configurações de pastas filhas) e deixaria de valer de qualquer forma.
  const redirect = path.join(root, ".wrangler", "deploy", "config.json");
  if (existsSync(redirect)) rmSync(redirect);

  // 2) Pages: site + API
  const pagesRoot = path.join(dist, "pages");
  const site = path.join(pagesRoot, "site");
  rmSync(pagesRoot, { recursive: true, force: true });
  mkdirSync(site, { recursive: true });
  cpSync(clientDir, site, {
    recursive: true,
    filter: (src) => !/[\\/](\.assetsignore|wrangler\.json)$/.test(src) && !isSecretFile(src),
  });
  const bundle = (entry, outfile) =>
    build({
      entryPoints: [path.join(root, entry)],
      outfile,
      bundle: true,
      format: "esm",
      platform: "neutral",
      target: "es2023",
      conditions: ["workerd", "worker", "browser"],
      mainFields: ["module", "main"],
      tsconfigRaw: "{}",
      legalComments: "none",
      logLevel: "warning",
    });
  await bundle("worker/pages-entry.ts", path.join(site, "_worker.js"));
  // O Pages só chama o código em /api/*; o resto (site, SPA) é servido direto, sem consumir requisições do Worker.
  writeFileSync(
    path.join(site, "_routes.json"),
    JSON.stringify({ version: 1, include: ["/api/*"], exclude: [] }, null, 2) + "\n",
  );
  const pagesConfig = {
    name: "team7ds",
    pages_build_output_dir: "./site",
    compatibility_date: cfg.compatibility_date,
    ...(flags.length ? { compatibility_flags: flags } : {}),
    d1_databases: d1Out,
  };
  writeFileSync(path.join(pagesRoot, "wrangler.jsonc"), GENERATED + JSON.stringify(pagesConfig, null, 2) + "\n");

  // 3) Worker de cron
  const cronRoot = path.join(dist, "cron");
  rmSync(cronRoot, { recursive: true, force: true });
  mkdirSync(cronRoot, { recursive: true });
  await bundle("worker/cron-entry.ts", path.join(cronRoot, "index.js"));
  const cronConfig = {
    name: "team7ds-cron",
    main: "./index.js",
    compatibility_date: cfg.compatibility_date,
    ...(flags.length ? { compatibility_flags: flags } : {}),
    workers_dev: false,
    preview_urls: false,
    d1_databases: d1Out,
    triggers: { crons },
    observability: { enabled: true },
  };
  writeFileSync(path.join(cronRoot, "wrangler.jsonc"), GENERATED + JSON.stringify(cronConfig, null, 2) + "\n");

  // 4) Conferência final: nada sensível dentro do que vai para a Cloudflare
  const problems = [];
  const secretValues = [];
  const devVars = path.join(root, ".dev.vars");
  if (existsSync(devVars)) {
    for (const line of readFileSync(devVars, "utf8").split(/\r?\n/)) {
      const m = /^\s*[A-Za-z_][A-Za-z0-9_]*\s*=\s*(.*)$/.exec(line);
      const v = m?.[1]?.trim().replace(/^(['"`])(.*)\1$/, "$2") ?? "";
      if (v.length >= 8) secretValues.push(v);
    }
  }
  for (const f of [...walk(pagesRoot), ...walk(cronRoot)]) {
    const rel = path.relative(root, f);
    if (isSecretFile(f)) problems.push(`${rel}: arquivo de segredo`);
    if (/\.map$/.test(f)) problems.push(`${rel}: source map`);
    const text = readFileSync(f, "utf8");
    for (const v of secretValues) if (text.includes(v)) problems.push(`${rel}: contém um valor do seu .dev.vars`);
  }
  if (problems.length) fail(`Conferência de segredos falhou:\n  - ${problems.join("\n  - ")}`);

  const count = (d) => walk(d).length;
  console.log(
    JSON.stringify(
      {
        ok: true,
        pages: { dir: "dist/pages", files: count(pagesRoot), routes: ["/api/*"] },
        cron: { dir: "dist/cron", crons },
        devVarsRemovedFromDist: removed,
        secretValuesChecked: secretValues.length,
      },
      null,
      2,
    ),
  );
}
