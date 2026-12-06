import { handleScheduled } from "./handlers";

// Produção — Worker "team7ds-cron": só executa os 3 crons (o Pages não tem Cron Triggers). Não tem rota pública
// (workers_dev e preview_urls desligados em wrangler.jsonc gerado); o `fetch` existe apenas para recusar qualquer chamada.
export default {
  fetch: () => new Response("Not found", { status: 404 }),
  scheduled: handleScheduled,
};
