import { createExecutionContext, createScheduledController, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CRON_CLEANUP, CRON_OUTBOX, CRON_RECONCILE } from "../crons";
import worker from "../index";
import { one, register, rows, setSlotLinks, setupFounder, sql } from "./helpers";

afterEach(() => vi.restoreAllMocks());

async function runCron(cron: string) {
  const ctx = createExecutionContext();
  await worker.scheduled!(createScheduledController({ cron }), env as never, ctx);
  await waitOnExecutionContext(ctx);
}

describe("cron", () => {
  it("reconcile (*/5) recupera pares fila↔vaga e o gatilho do outbox envia à planilha", async () => {
    const f = await setupFounder();
    const p = await register("10000003");
    await f.client.post(`/api/staff/players/${p.id}/application`, { decision: "APPROVE" });
    expect((await p.client.get("/api/me")).json.evaluation.state).toBe("QUEUED");
    // Alguém pôs o link direto no banco (sem passar pela API): só o cron percebe.
    await setSlotLinks([["WHATSAPP", 2]]);
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (_u, init) => {
      const items = (
        JSON.parse(JSON.parse(String((init as RequestInit).body)).payload) as { items: Array<{ key: string }> }
      ).items;
      return Response.json({ ok: true, results: items.map((i) => ({ key: i.key, ok: true })) });
    });
    await sql("UPDATE outbox SET next_try_at = 0");
    await runCron(CRON_RECONCILE);
    await runCron(CRON_OUTBOX);
    const me = (await p.client.get("/api/me")).json;
    expect(me.evaluation).toMatchObject({ state: "ASSIGNED", slot: { name: "Grupo de Avaliação 2" } });
    expect(spy).toHaveBeenCalled();
    expect(await rows("SELECT id FROM outbox WHERE status = 'PENDING' AND next_try_at <= ?", Date.now())).toHaveLength(
      0,
    );
  });

  it("0 6 * * *: limpa sessões vencidas, contadores antigos e itens SENT antigos; o histórico fica", async () => {
    const f = await setupFounder();
    await register("10000003");
    const day = 24 * 3600 * 1000;
    await sql("UPDATE sessions SET last_seen_at = ? WHERE player_id = 2", Date.now() - 9 * day);
    await sql(
      "INSERT INTO throttle (key, fails, window_start, locked_until) VALUES ('uid:x', 3, ?, 0), ('uid:y', 10, ?, ?)",
      Date.now() - 2 * day,
      Date.now() - 2 * day,
      Date.now() + 100000,
    );
    await sql("UPDATE outbox SET status = 'SENT', sent_at = ? WHERE id = 1", Date.now() - 8 * day);
    await sql("UPDATE outbox SET status = 'SENT', sent_at = ? WHERE id = 2", Date.now() - 1 * day);
    const events = (await one("SELECT count(*) AS n FROM events")).n;
    await runCron(CRON_CLEANUP);
    expect(await rows("SELECT id_hash FROM sessions WHERE player_id = 2")).toHaveLength(0);
    expect(await rows("SELECT id_hash FROM sessions WHERE player_id = 1")).toHaveLength(1);
    expect((await rows<{ key: string }>("SELECT key FROM throttle WHERE key LIKE 'uid:%'")).map((r) => r.key)).toEqual([
      "uid:y",
    ]); // bloqueio ainda vigente
    expect(await rows("SELECT id FROM outbox WHERE id = 1")).toHaveLength(0);
    expect(await rows("SELECT id FROM outbox WHERE id = 2")).toHaveLength(1);
    expect((await one("SELECT count(*) AS n FROM events")).n).toBe(events);
    void f;
  });
});
