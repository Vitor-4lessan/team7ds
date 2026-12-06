// Simulação de capacidade (plano gratuito) com o SQLite REAL do Node e as MIGRAÇÕES reais.
//
// O que ela mede de verdade:
//   - nº de chamadas ao D1 por operação (cota: 50 subrequests por invocação no Workers Free; D1 conta);
//   - plano de consulta (EXPLAIN QUERY PLAN) de cada SQL executado: varredura de tabela inteira (SCAN) ou índice (SEARCH).
// O que NÃO mede (e fica registrado como NÃO MEDIDO): CPU em ms dentro do runtime do Workers, latência de rede, cotas reais
// da Cloudflare. "Linhas lidas" é uma ESTIMATIVA: soma das linhas das tabelas varridas por SCAN + 1 por SEARCH (as cobranças reais
// do D1 contam as linhas varridas pelo plano). Veja docs/CAPACIDADE.md.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { processOutbox } from "../integrations/sheets";
import { cleanup } from "../jobs/cleanup";
import { reconcile } from "../jobs/reconcile";
import { leaseJobs } from "../modules/discord/outbox";
import { buildMe } from "../modules/account/service";
import { runBatch } from "../db/raw";
import { sqlf } from "../db/sqlf";
import type { FakeD1 } from "./d1-shim";
import { authFor, d1, env, seedDivision, seedPlayer, world } from "./helpers";

const DAY = 86_400_000;

/** Banco "semana 8": 120 contas, 6 divisões, histórico e filas já acumulados (pior caso: sem limpeza). */
function weekEightWorld(players = 120, eventsPerPlayer = 40) {
  const { db, founder } = world();
  const t = Date.now();
  const divisions = [1, 2, 3, 4, 5, 6].map((n) => seedDivision(db, `Div${n}`, 30));
  const ids: number[] = [];
  for (let i = 0; i < players; i++) {
    const approved = i < players - 15; // 15 cadastros ainda pendentes
    ids.push(
      seedPlayer(db, {
        member: approved ? "ACTIVE" : "NOT_MEMBER",
        application: approved ? "APPROVED" : "PENDING",
        divisionId: approved ? (divisions[i % 6] ?? null) : null,
        discordUserId: approved ? `1${String(i).padStart(17, "0")}` : null,
        comm: "BOTH",
      }),
    );
  }
  db.raw.exec("BEGIN");
  const ev = db.raw.prepare(
    "INSERT INTO events (at, type, scope, actor_id, player_id, subject_code, player_visible, detail) VALUES (?, ?, 'MEMBER', NULL, ?, 'T7-0001', 1, NULL)",
  );
  for (const id of ids)
    for (let k = 0; k < eventsPerPlayer; k++)
      ev.run(t - k * 3_600_000, k % 2 ? "APPLICATION_APPROVED" : "DIVISION_ALLOCATED", id);
  // fila do Discord: 1.200 tarefas já enviadas (7 dias de retenção, pior caso) + 20 mortas
  const ob = db.raw.prepare(
    `INSERT INTO discord_outbox (kind, player_id, payload, dedupe_key, status, next_try_at, not_before_at, sent_at, created_at, updated_at)
     VALUES ('RECONCILE_MEMBER', ?, '{}', ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (let i = 0; i < 1220; i++) {
    const dead = i >= 1200;
    ob.run(
      ids[i % ids.length]!,
      `seed:${i}`,
      dead ? "DEAD" : "SENT",
      t - DAY,
      t - DAY,
      dead ? null : t - DAY,
      t - 2 * DAY,
      t - DAY,
    );
  }
  // fila da planilha: 600 envios feitos
  const sh = db.raw.prepare(
    "INSERT INTO outbox (kind, ref, dedupe_key, status, next_try_at, sent_at) VALUES ('ROW', '1', ?, 'SENT', ?, ?)",
  );
  for (let i = 0; i < 600; i++) sh.run(`seed:${i}`, t - DAY, t - DAY);
  db.raw.exec("COMMIT");
  return { db, founder, ids, t };
}

interface Plan {
  scans: { table: string; rows: number }[];
  searches: number;
}

function planOf(db: FakeD1, sql: string): Plan {
  const rows = db.raw.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[];
  const plan: Plan = { scans: [], searches: 0 };
  for (const r of rows) {
    const m = /^SCAN (?:TABLE )?(\w+)/.exec(r.detail);
    if (m && !/USING (COVERING )?INDEX/.test(r.detail)) {
      const table = m[1]!;
      const n = Number((db.raw.prepare(`SELECT count(*) AS n FROM "${table}"`).get() as { n: number }).n);
      plan.scans.push({ table, rows: n });
    } else if (/^SEARCH|USING (COVERING )?INDEX/.test(r.detail)) plan.searches++;
  }
  return plan;
}

interface Measure {
  name: string;
  d1Calls: number;
  statements: number;
  fullScans: string[];
  estRowsRead: number;
}

async function measure(db: FakeD1, name: string, fn: () => Promise<unknown>): Promise<Measure> {
  db.sqlLog.length = 0;
  db.trace = true;
  const before = db.calls;
  await fn();
  db.trace = false;
  const d1Calls = db.calls - before;
  const distinct = [...new Set(db.sqlLog)];
  let est = 0;
  const full: string[] = [];
  for (const sql of db.sqlLog) {
    if (/^\s*(BEGIN|COMMIT|ROLLBACK)/i.test(sql)) continue;
    let p: Plan;
    try {
      p = planOf(db, sql);
    } catch {
      continue;
    }
    est += p.searches + p.scans.reduce((a, s) => a + s.rows, 0);
    for (const s of p.scans) if (s.rows > 50) full.push(`${s.table}(${s.rows})`);
  }
  void distinct;
  return { name, d1Calls, statements: db.sqlLog.length, fullScans: [...new Set(full)], estRowsRead: est };
}

describe("capacidade: semana 8 (120 contas) — medição por operação", () => {
  it("mede chamadas ao D1 e linhas varridas das operações que se repetem o dia todo", async () => {
    const { db, founder, ids } = weekEightWorld();
    const out: Measure[] = [];
    const e = env(db);

    out.push(await measure(db, "bot: poll ocioso (leaseJobs, fila vazia)", () => leaseJobs(d1(db), "bot-1", 10)));
    out.push(
      await measure(db, "bot: batimento (heartbeat)", () =>
        runBatch(d1(db), [
          sqlf`UPDATE bot_heartbeat SET started_at = 1, last_seen_at = 2, version = 'x', state = 'READY', guild_id = 'g', last_error_code = NULL WHERE id = 1`,
        ]),
      ),
    );
    // 1ª rodada: cria os avisos que faltam (custo único); 2ª: estado estável de todo ciclo seguinte
    out.push(await measure(db, "cron 5 min: reconcile (1ª vez, cria avisos)", () => reconcile(e)));
    await reconcile(e); // o semeador não cria os avisos dos 15 cadastros pendentes (8 por ciclo): a 3ª rodada é o estado normal
    out.push(await measure(db, "cron 5 min: reconcile ocioso (estável)", () => reconcile(e)));
    out.push(await measure(db, "cron 5 min: processOutbox (planilha) ocioso", () => processOutbox(e)));
    out.push(await measure(db, "cron diário: cleanup", () => cleanup(e)));
    const auth = await authFor(db, ids[0]!);
    out.push(await measure(db, "jogador: carregar painel (buildMe)", () => buildMe(d1(db), auth)));
    const staff = await authFor(db, founder);
    out.push(await measure(db, "fundador: carregar painel (buildMe)", () => buildMe(d1(db), staff)));

    const lines = out.map(
      (m) =>
        `${m.name.padEnd(48)} chamadas D1=${String(m.d1Calls).padStart(2)}  SQL=${String(m.statements).padStart(2)}  linhas≈${String(m.estRowsRead).padStart(6)}  varreduras: ${m.fullScans.join(", ") || "—"}`,
    );
    console.info("\n" + lines.join("\n"));
    if (process.env["CAPACITY_WRITE"])
      writeFileSync(
        path.resolve(import.meta.dirname, "../../docs/capacidade-medicao.json"),
        JSON.stringify(out, null, 2) + "\n",
      );

    // limite de segurança do plano gratuito: 50 subrequests por invocação (com folga de 2x)
    for (const m of out) expect(m.d1Calls, m.name).toBeLessThanOrEqual(25);
    // o custo ocioso estável não pode depender do nº de divisões
    expect(out.find((m) => m.name.includes("estável"))!.d1Calls).toBeLessThanOrEqual(12);
  });

  it("pior caso do reconcile: 12 divisões sem líder, 40 cadastros sem aviso, filas cheias e vagas livres — nunca passa de 50 chamadas", async () => {
    const { db } = world();
    for (let n = 1; n <= 12; n++) seedDivision(db, `Div${n}`, 30);
    for (let i = 0; i < 40; i++) seedPlayer(db, { member: "NOT_MEMBER", application: "PENDING", comm: "BOTH" });
    const e = env(db);
    for (let ciclo = 1; ciclo <= 6; ciclo++) {
      const m = await measure(db, `ciclo ${ciclo}`, () => reconcile(e));
      expect(m.d1Calls, `ciclo ${ciclo}`).toBeLessThanOrEqual(50);
      expect(m.d1Calls, `ciclo ${ciclo} (folga de 2x do teto)`).toBeLessThanOrEqual(40);
    }
    // depois de alguns ciclos tudo foi posto em dia (cada ciclo faz um pedaço) e o custo volta ao estável
    const sem = db.raw
      .prepare(
        "SELECT count(*) n FROM players p WHERE p.application_status='PENDING' AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.dedupe_key='APP:'||p.id)",
      )
      .get() as { n: number };
    expect(Number(sem.n)).toBe(0);
    const estavel = await measure(db, "estável", () => reconcile(e));
    expect(estavel.d1Calls).toBeLessThanOrEqual(12);
  });
});
