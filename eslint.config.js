// Configuração do ESLint: regras recomendadas; nada de estilo (isso é do Prettier).
import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "dist",
      ".wrangler",
      "node_modules",
      "bot/node_modules",
      "backups",
      "migrations",
      "worker-configuration.d.ts",
      "sheets",
      "e2e-results",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["worker/**/*.ts", "bot/**/*.ts", "shared/**/*.ts", "e2e/**/*.ts", "e2e/**/*.mjs"],
    languageOptions: { globals: { ...globals.node, ...globals.serviceworker } },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { "react-hooks": reactHooks },
    rules: { "react-hooks/rules-of-hooks": "error", "react-hooks/exhaustive-deps": "warn" },
  },
  {
    // Script de tema (navegador) e utilitário de linha de comando (Node).
    files: ["public/**/*.js"],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    files: ["scripts/**/*.mjs"],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    // Nos testes, as respostas JSON chegam sem tipo: `any` é aceito só aqui.
    files: ["**/*.test.{ts,tsx}", "worker/test/**/*.ts", "worker/test-node/**/*.ts", "src/test/**/*.{ts,tsx}"],
    rules: { "@typescript-eslint/no-explicit-any": "off" },
  },
  {
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
);
