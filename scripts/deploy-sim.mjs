// Simulação de deploy SEM publicar nada e SEM credenciais, sobre as pastas montadas por `npm run build`:
//   dist/pages → projeto Pages "team7ds" (site + API em /api/*)      dist/cron → Worker "team7ds-cron" (só os 3 crons)
// O Worker de cron passa por `wrangler deploy --dry-run`; o Pages não tem dry-run, então a pasta é conferida arquivo a arquivo.
// Limites do plano GRATUITO (developers.cloudflare.com/workers/platform/limits, developers.cloudflare.com/pages/platform/limits).
// Uso: npm run build && npm run deploy:sim   (saída JSON; código 1 se algo falhar).
// NÃO valida: aceitação real pela Cloudflare (cron em produção, bindings, tempo de startup), nem D1 remoto.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";

const root = path.resolve(import.meta.dirname, "..");
const LIMITS = {
  workerGzipBytes: 3 * 1024 * 1024,
  assetFiles: 20_000,
  assetFileBytes: 25 * 1024 * 1024,
  crons: 5,
  envVars: 64,
};
const checks = [];
const ok = (name, pass, detail = "") => checks.push({ name, pass: Boolean(pass), detail });
const walk = (dir, out = []) => {
  for (const n of readdirSync(dir)) {
    const p = path.join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
};
const kib = (n) => `${(n / 1024).toFixed(1)} KiB`;

const pagesDir = path.join(root, "dist/pages");
const siteDir = path.join(pagesDir, "site");
const cronDir = path.join(root, "dist/cron");
if (!existsSync(path.join(siteDir, "_worker.js")) || !existsSync(path.join(cronDir, "index.js"))) {
  console.log(JSON.stringify({ ok: false, error: "build ausente: rode `npm run build` antes" }));
  process.exit(1);
}
/** wrangler.jsonc gerado: um JSON com uma linha de comentário no topo. */
const readGenerated = (f) =>
  JSON.parse(
    readFileSync(f, "utf8")
      .split(/\r?\n/)
      .filter((l) => !l.trim().startsWith("//"))
      .join("\n"),
  );
const cronCfg = readGenerated(path.join(cronDir, "wrangler.jsonc"));
const pagesCfg = readGenerated(path.join(pagesDir, "wrangler.jsonc"));

// 1. Worker de cron: o wrangler aceita a configuração e empacota (dry-run: nada é enviado). Roda numa cópia fora do projeto,
// como o deploy real (scripts/deploy.mjs), para o wrangler não "subir" e misturar com o wrangler.jsonc do projeto.
const tmp = mkdtempSync(path.join(tmpdir(), "team7ds-sim-"));
let dryOut = "";
let dryStatus = 1;
try {
  cpSync(cronDir, path.join(tmp, "cron"), { recursive: true });
  const dry = spawnSync(
    process.execPath,
    [
      path.join(root, "node_modules/wrangler/bin/wrangler.js"),
      "deploy",
      "--dry-run",
      "--outdir",
      path.join(tmp, "out"),
    ],
    { cwd: path.join(tmp, "cron"), encoding: "utf8", timeout: 180_000 },
  );
  dryOut = `${dry.stdout}\n${dry.stderr}`;
  dryStatus = dry.status ?? 1;
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
ok(
  "Worker de cron: wrangler deploy --dry-run termina sem erro",
  dryStatus === 0,
  dryStatus === 0 ? "" : dryOut.slice(-400),
);
ok(
  "Worker de cron: dry-run lista o binding D1 e termina em 'exiting now'",
  /env\.DB/.test(dryOut) && /dry-run: exiting now/.test(dryOut),
);
ok(
  "Worker de cron: sem URL pública (workers_dev e preview_urls desligados)",
  cronCfg.workers_dev === false && cronCfg.preview_urls === false,
);

// 2. tamanho do Worker (Pages Functions e cron) e dos arquivos do site
const pagesWorker = readFileSync(path.join(siteDir, "_worker.js"));
const cronWorker = readFileSync(path.join(cronDir, "index.js"));
for (const [nome, buf] of [
  ["Pages (_worker.js)", pagesWorker],
  ["cron (index.js)", cronWorker],
]) {
  const gz = gzipSync(buf).length;
  ok(
    `${nome}: abaixo de 3 MiB comprimido (limite do plano gratuito)`,
    gz < LIMITS.workerGzipBytes,
    `${kib(buf.length)} (gzip ${kib(gz)})`,
  );
}
const assets = walk(siteDir).filter((f) => !/[\\/]_(worker\.js|routes\.json|headers)$/.test(f));
ok("site: menos de 20.000 arquivos", assets.length < LIMITS.assetFiles, String(assets.length));
const biggest = assets.map((f) => ({ f: path.relative(siteDir, f), n: statSync(f).size })).sort((a, b) => b.n - a.n)[0];
ok(
  "site: nenhum arquivo acima de 25 MiB",
  !biggest || biggest.n < LIMITS.assetFileBytes,
  biggest ? `${biggest.f} ${kib(biggest.n)}` : "",
);

// 3. crons (só o Worker de cron os tem)
const crons = cronCfg.triggers?.crons ?? [];
ok(
  `crons: no máximo ${LIMITS.crons} (o limite do plano gratuito é POR CONTA, não por Worker)`,
  crons.length <= LIMITS.crons,
  `${crons.length} usados por este Worker: ${crons.join(" | ")}`,
);
const fieldOk = (s, min, max) =>
  s.split(",").every((p) => {
    const m = /^(\*|\d+(-\d+)?)(\/\d+)?$/.exec(p);
    if (!m) return false;
    return (
      p === "*" ||
      p.startsWith("*/") ||
      p
        .split("/")[0]
        .split("-")
        .every((x) => +x >= min && +x <= max)
    );
  });
const bounds = [
  [0, 59],
  [0, 23],
  [1, 31],
  [1, 12],
  [0, 7],
];
ok(
  "crons: 5 campos válidos (minuto hora dia mês dia-da-semana)",
  crons.every((c) => {
    const f = c.trim().split(/\s+/);
    return f.length === 5 && f.every((x, i) => fieldOk(x, ...bounds[i]));
  }),
);
ok("crons: expressões distintas (cada uma com os seus 50 subrequests)", new Set(crons).size === crons.length);
ok("Pages não declara crons (o Pages não os executa)", pagesCfg.triggers === undefined);

// 4. Pages: configuração, rotas e cabeçalhos
ok(
  "Pages: projeto team7ds (https://team7ds.pages.dev), saída ./site e binding D1 DB",
  pagesCfg.name === "team7ds" &&
    pagesCfg.pages_build_output_dir === "./site" &&
    pagesCfg.d1_databases?.[0]?.binding === "DB",
);
let routes = null;
try {
  routes = JSON.parse(readFileSync(path.join(siteDir, "_routes.json"), "utf8"));
} catch {
  /* inválido */
}
ok(
  "Pages: _routes.json envia só /api/* ao código (o resto é estático e gratuito)",
  routes?.version === 1 && JSON.stringify(routes.include) === '["/api/*"]' && (routes.exclude ?? []).length === 0,
);
ok(
  "Pages: index.html e _headers (CSP) presentes no site",
  existsSync(path.join(siteDir, "index.html")) && existsSync(path.join(siteDir, "_headers")),
);
ok("Pages: sem _redirects (o SPA usa o fallback padrão do Pages)", !existsSync(path.join(siteDir, "_redirects")));

// 5. segredos e arquivos locais fora do que é publicado
const SECRET =
  /(BOT_API_KEY|SHEETS_HMAC_SECRET|DISCORD_TOKEN|PEPPER|-----BEGIN [A-Z ]*PRIVATE KEY-----)\s*[:=]\s*["'][^"']{8,}/;
const publicados = [...walk(pagesDir), ...walk(cronDir)];
const leaks = publicados.filter((f) => SECRET.test(readFileSync(f, "utf8"))).map((f) => path.relative(root, f));
ok("nenhum valor de segredo dentro do que vai para a Cloudflare", leaks.length === 0, leaks.join(", "));
ok(
  "wrangler.jsonc gerados sem `vars` (nenhum segredo em texto)",
  pagesCfg.vars === undefined && cronCfg.vars === undefined,
);
const secretFiles = [...publicados, ...walk(path.join(root, "dist"))].filter((f) =>
  /[\\/](\.dev\.vars[^\\/]*|\.env[^\\/]*)$/.test(f),
);
ok(
  "`.dev.vars`/.env NÃO estão em lugar nenhum de dist/",
  secretFiles.length === 0,
  secretFiles.map((f) => path.relative(root, f)).join(", "),
);
ok("sem arquivos .map publicados", !publicados.some((f) => f.endsWith(".map")));
const db = pagesCfg.d1_databases?.[0];
ok(
  "D1 configurado igual nas duas partes",
  db?.binding === "DB" && JSON.stringify(db) === JSON.stringify(cronCfg.d1_databases?.[0]),
);
const placeholder = db?.database_id === "00000000-0000-0000-0000-000000000000";
// aviso, não falha: o id real só existe depois de `wrangler d1 create`
checks.push({
  name: "AVISO: database_id ainda é o de desenvolvimento (troque antes do deploy real)",
  pass: true,
  detail: placeholder ? "placeholder 0000… presente" : "id real configurado",
});

// 5. migrações: do zero e sobre o legado (script já existente, motor SQLite igual ao do D1)
const mig = spawnSync("node", [path.join(root, "scripts/check-migrations.mjs")], { cwd: root, encoding: "utf8" });
let migJson = null;
try {
  migJson = JSON.parse(mig.stdout);
} catch {
  /* saída inválida */
}
ok(
  "migrações (do zero e legado), integridade e FKs",
  mig.status === 0 && migJson !== null,
  mig.status === 0 ? "" : mig.stdout.slice(-300),
);

const failed = checks.filter((c) => !c.pass);
console.log(JSON.stringify({ ok: failed.length === 0, failed: failed.length, checks }, null, 2));
process.exit(failed.length === 0 ? 0 : 1);
