import { handleFetch, handleScheduled } from "./handlers";

// Entrada de desenvolvimento/testes: site + API + crons no mesmo Worker (veja worker/handlers.ts).
// Em produção o site e a API sobem no Pages (worker/pages-entry.ts) e os crons no Worker team7ds-cron (worker/cron-entry.ts).
export default {
  fetch: handleFetch,
  scheduled: handleScheduled,
} satisfies ExportedHandler<Cloudflare.Env>;
