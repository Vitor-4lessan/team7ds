#!/usr/bin/env node
// "Debug automático" do TEAM7DS: sobe o site com um banco LIMPO e isolado, percorre a tabela de testes com todos os
// papéis (visitante, candidato, Administrador, Moderador e Fundador) e entrega um relatório com tudo que falhou.
//
//   npm run e2e                      → testa o build de produção (com a CSP ligada), como vai ao ar
//   E2E_DEV=1 npm run e2e            → testa o servidor de desenvolvimento (mais rápido de subir)
//   npm run e2e -- --headed          → mostra o navegador
//   npm run e2e -- --grep "#07"      → roda só um passo (os passos dependem dos anteriores: use com cuidado)
//
// Seu banco de desenvolvimento (.wrangler/state) e o seu .dev.vars NÃO são alterados.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.E2E_PORT ?? 5199);
const BASE = `http://127.0.0.1:${PORT}`;
const STATE = path.join(ROOT, ".wrangler", "e2e-state");
const OUT = path.join(ROOT, "e2e-results");
const isWin = process.platform === "win32";
const DEV = process.env.E2E_DEV === "1";
const passThrough = process.argv.slice(2);

const step = (m) => console.log(`\n\u25B6 ${m}`);
const q = (a) => (isWin && /[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);
// No Windows o comando passa pelo `cmd.exe` (shell). O Node 24 avisa (DEP0190) quando recebe argumentos separados junto
// com `shell: true`; por isso, lá, o comando inteiro vai numa só linha, com os argumentos já entre aspas por `q`.
const launch = (cmd, args) => (isWin ? [[q(cmd), ...args.map(q)].join(" "), []] : [cmd, args]);
function sh(cmd, args, { env = {}, stdin = "inherit" } = {}) {
  const [file, argv] = launch(cmd, args);
  const r = spawnSync(file, argv, {
    cwd: ROOT,
    stdio: [stdin, "inherit", "inherit"],
    shell: isWin,
    env: { ...process.env, CI: "1", T7_E2E: "1", ...env },
  });
  return r.status ?? 1;
}
const npx = isWin ? "npx.cmd" : "npx";

// 0) Pré-requisitos
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 5)) {
  console.error(
    `Node ${process.versions.node} é antigo: o teste precisa do Node 22.5 ou mais novo (o projeto pede 22.22+).`,
  );
  process.exit(2);
}

// 1) Segredos locais: só cria o .dev.vars se NÃO existir (nunca sobrescreve o seu).
if (!existsSync(path.join(ROOT, ".dev.vars"))) {
  step("Criando .dev.vars com segredos aleatórios (não existia)");
  const secret = () => randomBytes(48).toString("base64");
  writeFileSync(
    path.join(ROOT, ".dev.vars"),
    `PEPPER=${secret()}\nSHEETS_HMAC_SECRET=${secret()}\nBOT_API_KEY=${secret()}\nSHEETS_WEBAPP_URL=\n`,
    "ascii",
  );
}

// 2) Estado limpo
step("Limpando o banco de teste (só a pasta .wrangler/e2e-state) e os resultados antigos");
rmSync(STATE, { recursive: true, force: true });
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

// 3) Navegador do Playwright (baixa uma vez; precisa de internet só na primeira vez)
step("Conferindo o navegador do teste (Chromium)");
if (sh(npx, ["playwright", "install", "chromium"]) !== 0)
  console.warn("Não consegui baixar o Chromium agora; seguindo (talvez já esteja instalado).");

// 4) Banco: aplica as migrações no banco de teste
step("Criando o banco de teste e aplicando as migrações");
if (
  sh(npx, ["wrangler", "d1", "migrations", "apply", "DB", "--local", "--persist-to", ".wrangler/e2e-state"], {
    stdin: "ignore",
  }) !== 0
) {
  console.error("As migrações falharam.");
  process.exit(2);
}

// 5) Build de produção (a menos que E2E_DEV=1)
if (!DEV) {
  step("Gerando o build de produção (vite build)");
  if (sh(npx, ["vite", "build"]) !== 0) {
    console.error("O build falhou: corrija antes de testar.");
    process.exit(2);
  }
}

// 6) Servidor
step(`Subindo o site (${DEV ? "desenvolvimento" : "build de produção"}) em ${BASE}`);
const serverArgs = DEV
  ? ["vite", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"]
  : ["vite", "preview", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"];
const logFile = path.join(OUT, "servidor.log");
// A saída do servidor vai DIRETO para o arquivo (não por um "pipe"). Motivo: a bateria roda com spawnSync, que trava o
// Node até acabar; com um pipe, ninguém lê a saída do servidor nesse tempo, o buffer enche (algumas centenas de pedidos)
// e o servidor PARA de responder no meio dos testes ("Timeout" em tudo daí em diante).
const logFd = openSync(logFile, "w");
const [serverFile, serverArgv] = launch(npx, serverArgs);
const server = spawn(serverFile, serverArgv, {
  cwd: ROOT,
  shell: isWin,
  detached: !isWin,
  stdio: ["ignore", logFd, logFd],
  env: { ...process.env, T7_E2E: "1", CI: "1" },
});
const readLog = () => {
  try {
    return readFileSync(logFile, "utf8");
  } catch {
    return "";
  }
};
let serverExited = false;
server.on("exit", () => (serverExited = true));

function stopServer() {
  if (!server.pid || serverExited) return;
  try {
    if (isWin) spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], { stdio: "ignore" });
    else process.kill(-server.pid, "SIGTERM");
  } catch {
    /* já terminou */
  }
}
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => (stopServer(), process.exit(130)));

async function waitForServer() {
  const until = Date.now() + 120_000;
  while (Date.now() < until) {
    if (serverExited) return false;
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return true;
    } catch {
      /* ainda subindo */
    }
    await new Promise((r) => setTimeout(r, 700));
  }
  return false;
}

let code = 1;
try {
  if (!(await waitForServer())) {
    console.error(
      `\nO servidor não respondeu em ${BASE}/api/health.\n--- últimas linhas do servidor ---\n${readLog().split("\n").slice(-25).join("\n")}`,
    );
    process.exitCode = 2;
  } else {
    // 7) A bateria
    step("Rodando a bateria (tabela de testes + extras + visual/acessibilidade + segurança)");
    code = sh(npx, ["playwright", "test", "-c", "e2e/playwright.config.ts", ...passThrough], {
      env: { E2E_BASE_URL: BASE, E2E_MODE: DEV ? "dev" : "preview" },
    });
  }
  // Se o servidor parou de responder DURANTE a bateria, os últimos testes falham por tempo esgotado e a causa real some.
  // Avisa isso com todas as letras (e mostra o fim do log do servidor).
  if (!serverExited) {
    const alive = await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(5000) }).then(
      (r) => r.ok,
      () => false,
    );
    if (!alive)
      console.error(
        `\n\u26A0 O servidor NÃO respondeu ao fim da bateria: falhas por "Timeout" no fim da lista são consequência disso.\n--- fim do log do servidor ---\n${readLog().split("\n").slice(-15).join("\n")}`,
      );
  }
} finally {
  stopServer();
  try {
    closeSync(logFd);
  } catch {
    /* já fechado */
  }
}

// 8) Relatório em português
sh(process.execPath, ["e2e/report.mjs"]);
console.log(
  `\nRelatório:  ${path.join("e2e-results", "RELATORIO.md")}\nDetalhes:   npx playwright show-report e2e-results/relatorio\nServidor:   ${path.join("e2e-results", "servidor.log")}`,
);
process.exit(process.exitCode ?? code);
