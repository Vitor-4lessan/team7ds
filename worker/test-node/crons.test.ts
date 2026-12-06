import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CRON_CLEANUP, CRON_OUTBOX, CRON_RECONCILE } from "../crons";

const root = path.resolve(import.meta.dirname, "../..");

describe("crons", () => {
  it("wrangler.jsonc declara exatamente os 3 gatilhos que o Worker trata (e cabe nos 5 do plano gratuito)", () => {
    const cfg = readFileSync(path.join(root, "wrangler.jsonc"), "utf8");
    const m = /"crons":\s*\[([^\]]*)\]/.exec(cfg);
    const declared = [...(m?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((x) => x[1]);
    expect(declared.sort()).toEqual([CRON_CLEANUP, CRON_OUTBOX, CRON_RECONCILE].sort());
    expect(declared.length).toBeLessThanOrEqual(5);
  });
  it("o módulo de entrada do Worker só exporta o manipulador padrão (o workerd recusa outras exportações)", () => {
    const src = readFileSync(path.join(root, "worker/index.ts"), "utf8");
    expect(src.match(/^export\s+(?!default)/gm) ?? []).toEqual([]);
  });
  it("os pontos de entrada de produção (Pages e cron) também só exportam o manipulador padrão", () => {
    for (const f of ["worker/pages-entry.ts", "worker/cron-entry.ts"]) {
      const src = readFileSync(path.join(root, f), "utf8");
      expect(src.match(/^export\s+(?!default)/gm) ?? [], f).toEqual([]);
    }
  });
  it("a produção usa o Pages só para /api/* e o Worker de cron só para scheduled", () => {
    expect(readFileSync(path.join(root, "worker/pages-entry.ts"), "utf8")).not.toMatch(/scheduled/);
    const cron = readFileSync(path.join(root, "worker/cron-entry.ts"), "utf8");
    expect(cron).toMatch(/scheduled:\s*handleScheduled/);
    expect(cron).not.toMatch(/handleFetch/);
  });
  it("o gatilho do outbox roda em minutos diferentes do reconcile (invocações separadas, cada uma com os seus 50 subrequests)", () => {
    const minutes = CRON_OUTBOX.split(" ")[0]!.split(",").map(Number);
    expect(minutes.every((n) => n % 5 !== 0)).toBe(true);
    expect(minutes).toHaveLength(12);
  });
});
