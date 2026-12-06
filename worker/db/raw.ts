// Acesso cru ao D1 (sem Drizzle): lotes atômicos com guarda e leituras parametrizadas.
// Separado de client.ts para que os serviços possam rodar também em Node, com o D1 simulado dos testes.
import { mapDbError } from "./errors";
import { type Frag, sqlf } from "./sqlf";

/**
 * Contador de chamadas ao D1 de uma invocação (cada chamada conta como 1 subrequest; o limite do plano gratuito é 50).
 * Os jobs de cron embrulham o D1 com `countedD1` e consultam `callsUsed` para não estourar o orçamento.
 */
export interface CountedD1 extends D1Database {
  __calls: number;
}
export function countedD1(d1: D1Database): CountedD1 {
  return {
    __calls: 0,
    prepare: (q: string) => d1.prepare(q),
    batch: <T>(s: D1PreparedStatement[]) => d1.batch<T>(s),
    exec: (q: string) => d1.exec(q),
  } as unknown as CountedD1;
}
export const callsUsed = (d1: D1Database): number => (d1 as Partial<CountedD1>).__calls ?? 0;
const bump = (d1: D1Database): void => {
  if ("__calls" in d1) (d1 as CountedD1).__calls++;
};

/**
 * Primeira instrução de todo lote que muda estado: se a pré-condição for falsa,
 * o CHECK (ok = 1) da tabela `guard` falha e o D1 desfaz o lote inteiro.
 */
export function guardStmt(condition: Frag): Frag {
  return sqlf`INSERT INTO guard (ok) SELECT CASE WHEN ${condition} THEN 1 ELSE 0 END`;
}

/** Executa um lote atômico (D1.batch), traduzindo os erros do banco (db/errors.ts). */
export async function runBatch(d1: D1Database, stmts: Frag[]): Promise<D1Result[]> {
  if (stmts.length === 0) return [];
  bump(d1);
  try {
    return await d1.batch(stmts.map((s) => d1.prepare(s.text).bind(...s.params)));
  } catch (e) {
    throw mapDbError(e);
  }
}

/** Leitura crua parametrizada (quando o Drizzle atrapalha mais do que ajuda). */
export async function queryAll<T = Record<string, unknown>>(d1: D1Database, stmt: Frag): Promise<T[]> {
  bump(d1);
  try {
    const res = await d1
      .prepare(stmt.text)
      .bind(...stmt.params)
      .all<T>();
    return res.results;
  } catch (e) {
    throw mapDbError(e);
  }
}

export async function queryFirst<T = Record<string, unknown>>(d1: D1Database, stmt: Frag): Promise<T | null> {
  const rows = await queryAll<T>(d1, stmt);
  return rows[0] ?? null;
}

/** Várias leituras numa única chamada ao D1 (conta como 1 subrequest). */
export async function queryMany(d1: D1Database, stmts: Frag[]): Promise<Array<Record<string, unknown>[]>> {
  const out = await runBatch(d1, stmts);
  return out.map((r) => (r.results ?? []) as Record<string, unknown>[]);
}
