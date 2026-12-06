import { queryAll, runBatch } from "../db/raw";
import { inList, sqlf } from "../db/sqlf";
import { now } from "./time";

/** Segundos até o fim do bloqueio mais longo entre as chaves; 0 se nenhuma está bloqueada. */
export async function lockedFor(d1: D1Database, keys: string[]): Promise<number> {
  const t = now();
  const rows = await queryAll<{ locked_until: number }>(
    d1,
    sqlf`SELECT locked_until FROM throttle WHERE locked_until > ${t} AND key IN ${inList(keys)}`,
  );
  let max = 0;
  for (const r of rows) max = Math.max(max, r.locked_until);
  return max > t ? Math.ceil((max - t) / 1000) : 0;
}

export interface HitRule {
  key: string;
  limit: number;
  windowMs: number;
  lockMs: number;
}

export interface Reservation {
  /** Segundos de bloqueio; 0 = a tentativa foi reservada e pode seguir. */
  wait: number;
  /** Devolve a tentativa reservada (ex.: login correto não conta como falha). */
  refund(keys?: string[]): Promise<void>;
}

/**
 * Reserva UMA tentativa por chave, de forma atômica, ANTES de verificar a senha.
 * Cada chave é uma única instrução (UPSERT ... WHERE não bloqueada ... RETURNING): como o SQLite
 * serializa as gravações, requisições paralelas não passam do limite. A tentativa que atinge `limit`
 * ainda segue, mas bloqueia as próximas por `lockMs`; sem linha de retorno = chave já bloqueada.
 * No UPSERT, todas as expressões de SET leem os valores ANTIGOS da linha.
 */
export async function reserveAttempts(d1: D1Database, rules: HitRule[]): Promise<Reservation> {
  const t = now();
  const results = await runBatch(
    d1,
    rules.map(
      (r) => sqlf`
        INSERT INTO throttle (key, fails, window_start, locked_until)
        VALUES (${r.key}, 1, ${t}, ${r.limit <= 1 ? t + r.lockMs : 0})
        ON CONFLICT(key) DO UPDATE SET
          fails = CASE WHEN window_start + ${r.windowMs} <= ${t} THEN 1 ELSE fails + 1 END,
          window_start = CASE WHEN window_start + ${r.windowMs} <= ${t} THEN ${t} ELSE window_start END,
          locked_until = CASE
            WHEN (CASE WHEN window_start + ${r.windowMs} <= ${t} THEN 1 ELSE fails + 1 END) >= ${r.limit}
              THEN ${t + r.lockMs}
            ELSE locked_until END
        WHERE locked_until <= ${t}
        RETURNING fails`,
    ),
  );
  const reserved = rules.filter((_, i) => (results[i]?.results?.length ?? 0) > 0);

  const refund = async (keys?: string[]): Promise<void> => {
    const list = reserved.filter((r) => !keys || keys.includes(r.key));
    if (list.length === 0) return;
    await runBatch(
      d1,
      list.map(
        (r) => sqlf`
          UPDATE throttle SET
            fails = CASE WHEN fails > 0 THEN fails - 1 ELSE 0 END,
            locked_until = CASE WHEN locked_until = ${t + r.lockMs} THEN 0 ELSE locked_until END
          WHERE key = ${r.key}`,
      ),
    );
  };

  if (reserved.length === rules.length) return { wait: 0, refund };

  // Alguma chave já estava bloqueada (corrida): devolve as outras e informa o tempo restante.
  await refund();
  const wait = await lockedFor(
    d1,
    rules.map((r) => r.key),
  );
  return { wait: Math.max(wait, 1), refund: async () => undefined };
}

export async function clearThrottle(d1: D1Database, key: string): Promise<void> {
  await runBatch(d1, [sqlf`DELETE FROM throttle WHERE key = ${key}`]);
}
