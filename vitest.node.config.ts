import { defineConfig } from "vitest/config";

// Testes que rodam em Node puro: serviços do Worker contra SQLite real (`worker/test-node`, D1 simulado em node:sqlite,
// com as migrações REAIS), esquemas e KDF de `shared/` (o Workers limita o PBKDF2 a 100.000
// iterações, e a derivação de 600.000 é do navegador) e o Apps Script com Google simulado.
export default defineConfig({
  test: {
    environment: "node",
    include: ["shared/**/*.test.ts", "sheets/**/*.test.ts", "worker/test-node/**/*.test.ts"],
    testTimeout: 20000,
  },
});
