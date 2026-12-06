import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Raiz do projeto (a pasta com o package.json). */
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const PORT = Number(process.env.E2E_PORT ?? 5199);
export const BASE_URL = process.env.E2E_BASE_URL ?? `http://127.0.0.1:${PORT}`;
/** Banco local ISOLADO do teste: o seu banco de desenvolvimento (.wrangler/state) nunca é tocado. */
export const STATE_DIR = path.join(ROOT, ".wrangler", "e2e-state");
export const OUT_DIR = path.join(ROOT, "e2e-results");
/** Senha de todas as contas de teste (≥ 8, com letra e número). */
export const PASSWORD = "Teste1234";

/** Lê o .dev.vars (só para o BOT_API_KEY do teste da rota do bot). */
export function readDevVars(): Record<string, string> {
  const file = path.join(ROOT, ".dev.vars");
  const out: Record<string, string> = {};
  if (!existsSync(file)) return out;
  for (const raw of readFileSync(file, "utf8")
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const i = line.indexOf("=");
    if (i > 0)
      out[line.slice(0, i).trim()] = line
        .slice(i + 1)
        .trim()
        .replace(/^["']|["']$/g, "");
  }
  return out;
}
