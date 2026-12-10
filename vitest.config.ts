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
            // par VAPID gerado só para os testes (não é segredo de produção)
            VAPID_PUBLIC_KEY: "BP4a60sYZN6jci7ZQcN_rnwLBQ87xDjlJkRDMyIvkK9IwH_dMR5m_u4JTv_oGWBFctOXtkEdMdzWPmY04eYiypQ",
            VAPID_PRIVATE_KEY: "iziDQwlzNeQduoC0wPLm0yBMssPF7rXD-4epxgj_X30",
            VAPID_SUBJECT: "mailto:teste@example.com",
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
