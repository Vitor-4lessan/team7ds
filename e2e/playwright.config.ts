import { defineConfig, devices } from "@playwright/test";

// Configuração do teste automático de ponta a ponta. Quem sobe o servidor e o banco é `e2e/run.mjs` (npm run e2e).
export default defineConfig({
  testDir: "./tests",
  outputDir: "../e2e-results/artefatos",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 12_000 },
  reporter: [
    ["list"],
    ["html", { outputFolder: "../e2e-results/relatorio", open: "never" }],
    ["json", { outputFile: "../e2e-results/results.json" }],
  ],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://127.0.0.1:5199",
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    // E2E_NO_VIDEO=1 desliga a gravação (ambientes sem o ffmpeg do Playwright).
    video: process.env.E2E_NO_VIDEO ? "off" : "retain-on-failure",
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    // Ambientes sem acesso à internet (CI fechado) podem apontar para um Chromium já instalado: E2E_CHROMIUM_PATH=/caminho/chrome.
    // Sem a variável, o Playwright usa o navegador que ele mesmo baixou (`npx playwright install chromium`).
    ...(process.env.E2E_CHROMIUM_PATH ? { launchOptions: { executablePath: process.env.E2E_CHROMIUM_PATH } } : {}),
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
});
