# 7DS E-SPORTS — Stack Tecnológica e Infraestrutura

> **Papel deste documento:** listar **tudo o que é usado para construir e rodar** a aplicação: linguagens, frameworks, bibliotecas, ferramentas, serviços, contas, versões, limites e compatibilidade de navegadores. Ele **não** explica como o código é organizado (ver `arquitetura_backend_team7ds.md` e `arquitetura_frontend_team7ds.md`), **não** descreve o que a aplicação faz (ver `especificacao_funcional_team7ds.md`).
>
> As versões abaixo são as **travadas em `package-lock.json`** (e `bot/package-lock.json`). Os intervalos permitidos (`^`) estão em `package.json`.

---

## 1. Visão geral

A aplicação tem **quatro peças** que conversam por HTTPS, todas escritas em **TypeScript** (exceto o script da planilha, em JavaScript do Google):

| Peça | O que é | Onde roda |
| :-- | :-- | :-- |
| **Site** | aplicação de página única (React), com **TypeScript** | navegador da pessoa; arquivos servidos pela Cloudflare |
| **API** | servidor HTTP (Hono) + regras de negócio + banco | **Cloudflare Pages Functions** em produção; Worker único em desenvolvimento |
| **Tarefas agendadas** | 3 gatilhos de tempo (cron) | Worker **`team7ds-cron`** na Cloudflare |
| **Bot do Discord** | processo Node contínuo (discord.js) | hospedagem Node à parte (ex.: FadeHost) |
| **Planilha** | Google Sheets + Google Apps Script | Google |

O banco de dados é **um só** (Cloudflare D1, SQLite gerenciado) e é a fonte oficial de todos os dados. O site também é **instalável como aplicativo** (PWA) e, com a permissão da pessoa, recebe **notificações push** pelo navegador.

---

## 2. Infraestrutura: onde cada coisa fica

```
Navegador ──HTTPS──► Cloudflare Pages "team7ds"  (https://team7ds.pages.dev)
                      ├─ arquivos estáticos do site (grátis, não contam como requisição de código)
                      └─ /api/*  → _worker.js (Hono)  ──► D1 "team7ds-db"
                                                   ▲
Worker "team7ds-cron" (sem URL pública) ───────────┘  (reconcile · planilha e push · limpeza)
  ├─ envia lotes assinados (HMAC) ──► Google Apps Script ──► Google Sheets
  └─ envia push cifrado (VAPID) ──► serviço de push do navegador ──► aparelho da pessoa

Bot Node (FadeHost ou similar) ──HTTPS, Bearer BOT_API_KEY──► /api/bot/*  (Pages)
      └─ WebSocket/REST ──► Discord
```

| Componente | Serviço | Detalhe |
| :-- | :-- | :-- |
| Site + API (produção) | **Cloudflare Pages**, projeto `team7ds` | endereço `https://team7ds.pages.dev` (se o nome estiver em uso, a Cloudflare acrescenta um sufixo); `_routes.json` manda **só `/api/*`** ao código |
| Crons (produção) | **Cloudflare Workers**, Worker `team7ds-cron` | o Pages **não** executa Cron Triggers; `workers_dev` e `preview_urls` desligados; recusa qualquer `fetch` com 404 |
| Banco | **Cloudflare D1** `team7ds-db`, binding `DB` | mesmo banco para Pages e cron; migrações em `migrations/` |
| Segredos | variáveis secretas do Pages e do Worker de cron | `PEPPER`, `BOT_API_KEY`, `SHEETS_HMAC_SECRET`, `SHEETS_WEBAPP_URL` e, opcionais (push), `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (quem usa cada um: BACK §9.1) |
| Cabeçalhos de segurança | arquivo `public/_headers` | CSP (com `base-uri` e `form-action`), HSTS, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, COOP; `X-Robots-Tag: noindex, nofollow` nas áreas privadas; `/sw.js` sem cache (`no-cache`) e `/manifest.webmanifest` como `application/manifest+json`; cache imutável em `/assets/*` |
| Notificações push | **Web Push** (RFC 8030, cifra `aes128gcm` da RFC 8291 e VAPID/ES256 da RFC 8292) em `worker/lib/webpush.ts`, só com Web Crypto; service worker `public/sw.js` | opcional: ligado só com as três variáveis `VAPID_*`; o texto é sempre genérico; o envio roda no cron de 5 min (até 15 por execução) |
| Buscadores | `public/robots.txt`, `public/sitemap.xml`, `public/og-image.jpg` (JPEG 1200 × 630), `meta robots` e canônico por rota, JSON-LD `Organization` no `index.html` | só as 5 páginas públicas são indexáveis (FRONT §14); **Google Search Console** e **Bing Webmaster Tools** (gratuitos) acompanham a indexação |
| Planilha | **Google Apps Script** (aplicativo da Web) + **Google Sheets** | executa como o dono, acesso "qualquer pessoa" (a proteção é a assinatura HMAC) |
| Bot | hospedagem **Node ≥ 22.22** (a prevista é a **FadeHost**, com envio do código em zip e comando de início `npm start`; ela não documenta a versão do Node) | variáveis de ambiente no painel da hospedagem; precisa de saída para `discord.com`, para a conexão WebSocket `gateway.discord.gg:443` e para o endereço da API |
| Código-fonte | repositório Git privado no **GitHub** | **GitHub Actions** (`.github/workflows/ci.yml`): em cada *pull request* e *push* na `main`, no Node 24, roda `npm ci`, `verify:files`, `typecheck`, `lint`, `format:check`, `test:all` e, no bot, `typecheck` e `test`; só verifica, não publica |
| Desenvolvimento local | Vite + `workerd` local + D1/SQLite local | `npm run dev` sobe site e API **juntos**, no mesmo endereço |

**Dois modos do mesmo código** (a lógica fica em `worker/handlers.ts`):

| Modo | Entrada | Onde é usado |
| :-- | :-- | :-- |
| **Worker único** (`worker/index.ts`) | `fetch` + `scheduled` | desenvolvimento, testes e E2E (site, API e crons juntos; configuração em `wrangler.jsonc`) |
| **Produção dividida** | `worker/pages-entry.ts` (só `fetch`) e `worker/cron-entry.ts` (só `scheduled`) | Pages `team7ds` e Worker `team7ds-cron`, montados por `scripts/assemble-deploy.mjs` |

---

## 3. Tecnologias

### 3.1 Linguagens e formatos

| Item | Uso |
| :-- | :-- |
| **TypeScript 6.0** (modo estrito, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`) | site, API, bot, testes, contrato compartilhado |
| **SQL (SQLite)** | migrações, gatilhos, consultas manuais de operação |
| **JavaScript (V8 do Google Apps Script)** | `sheets/Code.gs` |
| **CSS** (Tailwind 4 + CSS próprio) | `src/styles/` |
| **JSON / JSONC** | `wrangler.jsonc`, `appsscript.json`, `discord-ids.json`, `manifest.webmanifest` |
| **Markdown** | a documentação do projeto |
| **Node.js ≥ 22.22** (recomendado **24 LTS**) | ferramentas, scripts `.mjs`, bot e testes |

### 3.2 Site (front-end)

| Biblioteca | Versão | Papel |
| :-- | :-- | :-- |
| **React / React DOM** | 19.3 | interface |
| **React Router** | 8.5 | rotas do navegador (`BrowserRouter`) |
| **TanStack Query** | 5.107 | cache e sincronização de dados da API |
| **React Hook Form** + **@hookform/resolvers** | 7.91 / 5.9 | formulários |
| **Zod** | 4.6 | validação (esquemas **compartilhados** com a API) |
| **Tailwind CSS** + **@tailwindcss/vite** | 4.3 | utilitários de estilo (sem `tailwind.config`; tokens em CSS) |
| **Radix UI** (pacote `radix-ui`) | 1.8 | peças acessíveis: diálogo, menu, gaveta, interruptor, caixa de seleção, rádio |
| **shadcn/ui** (estilo *new-york*, `components.json`) | — | componentes copiados para `src/components/ui/` |
| **class-variance-authority**, **clsx**, **tailwind-merge** | 0.7 / 2.1 / 3.7 | variantes e composição de classes |
| **Sonner** | 2.0 | avisos rápidos (toasts) |
| **lucide-react** | 1.70 | ícones |
| **motion** | 14.10 | animações em JavaScript |
| **Fontsource** (Inter, Oxanium, JetBrains Mono — variáveis) | 5.3 | fontes **hospedadas no próprio site** (nada de Google Fonts) |
| **Vite** + **@vitejs/plugin-react** | 8.3 / 6.2 | empacotador e servidor de desenvolvimento |
| **@cloudflare/vite-plugin** | 1.67 | roda o Worker junto do Vite e gera o build |
| **Service worker** (`public/sw.js`) + **Web App Manifest** (`manifest.webmanifest`, ícones `icon-192.png`, `icon-512.png`, `apple-touch-icon.png`) | — | instalação como aplicativo (`display: standalone`, início em `/painel`) e recebimento de notificações push; o service worker **não guarda páginas nem dados** (sem cache) |
| **APIs do navegador** `Notification`, `PushManager`, `ServiceWorkerRegistration` | — | permissão, inscrição do aparelho e exibição do aviso (`src/lib/push.ts`) |

### 3.3 API (back-end)

| Biblioteca / recurso | Versão | Papel |
| :-- | :-- | :-- |
| **Hono** | 4.13 | roteador HTTP, middlewares, cookies |
| **Drizzle ORM** + **drizzle-kit** | 0.45 / 0.31 | esquema tipado do banco e geração de migrações (as consultas de negócio usam SQL próprio, com `sqlf`) |
| **Zod** | 4.6 | validação do corpo, da query e dos parâmetros |
| **Web Crypto** (do runtime) | — | HMAC-SHA-256, SHA-256, (no navegador) PBKDF2 e, no push, ECDH P-256, HKDF, AES-128-GCM e ECDSA (VAPID) |
| **Cloudflare D1** | — | banco SQLite, lotes atômicos (`batch`) |
| **esbuild** | 0.28 | empacota `_worker.js` e o Worker de cron (`scripts/assemble-deploy.mjs`) |
| **@cloudflare/workers-types** | 5.2026… | tipos do runtime |
| **Wrangler** | 4.158 | CLI da Cloudflare (D1, Pages, Workers, segredos) |

### 3.4 Bot do Discord (`bot/`, pacote separado)

| Biblioteca | Versão | Papel |
| :-- | :-- | :-- |
| **discord.js** | 14.28 | conexão com o Discord (intents `Guilds` e `GuildMembers`) |
| **tsx** | 4.23 | executa o TypeScript direto (`npm start`) |
| **Vitest** / **TypeScript** | 5.1 / 6.0 | testes e tipos do bot |

O bot tem um **núcleo sem dependência do Discord** (`bot/src/core/`) e um **adaptador** fino (`bot/src/discord/adapter.ts`), o que permite testá-lo sem rede.

### 3.5 Planilha

| Recurso | Papel |
| :-- | :-- |
| **Google Apps Script** (runtime V8, fuso `America/Sao_Paulo`) | recebe os lotes assinados e grava as 3 abas |
| `LockService`, `ContentService`, `Utilities` (HMAC) | um envio por vez; resposta JSON; assinatura |
| **Google Sheets** | planilha de consulta (cópia de mão única) |

### 3.6 Ferramentas de desenvolvimento e teste

| Ferramenta | Versão | Papel |
| :-- | :-- | :-- |
| **Vitest** | 5.1 | testes do Worker (runtime Workers), de Node e do site |
| **@cloudflare/vitest-plugin** | 1.6 | roda os testes da API **dentro do `workerd`** com D1 local |
| **Testing Library** (React, jest-dom, user-event) | 16.3 / 7.0 / 14.6 | testes de componentes |
| **jsdom** | 29 | DOM nos testes do site |
| **Playwright** (`@playwright/test`) | 1.65 | teste E2E em **Chromium** |
| **ESLint 9** + typescript-eslint + eslint-plugin-react-hooks | 9.39 / 8.72 / 7.1 | análise estática |
| **Prettier** | 3.9 | formatação (120 colunas, aspas duplas, vírgula final) |
| **GitHub Actions** | — | integração contínua (`ci.yml`) |
| `node:sqlite` (Node) | — | SQLite real nos testes de Node e verificação de migrações |

Scripts de apoio (`scripts/`):

| Script | Papel |
| :-- | :-- |
| `assemble-deploy.mjs` | monta `dist/pages` e `dist/cron` a partir do build e recusa segredos, *source maps* e `database_id` de marcação |
| `deploy.mjs` · `deploy-sim.mjs` | publicam (Pages e Worker de cron) · simulam a publicação sem credenciais |
| `check-migrations.mjs` | aplica as migrações reais num SQLite isolado (do zero e sobre banco legado) e confere integridade e catálogos |
| `verify-files.mjs` | verificação estática: arquivos, imports, migrações, scripts, segredos e paridade do catálogo de permissões (TypeScript × SQL) |
| `debug-full.mjs` | executa todas as fases de verificação e gera `e2e-results/RELATORIO.md` |
| `fake-sheets.mjs` · `bot-smoke.mjs` · `stress-local.mjs` | planilha e bot simulados para uso local · carga local contra o build |
| `gen-vapid.mjs` | gera o par de chaves VAPID do push (a privada é segredo) |
| `set-site-url.mjs` | troca o endereço público do site em todos os arquivos que o repetem (exige `https://` e nenhum caminho) |
| `derive-key.mjs` · `delete-player.sql` | deriva a chave da senha (mesma conta de `shared/kdf.ts`) · exclui uma conta (operação do Fundador) |

---

## 4. Fluxo de construção e publicação (resumo)

| Etapa | Comando | O que gera |
| :-- | :-- | :-- |
| Desenvolver | `npm run dev` | site + API em `http://localhost:5173` |
| Pré-visualizar o build | `npm run preview` | `vite build` e depois `vite preview` |
| Construir | `npm run build` | confere tipos → `vite build` → `scripts/assemble-deploy.mjs` monta `dist/pages` (site + `_worker.js` + `_routes.json` + `wrangler.jsonc` gerado) e `dist/cron` (Worker de cron) |
| Simular publicação | `npm run deploy:sim` | verificações da montagem e da configuração, sem publicar nada e sem credenciais |
| Criar o projeto Pages (uma vez) | `npm run pages:create` | `wrangler pages project create team7ds --production-branch main` |
| Migrar o banco | `npm run db:migrate:remote` (`db:migrate:local` no computador) | aplica as migrações em `migrations/` |
| Publicar | `npm run deploy` | `build:deploy` + Worker de cron + Pages (usa uma pasta temporária) |
| Publicar só o site | `npm run deploy:site` (e `deploy:cron` para o Worker de cron) | necessário depois de gravar segredos novos no Pages |
| Trocar o endereço do site | `node scripts/set-site-url.mjs https://…` | atualiza `site.ts`, `index.html`, `robots.txt`, `sitemap.xml` e o exemplo do bot |

Procedimento completo, com segredos por destino, planilha, bot, conferências e rotina: **BACK §15**.

O `assemble-deploy` **recusa terminar** se achar arquivo de segredo, *source map* ou qualquer valor do seu `.dev.vars` dentro de `dist/pages` ou `dist/cron`, e (com `--require-real-db`) se o `database_id` ainda for o de marcação (zeros).

---

## 5. Compatibilidade de navegadores

| Requisito do site | Consequência |
| :-- | :-- |
| **HTTPS obrigatório** | a derivação da senha usa `crypto.subtle`, que só existe em contexto seguro (`localhost` também vale); o cookie de sessão é `__Host-` com `Secure` |
| **Tailwind 4** | exige navegadores com `@layer`, `color-mix()` e propriedades CSS modernas: **Chrome/Edge 111+, Safari 16.4+, Firefox 128+** |
| **PBKDF2 com 600.000 iterações** no aparelho | leva de décimos de segundo a poucos segundos em celulares antigos; a tela mostra "enviando" e **não trava** |
| **`localStorage`** | guarda só o tema (`t7ds-theme`) e "reduzir animações" (`t7ds-motion`); se bloqueado, o site funciona e usa os padrões |
| **CSP sem `unsafe-eval` e sem script inline** | por isso o tema é aplicado por `public/theme-init.js` (arquivo externo) e o Zod roda em modo `jitless` |
| **Notificações push** | exigem permissão da pessoa e service worker: Chrome, Edge e Firefox no computador e no Android; **no iPhone, só com o site instalado na tela inicial (iOS 16.4 ou mais novo)**; sem suporte, a seção some ou explica o motivo e o site segue igual |
| Internet Explorer | **não suportado** (a *meta* `X-UA-Compatible` do `index.html` não muda isso) |

O teste automático (E2E) cobre **Chromium**; os outros navegadores devem ser conferidos à mão.

---

## 6. Limites do plano gratuito e capacidade

Limites do plano gratuito (revisar nas páginas oficiais antes de crescer):

| Recurso | Limite gratuito | Uso medido/estimado (120 contas) |
| :-- | :-- | :-- |
| Requisições de código (Workers/Functions) | 100.000/dia | ≈ 20.300/dia (20 %); o bot ocioso é o maior consumidor (≈ 7.700) |
| CPU | 10 ms por requisição/cron | PBKDF2 pesado **não** roda no servidor: o servidor só faz HMAC |
| Subrequests por invocação | 50 (cada chamada ao D1 conta) | `reconcile` estável: 9; pior caso ≤ 40 (teto de 24 antes de abrir etapa cara) |
| Cron Triggers | 5 **por conta** | 3 usados |
| Push (no cron de 5 min) | as 50 chamadas por invocação incluem os envios | no máximo 15 envios por execução; o que passar segue na execução seguinte |
| Arquivos estáticos | 20.000 arquivos, 25 MiB cada; entrega gratuita | — |
| D1 | 5 milhões de linhas lidas/dia, 100 mil escritas/dia, 500 MB por banco | ≈ 2 % de leitura, < 5 % de escrita |
| Apps Script (conta comum) | 6 min/execução, 20.000 chamadas de URL/dia | lotes de até 20 itens a cada 5 min |
| Discord | 50 req/s; 1.000 IDENTIFY por 24 h (estourar reinicia o token) | o bot espera 5 min antes de sair após falha de login |
| Planilha (Google) | 10 milhões de células por planilha | aba Histórico só cresce |


---

## 7. Contas necessárias (todas do Fundador)

| Conta | Para quê |
| :-- | :-- |
| **Cloudflare** (gratuita, sem cartão) | Pages, Worker de cron e D1 |
| **Google** | planilha e Apps Script |
| **Discord** (portal de desenvolvedores) | aplicação do bot e token |
| **Hospedagem do bot** | processo Node 24 horas por dia (**FadeHost** ou outra com saída para `discord.com`, `gateway.discord.gg` e `pages.dev`) |
| **GitHub** | repositório privado do código e integração contínua |
| **Google Search Console** e **Bing Webmaster Tools** | gratuitos; verificação por *meta tag* no `index.html` e envio do `sitemap.xml` (FRONT §14.2) |
| **Domínio próprio** | **opcional** (o `pages.dev` basta); permite regras de WAF da Cloudflare (BACK §9.4) |

Guardar em local seguro (fora do repositório): `PEPPER`, `BOT_API_KEY`, `SHEETS_HMAC_SECRET`, `VAPID_PRIVATE_KEY` (se o push for usado), token do bot e as URLs do Apps Script e do Pages.

---

## 8. O que não faz parte da stack

Não há servidor próprio, e-mail transacional, SMS, CDN de terceiros, Google Fonts, analytics, cookies de rastreamento, serviço de pagamento, bibliotecas de autenticação externas (a autenticação é própria) nem aplicativo móvel nativo (o site é instalável como PWA). O navegador do site não faz chamadas a nenhum domínio além do seu (`connect-src 'self'`); as chamadas de saída são do Worker (planilha e serviços de push dos navegadores) e do bot (Discord).

---

## 9. Documentação oficial de referência

- Cloudflare Pages / Workers / D1 / Wrangler: `developers.cloudflare.com`
- Hono: `hono.dev` · Drizzle: `orm.drizzle.team` · Zod: `zod.dev`
- React: `react.dev` · React Router: `reactrouter.com` · TanStack Query: `tanstack.com/query`
- Tailwind: `tailwindcss.com` · Radix: `radix-ui.com` · shadcn/ui: `ui.shadcn.com`
- Push API e service workers: `developer.mozilla.org` · discord.js: `discord.js.org` · Portal do Discord: `discord.com/developers`
- Apps Script: `developers.google.com/apps-script`
- Vitest: `vitest.dev` · Playwright: `playwright.dev`
- Search Console: `search.google.com/search-console` · Bing: `bing.com/webmasters` · PageSpeed: `pagespeed.web.dev`
