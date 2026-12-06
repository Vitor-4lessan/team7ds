// D1 simulado sobre o SQLite real do Node (node:sqlite). Mesmo motor SQL do D1: serve para executar as
// migrações reais e os serviços do Worker em Node, sem rede e sem o runtime do Workers.
// Limites conhecidos: não simula latência, cotas, nem o isolamento de dois isolates.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

type Param = string | number | null;

class Stmt {
  private params: Param[] = [];
  constructor(
    private readonly db: DatabaseSync,
    readonly sql: string,
    private readonly sink?: (sql: string) => void,
  ) {}
  bind(...p: unknown[]): Stmt {
    const s = new Stmt(this.db, this.sql, this.sink);
    s.params = p.map((v) => {
      if (v === undefined) return null;
      if (typeof v === "boolean") return v ? 1 : 0;
      return v as Param;
    });
    return s;
  }
  private exec(): { results: Record<string, unknown>[]; changes: number; lastRowId: number } {
    this.sink?.(this.sql);
    const st = this.db.prepare(this.sql);
    if (st.columns().length > 0) {
      return { results: st.all(...this.params) as Record<string, unknown>[], changes: 0, lastRowId: 0 };
    }
    const r = st.run(...this.params);
    return { results: [], changes: Number(r.changes), lastRowId: Number(r.lastInsertRowid) };
  }
  async all<T = Record<string, unknown>>() {
    const r = this.exec();
    return { results: r.results as T[], success: true, meta: { changes: r.changes, last_row_id: r.lastRowId } };
  }
  async first<T = Record<string, unknown>>(): Promise<T | null> {
    const r = this.exec();
    return (r.results[0] as T | undefined) ?? null;
  }
  async run() {
    const r = this.exec();
    return { results: r.results, success: true, meta: { changes: r.changes, last_row_id: r.lastRowId } };
  }
  /** uso interno do batch (síncrono) */
  runSync() {
    return this.exec();
  }
}

export class FakeD1 {
  readonly raw: DatabaseSync;
  /** nº de chamadas ao banco (prepare().all/run/first contam 1; batch conta 1), como na cota de subrequests. */
  calls = 0;
  /** SQL de cada execução (só enquanto `trace` for true): serve à simulação de capacidade (plano de consulta). */
  trace = false;
  readonly sqlLog: string[] = [];
  constructor(file = ":memory:") {
    this.raw = new DatabaseSync(file);
    this.raw.exec("PRAGMA foreign_keys = ON");
  }
  prepare(sql: string): Stmt {
    return this.count(new Stmt(this.raw, sql, (q) => this.trace && this.sqlLog.push(q)));
  }
  /** Embrulha um Stmt para contar cada chamada ao banco (all/first/run) e manter a contagem nos `bind()` seguintes. */
  private count(s: Stmt): Stmt {
    const bump = () => {
      this.calls++;
    };
    const wrap = (target: Stmt): Stmt =>
      new Proxy(target, {
        get: (t, prop, recv) => {
          const v = Reflect.get(t, prop, recv);
          if (prop === "bind") return (...p: unknown[]) => wrap(t.bind(...p));
          if (prop === "all" || prop === "first" || prop === "run") {
            return (...a: unknown[]) => {
              bump();
              return (v as (...x: unknown[]) => unknown).apply(t, a);
            };
          }
          return v;
        },
      });
    return wrap(s);
  }
  async batch(stmts: Stmt[]) {
    this.calls++;
    this.raw.exec("BEGIN");
    try {
      const out = stmts.map((s) => {
        const r = s.runSync();
        return { results: r.results, success: true, meta: { changes: r.changes, last_row_id: r.lastRowId } };
      });
      this.raw.exec("COMMIT");
      return out;
    } catch (e) {
      try {
        this.raw.exec("ROLLBACK");
      } catch {
        /* já desfeito */
      }
      throw e;
    }
  }
  exec(sql: string) {
    this.raw.exec(sql);
  }
  close() {
    this.raw.close();
  }
}

export const MIGRATIONS_DIR = path.resolve(import.meta.dirname, "../../migrations");

export function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => /^\d{4}_.*\.sql$/.test(f))
    .sort();
}

/** Aplica as migrações como o `wrangler d1 migrations apply` (um arquivo por vez, em ordem). */
export function applyMigrations(db: FakeD1, only?: (file: string) => boolean): string[] {
  const applied: string[] = [];
  for (const f of migrationFiles()) {
    if (only && !only(f)) continue;
    const sql = readFileSync(path.join(MIGRATIONS_DIR, f), "utf8");
    db.raw.exec("BEGIN");
    try {
      for (const chunk of sql.split("--> statement-breakpoint")) if (chunk.trim()) db.raw.exec(chunk);
      db.raw.exec("COMMIT");
    } catch (e) {
      db.raw.exec("ROLLBACK");
      throw new Error(`migração ${f} falhou: ${(e as Error).message}`);
    }
    applied.push(f);
  }
  return applied;
}

export function newDb(): FakeD1 {
  const db = new FakeD1();
  applyMigrations(db);
  return db;
}

export const asD1 = (db: FakeD1): D1Database => db as unknown as D1Database;
