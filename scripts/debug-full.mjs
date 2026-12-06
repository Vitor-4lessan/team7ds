#!/usr/bin/env node
// Depuração automática completa: executa TODAS as fases independentes, mesmo que alguma falhe, e gera
// e2e-results/RELATORIO.md + results.json + logs/. Não conserta código. Nunca conta o que não rodou como sucesso.
//
// Estados (separados no relatório):
//   PASSED   rodou e passou
//   FAILED   rodou e falhou
//   BLOCKED  não pôde rodar por causa de uma dependência (fase anterior falhou/bloqueou, ou pré-requisito ausente: npm ci, rede, navegador)
//   SKIPPED  dispensada de propósito (opção --skip/--quick ou fase não aplicável), com justificativa
//   NOT_RUN  deveria rodar e não rodou (ex.: interrompida por tempo)
//
// Saída: 0 = tudo obrigatório PASSED · 1 = alguma fase FAILED · 2 = nenhuma falha, mas há fase obrigatória BLOCKED/NOT_RUN.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const opt = (n) => args.find((a) => a.startsWith(`--${n}=`))?.split("=")[1];
const outDir = path.resolve(root, opt("out") ?? "e2e-results");
const only = opt("only")?.split(",");
const skip = new Set(opt("skip")?.split(",") ?? []);
const quick = flag("quick"); // pula build/dry-run/e2e (rápido, para desenvolvimento)
const logsDir = path.join(outDir, "logs");
rmSync(logsDir, { recursive: true, force: true });
mkdirSync(logsDir, { recursive: true });

const has = (p) => existsSync(path.join(root, p));
const depsInstalled =
  has("node_modules/.package-lock.json") || (has("node_modules/vitest") && has("node_modules/typescript"));
const botDepsInstalled = has("bot/node_modules/discord.js") || has("bot/node_modules/vitest");
const playwrightBrowser = (() => {
  const dirs = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    path.join(os.homedir(), ".cache/ms-playwright"),
    path.join(os.homedir(), "AppData/Local/ms-playwright"),
    path.join(os.homedir(), "Library/Caches/ms-playwright"),
  ].filter(Boolean);
  return dirs.some((d) => existsSync(d) && readdirSync(d).some((n) => n.startsWith("chromium")));
})();

const needDeps = {
  check: () => depsInstalled,
  why: "dependências do projeto não instaladas (rode `npm ci`; este ambiente pode estar sem rede)",
};
const needBotDeps = { check: () => botDepsInstalled, why: "dependências do bot não instaladas (`cd bot && npm ci`)" };
const needBrowser = {
  check: () => playwrightBrowser,
  why: "navegador do Playwright não instalado (`npx playwright install chromium`)",
};

/** Fases, na ordem. `needs`: pré-requisitos do ambiente. `after`: fases que precisam ter PASSED antes. `required`: conta para o veredito. */
const phases = [
  {
    id: "files",
    name: "Integridade de arquivos, imports, migrações, scripts e segredos",
    cmd: "node scripts/verify-files.mjs",
    required: true,
  },
  {
    id: "migrations",
    name: "Migrações em banco SQLite isolado (do zero e sobre dados legados)",
    cmd: "node scripts/check-migrations.mjs",
    required: true,
  },
  { id: "format", name: "Prettier (format:check)", cmd: "npm run format:check", needs: [needDeps], required: true },
  { id: "lint", name: "ESLint", cmd: "npm run lint", needs: [needDeps], required: true },
  {
    id: "typecheck",
    name: "TypeScript (Worker, shared, testes, site)",
    cmd: "npm run typecheck",
    needs: [needDeps],
    required: true,
  },
  { id: "typecheck-e2e", name: "TypeScript do E2E", cmd: "npm run typecheck:e2e", needs: [needDeps], required: true },
  {
    id: "test-worker",
    name: "Testes do Worker (runtime do Workers + D1 local)",
    cmd: "npm run test",
    needs: [needDeps],
    required: true,
  },
  {
    id: "test-node",
    name: "Testes em Node (serviços sobre SQLite real, shared, Apps Script, integração fake Discord/Sheets)",
    cmd: "npm run test:node",
    needs: [needDeps],
    required: true,
  },
  { id: "test-site", name: "Testes do site (jsdom)", cmd: "npm run test:site", needs: [needDeps], required: true },
  {
    id: "bot",
    name: "Bot: typecheck + testes",
    cmd: "npm run typecheck && npm test",
    cwd: "bot",
    needs: [needBotDeps],
    required: true,
  },
  {
    id: "bot-smoke",
    name: "Bot: smoke com Discord e API fakes (sem rede, sem discord.js)",
    cmd: "node scripts/bot-smoke.mjs",
    required: true,
  },
  {
    id: "build",
    name: "Build de produção (site + Worker)",
    cmd: "npm run build",
    needs: [needDeps],
    required: true,
    quickSkip: true,
  },
  {
    id: "deploy-dry-run",
    name: "Simulação de publicação (Pages + Worker de cron: dry-run e conferências)",
    cmd: "node scripts/deploy-sim.mjs",
    needs: [needDeps],
    after: ["build"],
    required: true,
    quickSkip: true,
  },
  {
    id: "e2e",
    name: "Playwright (site + API + banco isolado, todos os papéis)",
    cmd: "npm run e2e",
    needs: [needDeps, needBrowser],
    after: ["build"],
    required: true,
    quickSkip: true,
  },
];

function run(phase) {
  return new Promise((resolve) => {
    const cmd = typeof phase.cmd === "function" ? phase.cmd() : phase.cmd;
    const started = Date.now();
    const logFile = path.join(logsDir, `${phase.id}.log`);
    const chunks = [];
    const child = spawn(cmd, {
      cwd: path.join(root, phase.cwd ?? "."),
      shell: true,
      env: { ...process.env, CI: "1", FORCE_COLOR: "0", NO_COLOR: "1" },
    });
    const timer = setTimeout(
      () => {
        chunks.push(Buffer.from("\n[debug-full] TEMPO LIMITE EXCEDIDO\n"));
        child.kill("SIGKILL");
      },
      (phase.timeoutMin ?? 20) * 60_000,
    );
    child.stdout.on("data", (d) => chunks.push(d));
    child.stderr.on("data", (d) => chunks.push(d));
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      const text = Buffer.concat(chunks).toString("utf8");
      writeFileSync(logFile, `$ ${cmd}\n\n${text}\n\n[exit ${code ?? signal}]\n`);
      resolve({
        code: code ?? 1,
        ms: Date.now() - started,
        tail: text.trim().split("\n").slice(-12).join("\n"),
        timedOut: signal === "SIGKILL",
      });
    });
    child.on("error", (e) => {
      clearTimeout(timer);
      writeFileSync(logFile, String(e));
      resolve({ code: 127, ms: Date.now() - started, tail: String(e), timedOut: false });
    });
  });
}

const results = [];
const statusOf = (id) => results.find((r) => r.id === id)?.status;

for (const phase of phases) {
  const base = {
    id: phase.id,
    name: phase.name,
    required: phase.required !== false,
    cmd: typeof phase.cmd === "function" ? phase.cmd() : phase.cmd,
  };
  if (only && !only.includes(phase.id)) {
    results.push({ ...base, status: "SKIPPED", reason: "fora de --only" });
    continue;
  }
  if (skip.has(phase.id)) {
    results.push({ ...base, status: "SKIPPED", reason: "--skip" });
    continue;
  }
  if (quick && phase.quickSkip) {
    results.push({
      ...base,
      status: "SKIPPED",
      reason: "--quick (fase pesada dispensada; o veredito final NÃO é completo)",
    });
    continue;
  }
  const missing = (phase.needs ?? []).filter((n) => !n.check());
  if (missing.length) {
    results.push({ ...base, status: "BLOCKED", reason: missing.map((m) => m.why).join("; ") });
    continue;
  }
  const unmet = (phase.after ?? []).filter((id) => statusOf(id) !== "PASSED");
  if (unmet.length) {
    results.push({
      ...base,
      status: "BLOCKED",
      reason: `depende de: ${unmet.map((id) => `${id} (${statusOf(id)})`).join(", ")}`,
    });
    continue;
  }
  process.stdout.write(`▶ ${phase.id} … `);
  const r = await run(phase);
  let status = r.code === 0 ? "PASSED" : "FAILED";
  let reason = r.timedOut ? "tempo limite excedido" : undefined;
  if (status === "PASSED" && phase.post) {
    const bad = phase.post();
    if (bad) {
      status = "FAILED";
      reason = bad;
    }
  }
  results.push({
    ...base,
    status,
    reason,
    ms: r.ms,
    exitCode: r.code,
    tail: status === "FAILED" ? r.tail : undefined,
    log: path.relative(root, path.join(logsDir, `${phase.id}.log`)),
  });
  console.log(`${status} (${(r.ms / 1000).toFixed(1)} s)`);
}

const count = (s) => results.filter((r) => r.status === s).length;
const requiredBad = results.filter((r) => r.required && r.status !== "PASSED" && r.status !== "SKIPPED");
const anyFailed = results.some((r) => r.status === "FAILED");
const skippedRequired = results.filter((r) => r.required && r.status === "SKIPPED");
const verdict = anyFailed ? "FAILED" : requiredBad.length || skippedRequired.length ? "INCOMPLETE" : "PASSED";
const summary = {
  verdict,
  generatedAt: new Date().toISOString(),
  node: process.version,
  counts: {
    PASSED: count("PASSED"),
    FAILED: count("FAILED"),
    BLOCKED: count("BLOCKED"),
    SKIPPED: count("SKIPPED"),
    NOT_RUN: count("NOT_RUN"),
  },
  environment: { depsInstalled, botDepsInstalled, playwrightBrowser },
  phases: results,
};
writeFileSync(path.join(outDir, "results.json"), JSON.stringify(summary, null, 2));

const icon = { PASSED: "✅", FAILED: "❌", BLOCKED: "⛔", SKIPPED: "⏭️", NOT_RUN: "⚪" };
const md = [
  "# Relatório do debug completo (`npm run debug:full`)",
  "",
  `- Veredito: **${verdict}**${verdict === "INCOMPLETE" ? " — nenhuma falha, mas há fases obrigatórias que NÃO rodaram (veja BLOCKED/SKIPPED). Isso NÃO é aprovação." : ""}`,
  `- Gerado em: ${summary.generatedAt} · Node ${process.version}`,
  `- Ambiente: dependências do projeto ${depsInstalled ? "instaladas" : "**NÃO instaladas**"} · dependências do bot ${botDepsInstalled ? "instaladas" : "**NÃO instaladas**"} · navegador Playwright ${playwrightBrowser ? "presente" : "**ausente**"}`,
  "",
  `| Estado | Qtde |\n|---|---|\n${Object.entries(summary.counts)
    .map(([k, v]) => `| ${icon[k]} ${k} | ${v} |`)
    .join("\n")}`,
  "",
  "## Fases",
  "",
  "| Fase | Estado | Obrigatória | Tempo | Detalhe |\n|---|---|---|---|---|",
  ...results.map(
    (r) =>
      `| ${r.name} (\`${r.id}\`) | ${icon[r.status]} ${r.status} | ${r.required ? "sim" : "não"} | ${r.ms ? (r.ms / 1000).toFixed(1) + " s" : "—"} | ${r.reason ?? (r.log ? `[log](${r.log.replace(/^e2e-results\//, "")})` : "")} |`,
  ),
  "",
  ...["FAILED", "BLOCKED", "SKIPPED", "NOT_RUN"].flatMap((s) => {
    const list = results.filter((r) => r.status === s);
    return list.length
      ? [
          `## ${icon[s]} ${s}`,
          "",
          ...list.flatMap((r) => [
            `- **${r.id}** — ${r.reason ?? "ver log"}${r.cmd ? ` (\`${r.cmd}\`)` : ""}`,
            ...(r.tail ? ["  ```", ...r.tail.split("\n").map((l) => "  " + l), "  ```"] : []),
          ]),
          "",
        ]
      : [];
  }),
  "## Artefatos",
  "",
  "- `e2e-results/results.json` · `e2e-results/logs/<fase>.log` · traces, screenshots e vídeos do Playwright em `e2e-results/` (gerados pela fase `e2e`).",
  "- O runner **não repara código**: corrija a causa e rode de novo até o veredito ser PASSED.",
  "",
].join("\n");
writeFileSync(path.join(outDir, "RELATORIO.md"), md);
console.log(
  `\nVeredito: ${verdict} · ${JSON.stringify(summary.counts)}\nRelatório: ${path.relative(root, path.join(outDir, "RELATORIO.md"))}`,
);
process.exit(verdict === "FAILED" ? 1 : verdict === "INCOMPLETE" ? 2 : 0);
