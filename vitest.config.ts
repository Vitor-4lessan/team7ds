import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig(async () => {
  const migrations = await readD1Migrations("./migrations");
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: "./wrangler.test.jsonc" },
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            // Segredos fictícios, só para os testes.
            PEPPER: "pepper-de-teste-pepper-de-teste-pepper-de-teste-0123456789",
            SHEETS_HMAC_SECRET: "segredo-hmac-de-teste",
            BOT_API_KEY: "chave-do-bot-de-teste",
            SHEETS_WEBAPP_URL: "https://script.example.invalid/exec",
          },
        },
      }),
    ],
    test: {
      include: ["worker/test/**/*.test.ts"], // worker/test-node roda em Node (npm run test:node)
      setupFiles: ["./worker/test/setup.ts"],
      testTimeout: 30000,
    },
  };
});
