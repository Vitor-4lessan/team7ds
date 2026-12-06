import { drizzle } from "drizzle-orm/d1";
import * as schema from "./schema";

/** Drizzle: esquema, migrações e leituras tipadas. O SQL nativo (lotes com guarda) vive em ./raw. */
export function getDb(d1: D1Database) {
  return drizzle(d1, { schema });
}
export type Db = ReturnType<typeof getDb>;

export { guardStmt, queryAll, queryFirst, queryMany, runBatch } from "./raw";
export { schema };
