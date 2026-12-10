# 7DS E-SPORTS — Arquitetura do Front-end

> **Papel deste documento:** explicar **como o site (React) é organizado e como ele conversa com a API**: pastas, rotas, componentes, estado, formulários, consumo da API, autenticação no navegador e acessibilidade em código. **Não repete** regras de negócio (ver `arquitetura_backend_team7ds.md`, citado como BACK; o que o produto faz está em `especificacao_funcional_team7ds.md`, ESPEC), nem a aparência detalhada — cores, fontes, espaços, componentes visuais e estados de interação ficam no `guia_completo_design_frontend_team7ds.md` (DESIGN). Tecnologias e versões: `stack_tecnologica_team7ds.md` (STACK).

---

## 1. Visão geral

- **Aplicação de página única** (SPA) em **React 19 + TypeScript**, empacotada pelo **Vite**; roteamento no navegador com **React Router** (`BrowserRouter`).
- **Mesmo endereço da API:** todas as chamadas são relativas (`/api/...`). Em desenvolvimento o Vite e o Worker sobem juntos; em produção o **Cloudflare Pages** entrega os arquivos e manda só `/api/*` ao código (STACK §2).
- **O servidor é a autoridade.** O site só **decide o que mostrar** (menu e telas conforme as permissões recebidas); toda ação é de novo conferida pela API.
- **Sem estado de negócio no navegador:** os dados vêm do **TanStack Query** (cache em memória, limpo ao entrar/sair); o único dado persistente local é a preferência de tema e de animações (`localStorage`).
- **Sem atualização otimista:** nada aparece como "feito" antes da resposta da API; falha ambígua diz que **nada foi confirmado**.
- **Contrato compartilhado:** tipos, esquemas Zod, limites e a derivação da chave da senha vêm de `shared/` (alias `@shared`), os **mesmos** do servidor (BACK §16).

Aliases de importação: `@` → `src/`, `@shared` → `shared/` (`vite.config.ts`, `tsconfig*.json`).

---

## 2. Organização das pastas

```
index.html base da página (meta de SEO/redes sociais, favicon, manifest, theme-init.js)
public/                 _headers (CSP, cabeçalhos e noindex das áreas privadas), robots.txt, sitemap.xml, og-image.jpg, favicon.ico, theme-init.js, sw.js (service worker do push), manifest.webmanifest, icon-192.png, icon-512.png, apple-touch-icon.png
src/
  main.tsx              entrada: zodConfig → QueryClientProvider → BrowserRouter → <App/>
  app/
    App.tsx             registra o tratamento de "sessão perdida"
    AppFrame.tsx        camadas de efeito + AppShell + rotas; monta o menu a partir de `me`; liga `useSeo()`
    routes.tsx          todas as rotas (telas carregadas sob demanda), dentro de um ErrorBoundary
    guards.tsx          RequireSession · RequireScreen · Guard · RedirectIfSession · PageLoading
    RouteTransition.tsx entrada suave de página (biblioteca motion, carregada depois)
  pages/                uma tela por arquivo
    Home · Apply · Login · Dashboard · Profile · NotFound · ErrorPage
    legal/              Privacy · Terms · Contact · LegalPage   (páginas institucionais)
    staff/              Summary · Notifications · Applications · ApplicationDetail · Evaluations · History
    mod/                Members · Divisions · BanRequests · Integrations · Permissions · Settings
  features/             lógica por assunto (hooks + peças específicas)
    account/            hooks (useMe, usePublicStatus, useLogout), ApplyForm, LoginForm, Steps,
                        EnterButton, DiscordLink, Contacts, PushSettings, formUtils
    player/             EvaluationPanel, Timeline, hooks
    staff/              hooks, actions, EventItem
    mod/                hooks, SaveBar
  components/
    ui/                 peças base (shadcn/Radix): button, dropdown-menu, checkbox, alert-dialog, sheet,
                        sonner, radio-group, switch, skeleton
    common/             peças de produto: FormField, PasswordField, ChoiceGroup, SwitchField, DataTable,
                        StatusBadge, Alert, states, PageHeader, ConfirmDialog, DescriptionList,
                        RecruitmentPill, CountUp, Reveal, ScrollLink, AuthCard, ErrorBoundary
    layout/             AppShell, Header, Nav, SideNav, MobileNav, Footer, DocLinks, Container, Wordmark, ThemeSwitch
    hud/                RuleCard, StatCard, Crosshair, CornerBrackets, HudCaption, ScrollRail
    fx/                 HudBackdrop, BackgroundFx, TacticalCursor, ScreenOverlay, GlitchText, ScrambleText
  content/
    clan.ts             textos oficiais do clã (CÓPIA do README.md)
    legal.ts            textos de Privacidade e Termos (+ LEGAL_UPDATED)
  lib/
    api.ts              ÚNICO lugar com `fetch`
    errors.ts           ApiError, mensagens por código, isConflict/isUncertain
    query.ts            QueryClient, chaves do cache, invalidações
    mutation.ts         useApiMutation (ciclo de toda ação)
    permissions.ts      can/canSub/canEither, menu, canOpen
    labels.ts           códigos → texto e tom (cor)
    permissionLabels.ts nomes em português das permissões
    format.ts           datas (fuso de Brasília) e telefone
    theme.ts · media.ts tema e movimento reduzido · hooks de media query
    page.ts             usePageTitle · seo.ts  useSeo (robots, descrição e canônico por rota) · push.ts  apoio ao push do navegador
    smoothScroll.ts · fx/  rolagem suave · algoritmos dos efeitos (`flowField.ts` = fundo animado, `scramble.ts` = quadros do efeito de letras embaralhadas)
    cn.ts · zodConfig.ts   mescla de classes · Zod sem eval
  styles/               fonts.css · tokens.css · globals.css  (DESIGN)
  test/                 setup.ts · utils.tsx (renderWithProviders, mockApi)
```

**Regra de dependência:** `pages → features → components/lib`; `components` e `lib` **não** importam de `pages`.

**Endereço e páginas indexáveis (`src/content/site.ts`):** `SITE_URL` (`https://team7ds.pages.dev`), `SITE_NAME`, `DEFAULT_DESCRIPTION` e `INDEXABLE` (as 5 páginas públicas, cada uma com descrição própria). É a **única fonte** para o código; `index.html`, `public/robots.txt` e `public/sitemap.xml` repetem o endereço e precisam concordar com ele (§14).

**Conteúdo do clã (`src/content/clan.ts`):** copia marca, comunidade, tag, jogo, ID do clã, lema, pilares, 10 regras, 4 etapas de "Como entrar" e a **rede exibida** (TikTok `@team7ds.bs`) e o contato do fundador (Instagram `@vitor_4lessan`, só na página Contato). A fonte da verdade é o `README.md`; **toda mudança lá deve ser replicada aqui à mão**. Discord e WhatsApp **nunca** aparecem em páginas públicas. `src/content/legal.ts` descreve o que o sistema realmente coleta; se o código passar a coletar algo novo, atualize o arquivo e `LEGAL_UPDATED` (os textos exigem revisão humana antes de publicar).

---

## 3. Rotas e guardas

Todas as telas, exceto a Home, são carregadas **sob demanda** (`lazy`), de modo que o visitante não baixa o código da equipe.

| Rota | Tela | Acesso |
| :-- | :-- | :-- |
| `/` | Início (herói, regras, como entrar, redes) | todos |
| `/recrutamento` | Cadastro | visitante (com sessão → `/painel`) |
| `/login` | Entrar | visitante (com sessão → `/painel`) |
| `/privacidade` · `/termos` · `/contato` | páginas institucionais | todos |
| `/painel` | Meu processo | sessão |
| `/painel/perfil` | Perfil: dados, **Contatos** (incluir o outro canal, com senha), vínculo do Discord (só com Discord informado) e **Notificações no aparelho** | sessão |
| `/gestao` | Resumo | `resumo` |
| `/gestao/notificacoes` | Notificações | `notificacoes` |
| `/gestao/inscricoes` · `/gestao/inscricoes/:id` | Inscrições e detalhe | `inscricoes` |
| `/gestao/avaliacoes` | Avaliações | `avaliacoes` |
| `/gestao/historico` | Histórico | `historico` |
| `/gestao/membros` | Membros | `membros` |
| `/gestao/divisoes` | Divisões | `divisoes` |
| `/gestao/banimentos` | Banimentos | `banimentos` |
| `/gestao/integracoes` | Integrações | `integracoes` |
| `/gestao/permissoes` · `/gestao/configuracoes` | telas do Fundador | `permissoes` · `configuracoes` |
| `*` | Página não encontrada | todos |

> **Não existe `/regras`:** as regras ficam na Home; a rota **não existe**.

**Guardas** (`app/guards.tsx`):

| Guarda | Comportamento |
| :-- | :-- |
| `RequireSession` | carregando → esqueleto; erro → `ErrorState` com "Tentar de novo"; sem sessão → `Navigate` para `/login?from=<caminho>` |
| `RequireScreen screen=…` | sem direito → "Acesso restrito" (`ForbiddenState`), **sem pedir nenhum dado** |
| `Guard` | `RequireSession` + `RequireScreen` (todas as rotas `/gestao/*`) |
| `RedirectIfSession` | com sessão, leva a `/painel`; se `GET /api/session` falhar, trata como visitante |

**A mesma regra do menu vale para a rota** (`lib/permissions.ts`): `canOpen(me, id)` usa a mesma lista que monta o menu — **item oculto = rota bloqueada**. Regras (cada item da lista `STAFF`/`FOUNDER`):

| Tela (`id`) | Aparece para quem tem… |
| :-- | :-- |
| `resumo` | `viewDashboard` |
| `notificacoes` | `viewNotifications` **ou** (Subadmin) `resolveDivisionNotifications` |
| `inscricoes` | `viewApplications` |
| `avaliacoes` | `viewEvaluations` |
| `membros` | `viewMembers` **ou** (Subadmin) `viewDivisionMembers` |
| `divisoes` | `viewDivisionManagement` **ou** `viewDivisionMembers` (Subadmin) **ou** `viewOwnDivisionHistory` |
| `banimentos` | `reviewBanRequests` **ou** (Subadmin) `requestMemberBan` |
| `historico` | `viewGlobalHistory` **ou** `viewMemberHistory` |
| `integracoes` | `viewSheetStatus` **ou** `viewDiscordStatus` **ou** `manageIntegrations` |
| `permissoes`, `configuracoes` | `founder` |

`can(me, nome)` confere `me.permissions` (o Fundador recebe todas + `founder`); `canSub(me, divisaoId, nome)` e `canSubAny` conferem `me.subadminOf`. **Nenhum item "cinza"**: sem direito, o item nem é montado.

**Menu:** `headerNav(me)` — visitante: *Início, Recrutamento*; com sessão: *Início, Meu processo, Perfil* e, havendo algum direito de gestão, *Gestão* (leva ao primeiro item permitido). `sideNav(me)` monta o menu lateral/gaveta com os grupos **Gestão** e **Fundador**. O selo de notificações vem de `me.notificationsUnread`; o de avisos do jogador, de `me.unseenNotices`.

**Foco e título a cada troca de rota** (`AppShell`): sobe ao topo, leva o foco ao `h1` da página (ou ao `main#conteudo`) e anuncia "Página: …" numa região `aria-live`; cada página define `<title>` com `usePageTitle` (`"Página — 7DS E-SPORTS"`; a Home usa "Clã brasileiro de Blood Strike — 7DS E-SPORTS"), e `useSeo` ajusta os metadados de busca da rota (§14). Não há link "pular para o conteúdo" (decisão do dono).

**Sessão perdida:** `App.tsx` registra `setSessionLostHandler`: um `401` fora do login/cadastro/`GET /session` limpa o cache e navega para `/login?from=…&expired=1`.

---

## 4. Componentes

Três camadas, da mais genérica à mais ligada ao produto (a aparência de cada um está no DESIGN §6):

| Camada | Exemplos | Regras |
| :-- | :-- | :-- |
| **`ui/`** | `Button` (variantes `primary`, `outline`, `ghost`, `destructive`, `link`; `loading`/`loadingText`), `DropdownMenu`, `AlertDialog`, `Sheet`, `Switch`, `Checkbox`, `RadioGroup`, `Skeleton`, `Toaster` | base shadcn/Radix; **acessibilidade vem do Radix** (foco preso em diálogos, `Esc`, teclado) |
| **`common/`** | `FormField` (rótulo, ajuda, erro, `aria-invalid`), `PasswordField`, `ChoiceGroup`, `SwitchField`, `DataTable`, `StatusBadge`/`Badge`, `Alert`, `ConfirmDialog`, `PageHeader`, `DescriptionList`, `LoadingState`/`EmptyState`/`ErrorState`/`ForbiddenState`, `RecruitmentPill` | reutilizadas por todas as telas |
| **`layout/`, `hud/`, `fx/`** | `AppShell`, `Header`, `Nav`, `SideNav`, `MobileNav`, `Footer`/`DocLinks`, `Wordmark`; `CornerBrackets`, `HudCaption`, `RuleCard`, `StatCard`; `BackgroundFx`, `TacticalCursor` | estrutura e identidade visual |

Componentes de comportamento relevante:

- **`StatusBadge axis=… code=…`** traduz um **código do servidor** em texto e tom (`lib/labels.ts`: `application`, `attempt`, `member`, `integration`, `slot`, `sheet`, `role`). Código desconhecido vira **"Estado desconhecido"**, nunca o código cru. Todo estado aparece **com texto** (cor nunca é o único sinal).
- **`DataTable`**: tabela larga (≥ 900 px) rola **dentro da própria região** (focável por teclado, com nome); em telas estreitas vira **cartões**. A coluna `primary` vira link da linha (`rowHref`); "Carregar mais" leva o foco ao primeiro item novo. Estados internos: carregando (esqueleto), erro (com tentar de novo), vazio.
- **`ConfirmDialog`**: confirmação para ações irreversíveis ou críticas (permissão sensível, desativar divisão, aprovar banimento…). Ao fechar, devolve o foco a quem o abriu; quando esse elemento some junto com a ação (item de menu que desmonta), a tela passa `returnFocusTo` para apontar onde o foco deve voltar (ex.: o botão de ações da linha em Membros).
- **`SaveBar`** (`features/mod`): botão **Salvar** da seção, desabilitado sem alterações ("Sem alterações."), com `loading` e o erro do servidor; as telas de Configurações enviam **só o que mudou**.
- **`EvaluationPanel`**, **`Timeline`**, **`DiscordLink`**, **`Contacts`**, **`PushSettings`**, **`Steps`**, **`EnterButton`**: peças das telas do jogador e da Home (§15).
- **`fx/`**: o fundo (canvas), o cursor tático e as camadas de tela entram **depois do primeiro conteúdo** (`requestIdleCallback`, com atraso de segurança) e são carregados com `lazy` (§11).

---

## 5. Gerenciamento de estado

**Dados do servidor → TanStack Query** (`lib/query.ts`). **Estado de formulário → React Hook Form.** **Estado de interface local → `useState`.** Não há Redux nem contexto global de dados.

### 5.1 Cache

| Constante | Valor | Uso |
| :-- | :-- | :-- |
| `STALE_MS` | 30 s | padrão |
| `STALE_PUBLIC_MS` | 60 s | `GET /public/status` |
| `POLL_MS` | 60 s | atualização automática **só** em Resumo, Avaliações e Planilha, **só com a aba visível** |

`retry`: uma nova tentativa apenas para falha de rede ou `5xx`; `refetchOnWindowFocus` ligado. O cache fica **só na memória** e é **limpo ao entrar, cadastrar, sair ou perder a sessão**.

### 5.2 Chaves hierárquicas (`keys`)

`me`, `meEvents`, `public.status`, `staff.summary`, `staff.players(filtro,q)`, `staff.player(id)`, `staff.evaluation`, `staff.events(escopo)`, `mod.slots`, `mod.settings`, `mod.members(situação,q)`, `mod.divisions`, `mod.sheet`, `mod.discord`, `mod.bans`, `mod.permissions`, `notifications(aba)`.

### 5.3 Depois de… → invalidar… (`invalidateAfter`)

| Depois de | Invalida |
| :-- | :-- |
| ação do jogador (escolher plataforma, "Já entrei", vínculo) | `me` |
| decisão sobre cadastro/avaliação | `staff`, `mod.members` |
| configuração (`modConfig`) | `mod`, `staff.summary`, `staff.evaluation`, `public` |
| mudança de membro | `mod.members`, `staff`, `mod.bans`, `notifications` |
| mudança de divisão | `mod.divisions`, `mod.members`, `staff` |

### 5.4 Ciclo de toda ação (`useApiMutation`)

**enviar → resposta da API → invalidar → aviso (toast) de sucesso.** Em **`STATE_CHANGED`** (o registro mudou), a tela também invalida para mostrar o estado novo. O aviso de sucesso só aparece **depois** da resposta. `isUncertain(e)` marca os códigos em que não se sabe se o servidor gravou (`NETWORK`, `PAYLOAD_TOO_LARGE`, `REQUEST_TIMEOUT`, `INTERNAL_ERROR`, qualquer `5xx`): a mensagem é "Não foi possível concluir agora. **Nada foi confirmado**; tente de novo."

Listas longas usam `useInfiniteQuery` com **cursor** (`nextCursor` → `?before=`).

---

## 6. Consumo da API (`lib/api.ts`)

- **Único lugar com `fetch`.** Chamadas relativas a `/api`, `credentials: "same-origin"`, `Accept: application/json`; `Content-Type: application/json` só quando há corpo. **Prazo de 15 s** por chamada (`AbortController`).
- Cada rota da API (BACK §13.3) tem **uma função tipada** em `api` (`api.createApplication`, `api.login`, `api.staffPlayers`, `api.registerResult`, `api.moveToDivision`, `api.retrySheet`…), com os tipos de `@shared/api-types`.
- **Erro** → `ApiError { status, code, message, fields?, requestId?, retryAfterSec? }`. Falha de rede → `code: "NETWORK"`, `status: 0`. Resposta de sucesso ilegível → `INTERNAL_ERROR`.
- **Mensagens** (`errors.ts → errorMessage`): `VALIDATION_FAILED`, `INVALID_CREDENTIALS`, `ACCOUNT_BLOCKED`, `RECRUITMENT_CLOSED`, `UID_TAKEN`, `STATE_CHANGED`, `CONFLICT` (mostra o motivo que o servidor mandou), `CAPACITY_EXCEEDED`, `RATE_LIMITED` ("Tente de novo em N minuto(s)", a partir de `Retry-After`), `FORBIDDEN`, `UNAUTHENTICATED`, `NOT_FOUND`; o resto vira "nada foi confirmado". Erros por campo (`fields`) vão **junto do campo** no formulário.
- **`401`:** só vira "sessão perdida" (`onSessionLost`) fora de `ignore401` (login, cadastro, logout, `GET /session`).
- **`GET /api/session`** (não `/me`) é a chamada de "quem sou eu": responde **200** também ao visitante (`me: null`), evitando uma linha vermelha de 401 no console a cada visita.
- **Console limpo:** `friendlyConsole` escreve **uma linha genérica** em português quando a API recusa algo (sem dados, código, endereço ou corpo). O aviso vermelho "Failed to load resource" de respostas 4xx/5xx é do próprio navegador e não pode ser escondido.

---

## 7. Autenticação no cliente

1. **A senha nunca sai do aparelho.** `ApplyForm` e `LoginForm` chamam `deriveKey(senha, uid)` (`shared/kdf.ts`, PBKDF2-SHA-256, 600.000 iterações, NFKC, sal `team7ds:v1:` + UID) e enviam só `key` (BACK §7). Se o navegador não tiver `crypto.subtle` (página sem HTTPS), `KdfUnsupportedError` mostra uma mensagem específica em vez de enviar algo inseguro.
2. **A sessão é um cookie `HttpOnly`** que o JavaScript **não vê**. O site descobre se há sessão perguntando `GET /api/session` (`useMe()`): `undefined` = carregando; `null` = visitante; objeto = sessão (`MeResponse`).
3. **Cadastro:** valida (Zod), deriva a chave, envia `POST /applications`; sucesso → `navigate("/painel", { state: { justApplied: true } })` (a confirmação aparece **uma vez** e é removida do histórico do navegador). `UID_TAKEN` → erro no campo UID. A **isca** (`website`) vai vazia, como campo escondido (`t7-honeypot`, `aria-hidden`, `tabIndex -1`).
4. **Login:** `POST /auth/login` → `navigate(safeFrom(from) ?? "/painel")`. `safeFrom` só aceita caminho interno (nunca endereço externo).
5. **Sair** (`useLogout`): `POST /auth/logout`; **mesmo com falha de rede** o cache é limpo e a tela volta ao login.
6. **Menu e telas** são montados por `me.permissions` e `me.subadminOf` (§3); o servidor reconfere tudo.
7. **Preferências locais:** `t7ds-theme` (`light` | `dark` | `system`) e `t7ds-motion` (`reduced`) — as **únicas** coisas guardadas no navegador; nunca dados pessoais.

---

## 8. Formulários e validação

- **React Hook Form + Zod resolver**, com os esquemas de `shared/schemas.ts`: `applicationFormSchema` (cadastro), `loginFormSchema`. O **corpo da API** é montado por `toApplicationApiBody` (deriva `commPlatform` dos blocos preenchidos, envia só o bloco usado, número do WhatsApp só com dígitos, senha **nunca**, `key` no lugar).
- **Validação cruzada:** nenhum contato → erro da seção (`CONTACTS_PATH = "contatos"`: "Preencha pelo menos um dos dois meios de contato."); bloco parcial → erro no campo; senhas diferentes → `passwordConfirm`.
- **Atributos de entrada** pensados para teclado de celular e gerenciadores de senha: UID `inputMode="numeric"` + `autoComplete="username"`; nome `name`; nick `nickname`; telefone `tel`; senhas `new-password`/`current-password`; Discord e WhatsApp `off`.
- **Limites** (`LIMITS`): ver BACK §10; o campo de texto aceita folga (`maxLength = limite + 20`) para o Zod explicar o excesso, em vez de cortar em silêncio.
- **Erros do servidor por campo:** `ApiError.fields` é mapeado para `setError(campo, { type: "server" })`.
- Telas de configuração (Fundador) montam o `PATCH` **só com os campos alterados** (`SaveBar` + comparação com o valor inicial).

---

## 9. Estilização e responsividade (resumo)

- **Tailwind 4** com tokens CSS (`tokens.css` → `@theme inline`), mais classes próprias `t7-*` em `globals.css` (botão, campo, cartão, tabela, menu, diálogo…). **Todo o detalhe — paleta, tipografia, espaços, sombras, estados, breakpoints, acessibilidade — está no DESIGN.**
- **Tema:** `data-theme` e a classe `dark` no `<html>`; `public/theme-init.js` aplica antes da primeira pintura (arquivo externo porque a CSP não permite script inline). `lib/theme.ts` guarda a preferência e acompanha o sistema no modo "Sistema".
- **Responsividade em código:** `useMediaQuery(query)` (sem `matchMedia`, vale `false`); `DataTable` troca tabela por cartões em 900 px; o cabeçalho troca menu por gaveta em `md` (`lg` nas áreas de gestão); o menu lateral só existe a partir de `lg`; o `body` corta overflow horizontal com `overflow-x: clip` (**nunca** `overflow` no `<html>`, que quebraria a trava de rolagem dos menus Radix).

---

## 10. Acessibilidade em código

- **Foco:** a cada troca de rota, foco no `h1` + anúncio `aria-live`; alvos de foco programático usam `tabIndex={-1}` e `data-focus-target`; depois de "Carregar mais", foco no primeiro item novo; `Esc` fecha diálogo e **devolve o foco**.
- **Semântica:** `main#conteudo`, `section aria-labelledby`, `h2.sr-only` onde o título é visual, tabelas com `caption` e `scope="col"`, regiões roláveis focáveis e nomeadas, `role="status"` (`aria-live="polite"`) para "Atualizado" e mudanças de página, `aria-busy` em botões carregando, `aria-invalid` + mensagem associada nos campos.
- **Links externos** em nova aba trazem o texto oculto "(abre em nova aba)" e `rel="noopener noreferrer"`.
- **Movimento:** animações vêm **ligadas** por padrão (escolha do projeto), mesmo com o sistema pedindo menos movimento; "Reduzir animações" (menu de tema) grava `t7ds-motion = reduced`, aplica `data-motion="reduced"` no `<html>` e desliga fundo, cursor tático, rolagem suave e transições de rota.
- **Texto em português do Brasil** (`<html lang="pt-BR">`), datas e telefones formatados em `lib/format.ts` (fuso `America/Sao_Paulo`).
- Detalhes visuais de contraste, alvos de toque e modos de alto contraste: DESIGN §8.

---

## 11. Efeitos e desempenho

- **Divisão de código:** cada tela é um pedaço próprio; `BackgroundFx` e `TacticalCursor` são `lazy` e só montam após a primeira pintura.
- **Movimento por JavaScript** (`motion`) é importado sob demanda (`import("motion")`) na troca de rota (`RouteTransition`): a página entra em **0,75 s** (sobe, desfoca e firma); entre `/recrutamento` e `/login` o cartão desliza de lado em **0,55 s**. Não há animação de saída, e o `transform`/`filter` são removidos ao terminar (não deixam bloco de contenção que atrapalharia menus e diálogos fixos).
- **Fundo animado** (`BackgroundFx` → `lib/fx/flowField.ts`, canvas 2D escrito à mão, sem biblioteca): traços finos num campo de fluxo suave, em 3 planos de profundidade. Com **mouse**, derivam para cima e reagem ao ponteiro (vórtice em volta de um anel, arrasto pelo movimento e explosão no clique); **sem mouse** (celular/tablet), seguem correntes paralelas da esquerda para a direita e o ponteiro não interage. Níveis de qualidade: **44 traços a 30 fps**, **76 a 60 fps** e **110 a 60 fps** (inicial por largura da janela: ≥ 1280 px alto, ≥ 768 px médio, abaixo disso baixo); quadros lentos descem um nível e, no baixo, entram num **modo econômico** (24 traços, 20 fps) antes de congelar. Nas áreas da equipe fica no nível baixo e com metade da opacidade. Em "Reduzir animações" desenha **um único quadro** estático.
- **Rolagem das seções da Home:** `scrollToId` anima a descida até a seção e move o foco ao título; as âncoras usam só `scroll-margin-top` (`.t7-section-anchor`) — não há `scroll-snap`, porque o encaixe do navegador puxava a rolagem no fim da animação.
- **Rolagem suave** escrita à mão (`smoothScroll.ts`): `scrollToId` para os botões da Home e `installSmoothWheel` (roda do mouse com inércia, só com mouse e sem movimento reduzido; listas roláveis e diálogos ficam nativos). Não há `scroll-snap`.
- **Fontes** servidas pelo próprio site (só subconjuntos `latin` e `latin-ext`, `font-display: swap`); cache imutável de `/assets/*` (`_headers`).
- **Zod em modo `jitless`** (`lib/zodConfig.ts`, **primeiro** import de `main.tsx`): sem `eval`, compatível com a CSP.

---

## 12. Erros de tela

- **`ErrorBoundary`** (`components/common/ErrorBoundary.tsx`) envolve **todas** as rotas (`app/routes.tsx`, com `resetKey` = caminho atual): captura erros de renderização — inclusive falha ao baixar uma tela sob demanda — e mostra a **`ErrorPage`** em vez de uma página em branco. Sair da tela com erro (qualquer navegação) limpa o erro.
- **`ErrorPage`** (`pages/ErrorPage.tsx`) não é carregada sob demanda: se o download de um pedaço do site falhou, ela precisa estar à mão. Não mostra mensagem nem pilha; só orienta. Dois casos: **erro inesperado** ("Algo deu errado") e **site atualizado** ("O site foi atualizado", quando o erro é de módulo ou pedaço que não carrega, normalmente porque saiu uma versão nova com a aba aberta; `isChunkError`). O `<title>` acompanha, o foco vai ao `h1` e há dois botões: **Recarregar a página** e **Ir para o início** (link comum, que recarrega tudo).
- No console, só o **tipo** do erro é registrado (`{ ui: "render-error", type }`), nunca a mensagem ou a pilha, que poderiam conter dados da tela.
- Erros **da API** não passam por aqui: viram `ApiError` e são mostrados junto do campo, em `ErrorState` ("Tentar de novo") ou em aviso (§6).

---

## 13. Vocabulário compartilhado com o back-end

| Termo | Origem (BACK) | Onde aparece no site |
| :-- | :-- | :-- |
| `MeResponse` (`me`) — `permissions`, `subadminOf`, `evaluation`, `integrationLinks`, `division`, `notificationsUnread`, `unseenNotices`, `discord…` | BACK §13.3, `shared/api-types.ts` | `useMe()`; tudo que é pessoal vem daqui |
| Códigos de estado (`PENDING`, `QUEUED`, `ASSIGNED`, `ACTIVE`, `BANNED`…) | BACK §6.1 | `StatusBadge` → `lib/labels.ts` |
| Códigos de erro e `fields` | BACK §13.2 | `lib/errors.ts` |
| Nomes de permissão | BACK §8.3 | `lib/permissions.ts`, rótulos em `lib/permissionLabels.ts` |
| Tipos e escopos de evento | BACK §6.6 | linha do tempo (`Timeline`) e Histórico (`EventItem`) |
| `Page<T> { items, nextCursor }` | BACK §13.1 | `useInfiniteQuery` + `DataTable` |
| Código público `7DS-C0001` | BACK §4 | busca de inscrições (`parsePlayerCode`), cabeçalhos de tela |
| Limites (`LIMITS`) | BACK §10 | validações de formulário |
| Cookie de sessão | BACK §7.1 | **não acessível**; use `GET /api/session` |
| Textos do clã | `README.md` | `src/content/clan.ts` (copiar à mão) |

---

## 14. SEO e prévias de links

**Expectativa.** Ninguém garante posição no Google: o que o projeto faz é deixar o site **fácil de encontrar e entender** e dar motivo para outros sites apontarem para ele. O endereço `team7ds.pages.dev` é um **subdomínio compartilhado** (funciona e pode ser indexado, mas não é do clã e tem pouca autoridade inicial). Pesquisar o **nome exato** ("7DS E-SPORTS Blood Strike") tende a funcionar primeiro; termos genéricos ("clã Blood Strike") são muito disputados. A indexação leva de dias a semanas, e o recrutamento passa muito mais por **TikTok e Discord** do que por busca.

### 14.1 O que o código faz

- **`INDEXABLE`** (`src/content/site.ts`): as únicas rotas que entram nos buscadores: `/`, `/recrutamento`, `/privacidade`, `/termos` e `/contato`, cada uma com descrição própria de 50 a 160 caracteres.
- **`useSeo()`** (`lib/seo.ts`, ligado uma vez no `AppFrame`) chama `applySeo(pathname)` a cada troca de rota. O caminho é normalizado (sem barra final, `?` nem âncora). **Página indexável:** `robots: index, follow`, descrição própria (em `description`, `og:description` e `twitter:description`), `<link rel="canonical">` e `og:url` = `SITE_URL` + caminho. **Qualquer outra** (login, painel, gestão, página inexistente): `noindex, nofollow`, descrição padrão e sem canônico.
- **Título:** `7DS E-SPORTS — <Página>` por `usePageTitle` (a marca vem primeiro); antes de o JavaScript rodar vale o `<title>` do `index.html`, "7DS E-SPORTS — Clã brasileiro de Blood Strike".
- **`index.html`:** `description`; Open Graph (`og:site_name`, `og:locale = pt_BR`, título, descrição, `og:image` com **endereço absoluto** `https://team7ds.pages.dev/og-image.jpg`, tipo `image/jpeg`, 1200 × 630 e texto alternativo); Twitter Card `summary_large_image` equivalente; `<link rel="icon" type="image/x-icon" sizes="any">`, `<link rel="manifest" href="/manifest.webmanifest">` e `<link rel="apple-touch-icon">` (o `favicon.ico` **não** serve como imagem de prévia); `canonical` da home; e **JSON-LD** `Organization` (nome, nome alternativo "TEAM 7DS", endereço, descrição e `sameAs` com o TikTok do clã).

| Arquivo | Papel |
| :-- | :-- |
| `public/robots.txt` | libera o site, bloqueia só `/api/` e aponta o `sitemap.xml` |
| `public/sitemap.xml` | lista as 5 páginas indexáveis, cada uma com `lastmod` |
| `public/og-image.jpg` | JPEG 1200 × 630 (fundo escuro com grade, "[7DS] E-SPORTS" em vermelho, "Seven Deadly Sins · Blood Strike · Clã Brasil" e o lema) usado nas prévias do WhatsApp, Discord, Facebook e X |
| `public/_headers` | `X-Robots-Tag: noindex, nofollow` em `/login`, `/painel`, `/painel/*`, `/gestao` e `/gestao/*` |
| `scripts/set-site-url.mjs` | troca o endereço do site em todos os arquivos que o repetem (§14.6) |

As áreas privadas **não** são bloqueadas no `robots.txt` de propósito: bloqueadas, o buscador não leria o `noindex` (e o `robots.txt` é público, anunciaria o caminho). O sitemap, o `robots.txt`, o `index.html`, o `_headers` e o `site.ts` são conferidos por um teste automático, que falha se divergirem.

**Limite de um aplicativo de página única.** O **Google executa JavaScript** e lê título e descrição de cada rota; os robôs de **prévia** (WhatsApp, Discord, X) **não** executam e leem só o `index.html`, então a prévia de **qualquer** link do site mostra título, descrição e imagem da home. Mudar isso exigiria renderização no servidor ou páginas pré-geradas (mudança grande; só vale se a busca virar prioridade). O `X-Robots-Tag` das rotas do app depende de o Pages aplicar o `_headers` a elas; se faltar, o `meta robots` do site cobre.

**Criar uma página pública nova:** adicione-a em `INDEXABLE` **e** em `public/sitemap.xml` (com `lastmod`); o conteúdo precisa ser útil e único (por exemplo, "Como funciona o teste de avaliação"), nunca copiado de outro site.

### 14.2 Depois da publicação: buscadores

1. **Google Search Console** (grátis; o mais importante): *Adicionar propriedade → "Prefixo do URL"* com `https://team7ds.pages.dev/` (não existe propriedade de "domínio" para `pages.dev`). Verificação por **Tag HTML**: o Google dá uma linha `<meta name="google-site-verification" content="…">`; cole-a no `<head>` do `index.html` (**a do clã já está lá**, logo antes de `meta author`; só troque se o Google der outra), rode `npm run deploy:site` e clique em **Verificar**. Em *Sitemaps*, envie `sitemap.xml` (esperado: "Êxito", 5 páginas). Em *Inspeção de URL*, teste `https://team7ds.pages.dev/` com **Testar URL ativa → Solicitar indexação**, e repita para `/recrutamento` e `/contato`. Depois de alguns dias, veja *Páginas* e *Desempenho*; `/login`, `/painel` e `/gestao` aparecerem como "Excluída por noindex" **está correto**.
2. **Bing Webmaster Tools** (grátis, alimenta também o DuckDuckGo): *Importar do Google Search Console* (mais rápido) ou verificar por meta tag, e enviar o mesmo `sitemap.xml`.
3. **Conferir como aparece:** *Inspeção de URL → Ver página testada* mostra o que o Google renderizou (título, texto, `noindex` onde esperado); cole o endereço no WhatsApp ou no Discord para ver a prévia (imagem antiga é cache; Discord e Facebook têm depurador próprio); o teste de resultados enriquecidos (`search.google.com/test/rich-results`) valida o JSON-LD da home.

### 14.3 Conteúdo e links

- Escreva para **pessoas** que procuram um clã (quem somos, requisitos, plataformas, como é o teste, como entrar) e mantenha o texto **atual** (regras, vagas abertas). Use as palavras que o jogador pesquisa ("clã de Blood Strike", "recrutamento", "casual", "competitivo") sem repetição forçada; já estão nos títulos e descrições. Imagens do clã levam **texto alternativo** descritivo.
- Para um site novo, o que mais pesa são **links que apontam para ele**. Ponha o endereço exato `https://team7ds.pages.dev/` na bio do TikTok (`@team7ds.bs`), no servidor do Discord (boas-vindas, regras, descrição), nos grupos e comunidades de WhatsApp, na descrição de vídeos e posts de recrutamento e em perfis de jogadores e parceiros que topem divulgar.
- O **site provisório antigo** (`team7ds.rf.gd`) não deve ser apagado: deixe no ar com um aviso e um link para o novo (o "Mudança de endereço" do Google não funciona em subdomínios gratuitos).
- **Evite** pacote de links, troca de links em massa, texto escondido e palavras-chave repetidas: o Google pune e não ajuda.

### 14.4 Velocidade e acessibilidade

O build já usa carregamento sob demanda (rotas `lazy`), fontes locais, cache longo em `/assets/*` e CSP sem terceiros. Meça a home em `pagespeed.web.dev` (metas: **LCP**, **CLS** e **INP** bons); o custo mais provável é a animação de fundo, e o botão "Reduzir animações" já existe. Mantenha `lang="pt-BR"`, um `h1` por página e links com texto claro ("Política de Privacidade", nunca "clique aqui").

### 14.5 O que não fazer

Não colocar páginas privadas no sitemap nem "liberar" `/gestao` para indexação; não bloquear `/login` ou `/gestao` no `robots.txt` achando que isso as esconde (só o `noindex` esconde); não pôr dados de jogadores em páginas públicas (nem lista de membros com nome ou idade); não mudar o endereço do site com frequência (cada mudança reinicia a indexação).

### 14.6 Domínio próprio e troca de endereço

Um domínio próprio (por exemplo `.com.br`, comprado em registro como o registro.br; o preço muda, consulte o atual) dá endereço permanente, e-mail com o domínio do clã, regras de segurança (WAF) e mais confiança. Fluxo: registrar → *Cloudflare → Workers & Pages → team7ds → Custom domains → adicionar* → `node scripts/set-site-url.mjs https://seudominio.com.br` (lê o endereço atual de `site.ts` e troca em `site.ts`, `index.html`, `robots.txt`, `sitemap.xml` e no exemplo do bot; aceita só `https://` sem caminho) → `npm run test:all` e `npm run deploy:site` → atualizar o `API_URL` do bot → cadastrar o domínio novo no Search Console e reenviar o sitemap. Mantenha o `pages.dev` no ar; redirecioná-lo para o domínio novo depende de a Cloudflare permitir.

### 14.7 Rotina

| Quando | O quê |
| :-- | :-- |
| Logo após a publicação | 14.2 completo (Search Console, Bing, inspeção das 3 páginas principais) |
| A cada 2 semanas (no início) | ver *Páginas* e *Desempenho* no Search Console |
| Sempre que mudar regras ou vagas | atualizar o texto da home e o `lastmod` do `sitemap.xml` |
| Sempre que criar página pública | `INDEXABLE` + `sitemap.xml` + `npm run test:all` |
| Todo mês | PageSpeed da home; conferir que `/login` e `/gestao` continuam fora dos resultados |

---

## 15. Contatos, notificações no aparelho e instalação (PWA)

Três cartões do **Perfil** (`/painel/perfil`) e uma tela de gestão cuidam disso. Todos seguem as regras gerais: nada aparece como "feito" antes da resposta da API (§5) e o erro da API aparece junto da ação (§6).

### 15.1 Contatos (`features/account/Contacts.tsx`)

- Lista os contatos da própria pessoa (`me.contacts.discord` e `me.contacts.whatsapp`, nunca de terceiros); o que falta aparece como "Não informado".
- Quem **ainda não é membro** vê o aviso de que poderá incluir o outro contato depois de aprovado; **membro** (ativo ou inativo) que só tem um canal vê o botão **Adicionar Discord** (ou **Adicionar WhatsApp**) para incluir o outro: dois campos do bloco novo (Discord: nome de exibição e usuário; WhatsApp: nome e número com DDD) e **"Sua senha"**. Salvar chama `POST /me/contact` (`useAddContact`, que invalida `keys.me` e `keys.meEvents`); senha errada mostra "Senha incorreta." e o limite de tentativas vem como `RATE_LIMITED`.
- Um contato **já informado não se troca aqui**: o cartão manda avisar a administração. O vínculo do Discord (`DiscordLink`) só é desenhado quando há Discord informado.
- **Troca de Discord pela equipe:** em *Gestão › Membros*, a ação **Trocar Discord** abre um `ConfirmDialog` com dois campos (nome de exibição e usuário) e chama `PUT /manage/members/:id/discord` (`useChangeMemberDiscord`); fica disponível a quem tem `manageMemberFlags` (Administrador, e só o Fundador para outro Administrador) ou, na própria divisão, `manageDivisionMemberFlags` (Subadmin). Depois a pessoa gera um novo código no Perfil.

### 15.2 Notificações no aparelho (`features/account/PushSettings.tsx`, `lib/push.ts`)

- O cartão consulta `GET /push/config` (com o `endpoint` do aparelho, para saber se já está inscrito). Se o servidor **não tem as chaves** (`enabled: false`), o cartão **não é desenhado**.
- Sem suporte do navegador (`pushSupported()` falso) mostra um aviso; **no iPhone**, enquanto o site não estiver instalado na tela inicial (`isIos()` e não `isStandalone()`), explica como instalar (Compartilhar › Adicionar à Tela de Início, iOS 16.4 ou mais novo).
- Com suporte: selo "Ativadas / Desativadas neste aparelho" e botão **Ativar notificações** (ou **Desativar**). Ativar pede a permissão do navegador, **registra o service worker** (`/sw.js`, escopo `/`), cria a inscrição com a chave pública VAPID e a envia em `POST /push/subscribe`; permissão negada mostra o motivo e como liberar; desativar chama `POST /push/unsubscribe` e cancela a inscrição local.
- A inscrição vale **por aparelho** e fica ligada à conta que a criou; o mesmo navegador numa conta nova passa a pertencer à nova.

### 15.3 Service worker e manifesto

- **`public/sw.js`** só trata dois eventos: `push` (monta a notificação com título "7DS E-SPORTS", texto genérico, ícone e *tag*; aceita como destino apenas caminhos internos do site, com padrão `/painel` quando inválido) e `notificationclick` (foca a janela aberta e navega até o destino, ou abre uma nova). **Não guarda páginas nem dados** (nenhum cache). É servido com `Cache-Control: no-cache`.
- **`manifest.webmanifest`:** nome "7DS E-SPORTS", nome curto "7DS", `display: standalone`, início em `/painel`, escopo `/`, cores `#060606` e ícones de 192 e 512 px; `apple-touch-icon.png` serve ao iPhone. Isso torna o site **instalável**.
- **Texto da notificação:** sempre genérico ("Você tem um aviso novo. Toque para abrir."); detalhes só no site, depois do login. Destinos: `/gestao/notificacoes` para a equipe e `/painel` para o jogador.
- A **CSP** não precisa de exceção: o service worker é do próprio domínio e o navegador não faz chamada a terceiros.
