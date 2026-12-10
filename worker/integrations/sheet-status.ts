import type { SheetStatusView } from "../../shared/api-types";
import { queryFirst } from "../db/raw";
import { sqlf } from "../db/sqlf";
import type { Bindings } from "../env";
import { isoOrNull } from "../lib/time";

/** NOT_CONFIGURED sem URL; senão FAILED se há item FAILED; senão PENDING se há PENDING; senão SYNCED. */
export async function getSheetStatus(env: Bindings): Promise<SheetStatusView> {
  const counts = await queryFirst<{ pending: number; failed: number }>(
    env.DB,
    sqlf`SELECT COALESCE(SUM(status = 'PENDING'), 0) AS pending, COALESCE(SUM(status = 'FAILED'), 0) AS failed FROM outbox`,
  );
  const s = await queryFirst<{ sheet_last_ok_at: number | null }>(
    env.DB,
    sqlf`SELECT sheet_last_ok_at FROM settings WHERE id = 1`,
  );
  const last = await queryFirst<{ last_error: string | null }>(
    env.DB,
    sqlf`SELECT last_error FROM outbox WHERE status IN ('PENDING', 'FAILED') AND tries > 0 AND last_error IS NOT NULL
         ORDER BY id DESC LIMIT 1`,
  );
  const pending = counts?.pending ?? 0;
  const failed = counts?.failed ?? 0;
  const configured = Boolean(env.SHEETS_WEBAPP_URL && env.SHEETS_HMAC_SECRET);
  const status = !configured ? "NOT_CONFIGURED" : failed > 0 ? "FAILED" : pending > 0 ? "PENDING" : "SYNCED";
  return { status, lastOkAt: isoOrNull(s?.sheet_last_ok_at), pending, failed, lastError: last?.last_error ?? null };
}
