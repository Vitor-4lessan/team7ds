import { handleFetch } from "./handlers";

// Produção — projeto Pages "team7ds" (https://team7ds.pages.dev): só atende /api/* (veja `_routes.json`, gerado por
// scripts/assemble-deploy.mjs). Os arquivos do site são servidos pelo próprio Pages, sem passar por este código.
// `ASSETS` é o binding padrão do Pages; só é usado se alguma rota fora de /api/* chegar aqui por engano.
export default {
  fetch: (request: Request, env: Cloudflare.Env & { ASSETS?: Fetcher }, ctx: ExecutionContext) => {
    const { pathname } = new URL(request.url);
    if (pathname === "/api" || pathname.startsWith("/api/")) return handleFetch(request, env, ctx);
    return env.ASSETS ? env.ASSETS.fetch(request) : new Response("Not found", { status: 404 });
  },
};
