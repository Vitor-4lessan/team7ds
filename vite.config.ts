import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));

// O site (React) e a API (Worker) sobem juntos: `npm run dev` e `npm run build` cuidam dos dois.
export default defineConfig({
  // No teste automático (npm run e2e) o banco local fica numa pasta própria, sem tocar no seu banco de desenvolvimento.
  plugins: [
    react(),
    tailwindcss(),
    cloudflare(process.env.T7_E2E ? { persistState: { path: ".wrangler/e2e-state" } } : undefined),
  ],
  resolve: { alias: { "@shared": at("./shared"), "@": at("./src") } },
});
