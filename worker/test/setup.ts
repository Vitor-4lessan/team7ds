import { applyD1Migrations, reset } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, vi } from "vitest";

declare global {
  var __logs: string[];
}

// Cada teste começa com um banco novo (migrações + sementes) e com o log capturado.
beforeEach(async () => {
  await reset();
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  globalThis.__logs = [];
  vi.spyOn(console, "log").mockImplementation((...a) => void globalThis.__logs.push(a.map(String).join(" ")));
  vi.spyOn(console, "error").mockImplementation((...a) => void globalThis.__logs.push(a.map(String).join(" ")));
});
