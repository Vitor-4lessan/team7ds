// Carga LOCAL: N visitantes simultâneos contra o build de produção rodando no workerd local (vite preview) com D1/SQLite local.
// Mede latência e erros de rotas públicas (a rota /api/session é a mais chamada: toda página nova a usa).
// Uso: npm run build && E2E_PORT=5199 node scripts/stress-local.mjs [simultaneos=120] [rodadas=10]
// LIMITES DESTA MEDIÇÃO: máquina local, sem rede real, sem o limite de CPU de 10 ms da Cloudflare e sem D1 remoto → serve
// para achar erros/travamentos e comparar versões, NÃO para prometer latência de produção.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const ROOT = path.resolve(import.meta.dirname, "..");
const PORT = Number(process.env.E2E_PORT ?? 5199);
const BASE = `http://127.0.0.1:${PORT}`;
const N = Number(process.argv[2] ?? 120);
const ROUNDS = Number(process.argv[3] ?? 10);
// Chama os programas pelo próprio Node: funciona no Windows (sem `npx.cmd`) e permite encerrar o servidor de verdade.
const VITE = path.join(ROOT, "node_modules/vite/bin/vite.js");
const WRANGLER = path.join(ROOT, "node_modules/wrangler/bin/wrangler.js");
// Sempre gera o build: `npm run build` apaga o redirecionamento que o `vite preview` precisa.
const build = spawnSync(process.execPath, [VITE, "build"], { cwd: ROOT, stdio: "inherit" });
if (build.status !== 0) process.exit(2);

// Banco local NOVO (só .wrangler/e2e-state): migrações reais + 120 jogadores, 6 divisões, 40 eventos por jogador e 1 sessão por jogador.
const STATE = path.join(ROOT, ".wrangler/e2e-state");
rmSync(STATE, { recursive: true, force: true });
const mig = spawnSync(
  process.execPath,
  [WRANGLER, "d1", "migrations", "apply", "DB", "--local", "--persist-to", ".wrangler/e2e-state"],
  { cwd: ROOT, encoding: "utf8" },
);
if (mig.status !== 0) {
  console.error(mig.stdout, mig.stderr);
  process.exit(2);
}
const dbDir = path.join(STATE, "v3/d1/miniflare-D1DatabaseObject");
const dbFile = readdirSync(dbDir)
  .filter((f) => f.endsWith(".sqlite") && f !== "metadata.sqlite")
  .map((f) => path.join(dbDir, f))[0];
const tokens = [];
{
  const db = new DatabaseSync(dbFile);
  const t = Date.now();
  db.exec("BEGIN");
  for (let d = 1; d <= 6; d++)
    db.prepare("INSERT INTO divisions (name, capacity, active, auto_allocation_enabled) VALUES (?, 30, 1, 1)").run(
      `Div${d}`,
    );
  const pl =
    db.prepare(`INSERT INTO players (uid, nick, name, age, game_platform, comm_platform, auth_salt, auth_hash, role, is_founder, application_status, member_status, member_since, integration_status, division_id, created_at)
    VALUES (?, ?, 'Nome', 20, 'PC', 'BOTH', 's', 'h', 'PLAYER', 0, 'APPROVED', 'ACTIVE', ?, 'NOT_APPLICABLE', ?, ?)`);
  const ev = db.prepare(
    "INSERT INTO events (at, type, scope, actor_id, player_id, subject_code, player_visible, detail) VALUES (?, 'APPLICATION_APPROVED', 'MEMBER', NULL, ?, 'T7-0001', 1, NULL)",
  );
  const se = db.prepare("INSERT INTO sessions (id_hash, player_id, created_at, last_seen_at) VALUES (?, ?, ?, ?)");
  for (let i = 1; i <= 120; i++) {
    const r = pl.run(String(20000000 + i), `carga${i}`, t, (i % 6) + 1, t);
    const id = Number(r.lastInsertRowid);
    for (let k = 0; k < 40; k++) ev.run(t - k * 3_600_000, id);
    const token = `token-de-carga-${i}-${"x".repeat(40)}`;
    tokens.push(token);
    se.run(createHash("sha256").update(token).digest("hex"), id, t, t);
  }
  db.exec("COMMIT");
  db.close();
}

const server = spawn(
  process.execPath,
  [VITE, "preview", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"],
  {
    cwd: ROOT,
    stdio: "ignore",
    env: { ...process.env, CI: "1", T7_E2E: "1" },
  },
);
const stop = () => {
  try {
    server.kill("SIGTERM");
  } catch {
    /* já parou */
  }
};
process.on("exit", stop);

async function waitUp() {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`${BASE}/api/health`)).ok) return;
    } catch {
      /* ainda subindo */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("servidor não subiu");
}
const pct = (a, p) => a[Math.min(a.length - 1, Math.floor((p / 100) * a.length))];
async function phase(name, url, auth = false) {
  const lat = [];
  const status = {};
  let failed = 0;
  const t0 = performance.now();
  for (let r = 0; r < ROUNDS; r++) {
    await Promise.all(
      Array.from({ length: N }, async (_, idx) => {
        const t = performance.now();
        try {
          const res = await fetch(
            `${BASE}${url}`,
            auth ? { headers: { cookie: `t7ds_sid=${tokens[idx]}` } } : undefined,
          );
          await res.arrayBuffer();
          status[res.status] = (status[res.status] ?? 0) + 1;
        } catch {
          failed++;
        }
        lat.push(performance.now() - t);
      }),
    );
  }
  const total = performance.now() - t0;
  lat.sort((a, b) => a - b);
  return {
    name,
    url,
    simultaneos: N,
    rodadas: ROUNDS,
    pedidos: N * ROUNDS,
    status,
    falhasDeRede: failed,
    p50ms: +pct(lat, 50).toFixed(1),
    p95ms: +pct(lat, 95).toFixed(1),
    maxms: +lat.at(-1).toFixed(1),
    reqPorSegundo: +((N * ROUNDS) / (total / 1000)).toFixed(0),
  };
}

try {
  await waitUp();
  await phase("aquecimento", "/api/health");
  const out = [
    await phase("página estática (SPA)", "/"),
    await phase("health", "/api/health"),
    await phase("sessão de visitante (D1)", "/api/session"),
    await phase("status público (D1)", "/api/public/status"),
    await phase("JOGADOR logado: /api/session (sessão + painel)", "/api/session", true),
    await phase("JOGADOR logado: /api/me (buildMe)", "/api/me", true),
    await phase("JOGADOR logado: /api/me/events", "/api/me/events", true),
  ];
  console.log(JSON.stringify(out, null, 2));
  if (process.env.STRESS_WRITE)
    writeFileSync(
      path.join(ROOT, "docs/carga-local-medicao.json"),
      JSON.stringify({ geradoEm: new Date().toISOString(), node: process.version, resultados: out }, null, 2),
    );
} finally {
  stop();
}
