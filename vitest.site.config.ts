import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));

// Testes do site: jsdom + Testing Library; a API é simulada com `fetch` falso (sem rede real).
export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@shared": at("./shared"), "@": at("./src") } },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
    setupFiles: ["./src/test/setup.ts"],
    css: false,
    testTimeout: 15000,
  },
});
