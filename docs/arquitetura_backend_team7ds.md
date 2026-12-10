# 7DS E-SPORTS — Arquitetura do Back-end

> **Papel deste documento:** explicar **como a API, o banco, as integrações e as tarefas agendadas funcionam por dentro**: pastas, regras de negócio, fluxos críticos, persistência, segurança, autenticação, autorização e catálogo da API. O **que** o produto faz está em `especificacao_funcional_team7ds.md` (citado como ESPEC); as tecnologias, em `stack_tecnologica_team7ds.md` (STACK); o consumo da API no navegador, em `arquitetura_frontend_team7ds.md` (FRONT).
>
> **Referências no código:** caminhos relativos à raiz do projeto. Tudo que aparece em `código` existe no projeto.

---

## 1. Visão geral e princípios

- **Uma API REST em JSON**, em `/api/*`, construída com **Hono** sobre o runtime Workers, com **D1** (SQLite) como única fonte de verdade.
- **Contrato compartilhado** (`shared/`): constantes, esquemas Zod, tipos de resposta, KDF e rótulos de evento são **os mesmos** no servidor e no site (FRONT §13).
- **Regras no servidor, sempre.** O navegador só esconde o que não pode usar; quem decide é o servidor (autorização por requisição, escopo aplicado **no SQL**).
- **Atomicidade e corrida:** toda mudança de estado é **um lote D1** que começa por uma **guarda** (§5). Se outra requisição chegou antes, a guarda falha e a API responde `STATE_CHANGED`.
- **Integrações por fila (outbox):** a API **nunca espera** o Discord nem o Google. Ela grava a tarefa **no mesmo lote** da ação e outro processo a consome (§12).
- **Idempotência e recuperação:** os crons refazem o que uma execução interrompida deixou (§14).
- **Pouca superfície, poucos segredos:** o servidor nunca vê a senha; cada rota declara seu nível de acesso; nada de texto de banco ou de pilha de erro chega ao cliente.

---

## 2. Organização das pastas

```
worker/
  index.ts              entrada de DESENVOLVIMENTO/TESTE (fetch + scheduled no mesmo Worker)
  pages-entry.ts        entrada de PRODUÇÃO do site+API (Pages): só /api/*
  cron-entry.ts         entrada de PRODUÇÃO dos crons (Worker team7ds-cron)
  handlers.ts           handleFetch / handleScheduled (a lógica das três entradas)
  app.ts                monta o Hono: middlewares + módulos, sob /api
  config.ts             CONFIG: sessões, login, cadastro, outbox, planilha, limpeza, cookie
  crons.ts              textos dos 3 gatilhos (iguais aos de wrangler.jsonc; conferido por teste)
  env.ts                Bindings (DB, PEPPER, SHEETS_*, BOT_API_KEY, VAPID_* opcionais), AuthContext, Variables
  middleware/           request (id + log), origin (CSRF), session, permit, errors
  lib/                  access, permissions (motor puro), crypto, throttle, rate-limit, ip, body, http,
                        http-error, events, view, time, backoff, webpush (Web Push só com WebCrypto)
  db/                   schema.ts (Drizzle), client.ts, raw.ts (lotes+guarda), sqlf.ts, errors.ts
  modules/              um diretório por assunto (routes → service → rules)
    account/            cadastro, login, logout, sessão, /me, eventos do jogador, plataforma, "já entrei"
    recruitment/        decidir cadastro, abrir/pausar recrutamento
    evaluation/         fila, vagas (fill), resultado, nova tentativa, liberar vaga
    divisions/          divisões, alocação, espera, liderança, mover, desativar
    members/            situação, marcações, integração, cargo Admin, banimento, transferência
    permissions/        padrões, exceções e grants (só Fundador)
    settings/           configurações, vagas, campos visíveis (só Fundador)
    staff/              resumo, listas, detalhe, avaliações, histórico
    notifications/ avisos acionáveis e destinatários
  push/ configuração do push, inscrição e remoção de aparelhos
    history/            rotas da integração (planilha/Discord) e desvincular pelo Fundador
    discord/            fila do Discord, cargos desejados, vínculo, eventos do bot, estado
  integrations/         bot.ts (rotas do bot), sheets.ts (montadores e envio), sheet-status.ts
  jobs/ reconcile, outbox (planilha), push (notificações no aparelho), cleanup
  test/                 testes no runtime Workers (workerd + D1)
  test-node/            testes em Node (SQLite real + shim do D1)
shared/                 constants, schemas, api-types, kdf, code, event-labels (+ testes)
migrations/             0000_init · 0001_integrity · 0002_roles_divisions_discord_notifications · 0003_events_type_idx · 0004_discord_division_structure · 0005_push
bot/                    bot do Discord (pacote próprio, §12.2)
sheets/                 Code.gs, appsscript.json, fake-google.ts (§12.1)
scripts/                verificação, migrações, deploy, simulações
```

**Padrão de módulo:** `routes.ts` (HTTP: declara `permit(...)`, lê e valida corpo/consulta, chama o serviço) → `service.ts` (regras e SQL) → `rules.ts` (funções **puras**, testáveis sem banco: `evaluation/rules`, `divisions/rules`, `notifications/rules`, `discord/roles`, `lib/permissions`).

---

## 3. Caminho de uma requisição

Ordem fixa dos middlewares em `worker/app.ts` (todas as rotas ficam sob `/api`):

| # | Middleware | O que faz |
| :-- | :-- | :-- |
| 1 | `requestContext` | gera `requestId` (UUID), mede o tempo e escreve **uma linha JSON** de log: método, caminho (≤ 200), status, ms, `playerId`, código de erro — **sem** consulta, corpo, cookie ou segredo |
| 2 | `apiHeaders` | `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Cross-Origin-Resource-Policy: same-origin` |
| 3 | `originCheck` | **CSRF**: em POST/PUT/PATCH/DELETE o `Origin` precisa ser o do próprio site; sem `Origin`, exige `Sec-Fetch-Site: same-origin`; `/api/bot/*` é isento (usa chave) |
| 4 | `sessionLoader` | lê o cookie, acha a sessão (por hash), aplica prazos, bloqueia banidos, calcula o acesso efetivo (§8) e preenche `auth` |
| 5 | `permit(nível, requisito)` | por rota: `public`, `session`, `staff`, `founder` ou `bot` |
| 6 | rota | `readBody`/`readQuery`/`readId` (Zod) → serviço → `c.json(...)` |

Erros: qualquer exceção passa por `onError`, que devolve **sempre** `{ "error": { "code", "message", "fields?", "requestId" } }` (§13.2). Exceção que não é `ApiError` vira `INTERNAL_ERROR` e só o **nome** do erro vai para o log. Rota inexistente: `NOT_FOUND` 404.

**Leitura do corpo** (`lib/http.ts`, `lib/body.ts`): exige `application/json`; limite de **16 KB**; leitura em pedaços com **prazo de 10 s** (corpo lento é cortado); precisa ser um objeto; esquemas `.strict()` **recusam campo desconhecido**.

---

## 4. Banco de dados (Cloudflare D1 / SQLite)

Datas são **inteiros em milissegundos UTC**. Valores enumerados são `TEXT` com `CHECK`. O código público (`7DS-C0001`) **não é coluna**: é `7DS-C` + id com 4+ dígitos (`shared/code.ts`).

### 4.1 Tabelas

| Tabela | Conteúdo |
| :-- | :-- |
| `players` | uma linha por conta: `uid` (único), `nick`, `name`, `age`, plataformas, contatos, `auth_salt`/`auth_hash`, `role` (`PLAYER`/`ADMIN`), `is_founder`, `application_status`, `member_status`, `integration_status`, `division_id`, 4 marcações (`in_game_clan`, `whatsapp_joined`, `discord_joined`, `game_tag_applied`), vínculo (`discord_user_id`, `discord_linked_at`, `discord_sync_status`, `discord_synced_at`), `notices_seen_at` |
| `divisions` | nome (único sem diferenciar caixa), `capacity` 1–100, `active`, `auto_allocation_enabled/order`, estado da revisão de liderança |
| `slots` | as **10 vagas fixas** (`WHATSAPP`/`DISCORD` × posição 1–5): nome, `invite_url`, ordem, `enabled`, `state` |
| `attempts` | tentativas de avaliação: `number`, `platform`, `state`, `slot_id`, marcas de tempo, `was_server_member_before` |
| `settings` | **linha única** (`id = 1`): recrutamento, interruptores, links oficiais, colunas `welcome_*` (presentes na tabela, sem uso pelo sistema), campos visíveis (JSON), `sheet_last_ok_at` |
| `events` | histórico imutável (`type`, `scope`, `actor_id`, `player_id`, `subject_code`, `player_visible`, `detail`, `note`, `division_id`) |
| `outbox` | fila da planilha (`ROW`, `DIVISION`, `EVENT`) |
| `discord_outbox` | fila do Discord (`kind`, `payload`, lease, tentativas, `sequence_key`) |
| `bot_heartbeat` | linha única com o último sinal do bot |
| `sessions` | sessões (`id_hash` = SHA-256 do token) |
| `throttle` | contadores de tentativa (login, cadastro, código de vínculo) |
| `guard` | tabela **sempre vazia** usada como guarda atômica (§5) |
| `admin_permission_defaults` / `admin_permission_overrides` | padrão global e exceções (`ALLOW`/`DENY`) dos Administradores |
| `division_subadmins` / `division_subadmin_permission_grants` | designações e permissões por divisão |
| `discord_link_codes` | códigos de vínculo (só o **hash**) |
| `division_waitlist` / `division_allocation_state` | espera por divisão (FIFO) e cursor do rodízio |
| `ban_requests` | pedidos de banimento |
| `notifications` / `notification_recipients` | avisos e quem os recebe (lido, resolvido, anotação) |

### 4.2 Integridade no próprio banco (gatilhos e índices)

O banco **recusa** o que as regras proíbem, mesmo que o código erre:

- **Um Fundador só** (índice único parcial) e Fundador **sempre `ADMIN`**; gatilhos impedem mudar `is_founder` ou o `member_status` do Fundador.
- **Uma tentativa ativa por jogador** e **uma pessoa por vaga** (índices únicos parciais).
- **Capacidade da divisão:** gatilhos impedem estourar a capacidade, entrar em divisão **inativa**, ter divisão sem ser membro (`ACTIVE`/`INACTIVE`) e reduzir a capacidade abaixo dos integrantes.
- **No máximo 2 Subadmins ativos por divisão**; banida não pode ser designada; sair da designação **limpa os grants**; trocar `role` revoga exceções; só Administrador comum tem exceção de permissão.
- **Histórico imutável:** `events` não aceita `DELETE` nem `UPDATE` (exceto anular `player_id`/`actor_id` quando a conta é excluída).
- **Pedidos de banimento:** decididos viram imutáveis; **ninguém decide o próprio** (exceto o Fundador).
- **Um Discord por conta** (índice único parcial); desvincular limpa o estado de sincronização.
- **Filas:** só **um** item `PENDING` por `dedupe_key` (outbox, notificações).
- **Gatilhos de outbox da planilha:** inserir/alterar jogador, tentativa, divisão, designação, espera ou vaga enfileira o item **sem duplicar** enquanto houver um pendente; todo evento (exceto `SHEET_*`) vira item `EVENT`.

### 4.3 Migrações e sementes

| Arquivo | O que faz |
| :-- | :-- |
| `0000_init.sql` | tabelas do primeiro modelo |
| `0001_integrity.sql` | guarda, capacidade, histórico imutável, outbox e **sementes**: as 10 vagas (sem link, ligadas) e a linha de `settings` (recrutamento **fechado**, links oficiais do README) |
| `0002_roles_divisions_discord_notifications.sql` | reconstrói `players` (papéis, Fundador único, marcações, vínculo), cria permissões, subadmins, vínculo Discord, espera por divisão, banimento, notificações, fila Discord, heartbeat, gatilhos e a outbox da planilha. Faz backup dos filhos de `players` antes de recriar (o D1 aplica chaves estrangeiras). **Não** popula permissões: tudo nasce desligado |
| `0003_events_type_idx.sql` | índice por tipo/divisão/data (revisão de liderança e contagem de entradas) |
| `0004_discord_division_structure.sql` | recria `discord_outbox` com `DIVISION_CREATE` e `DIVISION_DELETE` no CHECK (o SQLite não altera CHECK; nenhuma tabela aponta para ela) e cria `discord_divisions` (IDs de categoria, canais e cargos criados pelo bot para cada divisão, sem chave estrangeira) |
| `0005_push.sql` | cria `push_subscriptions` (um aparelho por linha; `endpoint` único e com até 600 caracteres) e `push_state` (linha única com os cursores do envio, iniciados no máximo atual: só o que surgir depois gera push) |

Aplicar: `npm run db:migrate:local` / `db:migrate:remote`. Verificar do zero e sobre dados antigos: `node scripts/check-migrations.mjs`.

### 4.4 Convenções

- Consultas de negócio usam **SQL parametrizado** via `sqlf` (template que separa texto e parâmetros; `inList` para `IN`); **nunca** concatenação. Curingas de `LIKE` são escapados (`likePattern`).
- O Drizzle descreve o esquema (`worker/db/schema.ts`, `drizzle.config.ts`) e gera migrações; consultas que o Drizzle atrapalharia usam `queryAll`/`queryFirst`/`queryMany`.
- O D1 aceita no máximo **100 parâmetros** por consulta: por isso `LIMITS.moveMax = 80`.

---

## 5. Persistência: lote atômico com guarda

Toda ação que muda estado monta uma **lista de instruções** e a executa com `runBatch` (um `D1.batch`, tudo-ou-nada):

1. **Guarda:** `guardStmt(condição)` insere em `guard` `CASE WHEN condição THEN 1 ELSE 0 END`. A tabela tem `CHECK (ok = 1)`; se a pré-condição for falsa, o lote **inteiro** é desfeito e `mapDbError` traduz para `STATE_CHANGED`.
2. **Mudanças** (`UPDATE`/`INSERT`).
3. **Evento** no histórico (`eventFor`/`systemEvent`) — no mesmo lote.
4. **Aviso** (`notifyStmts`) e **tarefas** para a planilha/Discord — no mesmo lote.

Consequências: não existe "mudou mas não registrou"; duas pessoas decidindo o mesmo cadastro → uma vence e a outra recebe `STATE_CHANGED`; rodízio de divisão usa o **cursor** como parte da guarda e, em corrida, **relê e recalcula** (até 3–4 rodadas).

`mapDbError` converte erros do banco em códigos da API **sem nunca devolver texto do banco** (ex.: `UNIQUE players.uid` → `UID_TAKEN`; `DIVISION_FULL` → `CAPACITY_EXCEEDED`; guarda → `STATE_CHANGED`; demais → `INTERNAL_ERROR`).

---

## 6. Regras de negócio

### 6.1 Estados (nunca misturar)

| Eixo | Valores | Observação |
| :-- | :-- | :-- |
| `application_status` | `PENDING` · `APPROVED` · `REJECTED` | aprovar **só libera** a avaliação |
| `attempts.state` | `CHOOSE_PLATFORM` · `QUEUED` · `ASSIGNED` · `APPROVED` · `REJECTED` · `ABSENT` | ativas: as três primeiras |
| `member_status` | `NOT_MEMBER` · `ACTIVE` · `INACTIVE` · `BANNED` | `BANNED` só pela revisão de um pedido |
| `integration_status` | `NOT_APPLICABLE` · `PENDING` · `CONFIRMED` | vira `PENDING` ao virar membro (ou ao entrar em espera) |
| `slots.state` | `AVAILABLE` · `OCCUPIED` · `WAITING_RELEASE` | + `enabled` |
| `role` | `PLAYER` · `ADMIN` (+ `is_founder`) | **Subadmin não é role**: é designação por divisão |
| flags | `inGameClan` · `whatsappJoined` · `discordJoined` · `gameTagApplied` | só manuais |

Funções puras `effectiveRole`/`effectiveFounder` (`lib/permissions.ts`): o cargo só vale com `member_status = ACTIVE`.

### 6.2 Cadastro e tentativas

- `createApplication`: exige `recruitment_open = 1` (e repete isso **dentro do lote**, como guarda). Cria jogador, **sessão**, evento `APPLICATION_RECEIVED`, aviso à equipe e tarefa `REGISTRATION_NOTICE` — **tudo num lote**.
- Aprovar (`decideApplication`): cria `attempts` nº 1 com `initialAttempt(comm)`: `WHATSAPP` → `QUEUED` em WhatsApp; `DISCORD` → `QUEUED` em Discord; `BOTH` → `CHOOSE_PLATFORM`. Depois roda `fillSlots`.
- Reprovar/Reabrir: só `PENDING→REJECTED` e `REJECTED→PENDING`, sempre com o jogador ainda `NOT_MEMBER`.
- `authorizeAttempt`: só se a última tentativa for `REJECTED`/`ABSENT`, sem tentativa ativa, `APPROVED` e `NOT_MEMBER`; cria `number + 1`.

### 6.3 Fila e vagas (`evaluation/fill.ts`)

- Fila por plataforma: ordem `queued_at, id`.
- `nextPair`: a plataforma precisa estar **ligada** em `settings`; pega a **cabeça da fila** e a **primeira vaga** `enabled`, `AVAILABLE`, **com link**, por `sort_order`.
- `assign`: lote com guarda (a tentativa ainda é a cabeça, a vaga ainda serve, a plataforma segue ligada) → vaga `OCCUPIED`, tentativa `ASSIGNED`, evento `SLOT_ASSIGNED`, aviso `EVALUATION_AWAITING_RESULT`.
- `fillSlots(plataforma)`: repete até `SLOTS_PER_PLATFORM` (5) rodadas, até 3 retentativas por par em `STATE_CHANGED`. É chamado ao fim de toda ação que pode liberar um par e **a cada 5 min no cron**.
- `releaseSlot`: `WAITING_RELEASE → AVAILABLE`, evento `SLOT_RELEASED` **sem** vínculo com o jogador, e `fillSlots`.

### 6.4 Resultado e alocação (`evaluation/service.ts`)

`registerResult` (só em tentativa `ASSIGNED`): atualiza a tentativa, põe a vaga em `WAITING_RELEASE`, grava os eventos, resolve o aviso da avaliação e cria o `SLOT_WAITING_RELEASE`. Se `APPROVED`: `pickDivision` escolhe a divisão **dentro do mesmo lote** (guarda: pessoa ainda `NOT_MEMBER`; cursor e elegibilidade inalterados). **Com divisão:** vira `ACTIVE`, `member_since`, `integration_status = PENDING`, `division_id`, evento `MEMBER_CREATED` + `DIVISION_ALLOCATED`, atualiza o cursor, enfileira `RECONCILE_MEMBER`. **Sem divisão:** continua `NOT_MEMBER`, `integration_status = PENDING`, entra em `division_waitlist` (`NEW_APPROVAL`) e gera o aviso `APPROVED_WITHOUT_DIVISION`. Em corrida (`STATE_CHANGED`) relê e recalcula (até 4 rodadas). Se `REJECTED`/`ABSENT` **pelo Discord**, enfileira a limpeza do recrutamento (§12.2). Ao fim, `checkLeadershipReview`.

### 6.5 Divisões (`divisions/rules.ts`, `divisions/service.ts`)

- **Elegível:** `active` **e** `autoAllocation` **e** `occupied < capacity` (`occupied` = ACTIVE + INACTIVE).
- **Escolha:** menor `occupied`; empate → **rodízio**: primeira, na ordem estável (`auto_allocation_order`, depois `id`), **depois** da última que recebeu alguém (`division_allocation_state`); sem "depois", volta ao começo.
- **Redistribuição** (`planRedistribution`): simula pessoa a pessoa; só existe plano se **todas** couberem (tudo-ou-nada).
- **Fila de espera** (`processWaitlist`, máx. 20 por chamada, 4 no cron): FIFO por criação; cada pessoa é um lote com guarda; roda ao liberar espaço (mover, banir, ajustar capacidade, ativar divisão, ligar a automação) e no cron.
- **Revisão de liderança:** `DIVISION_RULES = { maxLeaders: 2, leadershipReviewEntries: 15, leadershipReviewWindowDays: 7 }`. Conta eventos `DIVISION_ALLOCATED` da divisão na janela, **só depois** do último rearmamento (`leadership_review_baseline_at`); ao atingir, `IDLE → DUE` com guarda (um aviso só). `registerLeadership` substitui a liderança e encerra o ciclo; `rearmLeadershipReview` zera a base.
- **Dono de cada campo do `PATCH /manage/divisions/:id`:** nome, elegibilidade e ordem → Fundador; capacidade → `manageDivisionCapacity`; ativar/desativar → `manageDivisionActivation` (e **desativar divisão ocupada é só do Fundador**, pelo fluxo próprio).
- **Remover** (`deleteDivision`): só sem integrantes, sem líderes (nem ex-líderes) e sem histórico de movimentação (eventos `SETTINGS_CHANGED` não contam).
- **Mover** (`moveMembers`): até 80 ids; só `ACTIVE`/`INACTIVE`; `preview: true` não grava; senão tudo-ou-nada (`CAPACITY_EXCEEDED`).
- **Desativar ocupada** (`deactivationPreview`/`deactivateDivision`, até 80 integrantes): `MANUAL` (exige estar vazia) ou `AUTO` (plano de redistribuição); encerra as designações, `active = 0`, `auto_allocation_enabled = 0`.

### 6.6 Eventos e visibilidade

`EVENT_META` (`shared/constants.ts`) define, para cada um dos **49 tipos de evento**, o **escopo** (`APPLICATION`, `EVALUATION`, `MEMBER`, `SYSTEM`) e se o **jogador** o vê (`playerVisible`). Rótulos em português: `shared/event-labels.ts` (`describeEvent` só imprime uma lista **fechada** de chaves do detalhe, nunca o JSON bruto).

- Histórico global (`viewGlobalHistory`) vê todos os escopos; `viewMemberHistory`, os de pessoas **sem** `SYSTEM`; Subadmin, o da própria divisão.
- O gatilho `events_enqueue` copia para a planilha apenas os tipos de `SHEET_EVENT_TYPES` (§12.1).

**Catálogo dos 49 tipos de evento** (escopo, visibilidade e planilha vêm de `EVENT_META` e `SHEET_EVENT_TYPES`; rótulos de `shared/event-labels.ts`):

| Tipo | Rótulo | Escopo | Jogador vê | Vai à planilha |
| :-- | :-- | :-- | :-- | :-- |
| `APPLICATION_RECEIVED` | Cadastro recebido | Cadastro | sim | sim |
| `APPLICATION_APPROVED` | Cadastro aprovado | Cadastro | sim | sim |
| `APPLICATION_REJECTED` | Cadastro recusado | Cadastro | sim | sim |
| `APPLICATION_REOPENED` | Cadastro reaberto | Cadastro | sim | sim |
| `RECRUITMENT_OPENED` | Recrutamento aberto | Cadastro | não | não |
| `RECRUITMENT_PAUSED` | Recrutamento pausado | Cadastro | não | não |
| `PLATFORM_CHOSEN` | Plataforma de avaliação escolhida | Avaliação | sim | sim |
| `QUEUED` | Entrou na fila de avaliação | Avaliação | sim | sim |
| `SLOT_ASSIGNED` | Encaminhado a uma vaga | Avaliação | sim | sim |
| `RESULT_APPROVED` | Aprovado na avaliação | Avaliação | sim | sim |
| `RESULT_REJECTED` | Reprovado na avaliação | Avaliação | sim | sim |
| `RESULT_ABSENT` | Ausente na avaliação | Avaliação | sim | sim |
| `ATTEMPT_AUTHORIZED` | Nova tentativa autorizada | Avaliação | sim | sim |
| `DISCORD_JOINED_MARKED` | Marcou que entrou no Discord | Avaliação | não | sim |
| `SLOT_WAITING_RELEASE` | Vaga aguardando liberação | Avaliação | não | não |
| `SLOT_RELEASED` | Vaga liberada | Avaliação | não | não |
| `MEMBER_CREATED` | Tornou-se membro | Membro | sim | sim |
| `INTEGRATION_CONFIRMED` | Integração confirmada | Membro | sim | sim |
| `MEMBER_STATUS_CHANGED` | Situação do membro alterada | Membro | sim | sim |
| `ROLE_CHANGED` | Cargo no site alterado | Membro | sim | sim |
| `DIVISION_CHANGED` | Divisão alterada | Membro | sim | sim |
| `CONTACT_ADDED` | Contato adicionado | Membro | sim | sim |
| `DISCORD_CHANGED` | Discord trocado pela equipe | Membro | sim | sim |
| `SETTINGS_CHANGED` | Configuração alterada | Sistema | não | não |
| `WELCOME_RESULT` | Resultado da boas-vindas | Sistema | não | não |
| `SHEET_FAILED` | Falha ao enviar à planilha | Sistema | não | não |
| `SHEET_RECOVERED` | Planilha voltou a funcionar | Sistema | não | não |
| `PERMISSION_GRANTED` | Permissão concedida | Sistema | não | não |
| `PERMISSION_REVOKED` | Permissão revogada | Sistema | não | não |
| `PERMISSION_DEFAULT_CHANGED` | Padrão de permissão alterado | Sistema | não | não |
| `SUBADMIN_ASSIGNED` | Subadmin designado | Membro | sim | sim |
| `SUBADMIN_REMOVED` | Subadmin removido | Membro | sim | sim |
| `SUBADMIN_PERMISSION_CHANGED` | Permissão de Subadmin alterada | Membro | não | não |
| `FLAGS_CHANGED` | Marcações de acompanhamento alteradas | Membro | não | sim |
| `BAN_REQUESTED` | Banimento solicitado | Membro | não | não |
| `BAN_APPROVED` | Banimento aprovado | Membro | não | sim |
| `BAN_REJECTED` | Pedido de banimento recusado | Membro | não | não |
| `TRANSFER_REQUESTED` | Transferência solicitada | Membro | não | não |
| `DIVISION_WAITLISTED` | Aguardando divisão | Membro | sim | sim |
| `DIVISION_ALLOCATED` | Alocado em divisão | Membro | sim | sim |
| `DIVISION_DEACTIVATED` | Divisão desativada | Sistema | não | não |
| `DIVISION_LEADERSHIP_REVIEW_DUE` | Revisão de liderança necessária | Sistema | não | não |
| `DIVISION_LEADERSHIP_REVIEW_REARMED` | Revisão de liderança rearmada | Sistema | não | não |
| `DISCORD_LINKED` | Discord vinculado | Membro | sim | sim |
| `DISCORD_UNLINKED` | Discord desvinculado | Membro | sim | sim |
| `DISCORD_SYNC_QUEUED` | Sincronização do Discord enfileirada | Sistema | não | não |
| `DISCORD_SYNC_SUCCEEDED` | Sincronização do Discord concluída | Sistema | não | não |
| `DISCORD_SYNC_FAILED` | Falha na sincronização do Discord | Sistema | não | não |
| `DISCORD_JOB_DEAD` | Tarefa do Discord encerrada com erro | Sistema | não | não |

### 6.7 Membros, banimento e transferência (`members/service.ts`)

- `changeMemberStatus`: só `ACTIVE ↔ INACTIVE`; recusa Fundador; Administrador comum **não** age sobre Administrador; Subadmin só na própria divisão e com grant; enfileira `RECONCILE_MEMBER`.
- `setAdminRole` (Fundador): dá/tira `ADMIN`; o novo nasce **sem** permissões.
- `setFlags`, `confirmIntegration`: manuais; **nunca** chamados pelo cadastro ou pelo vínculo.
- `requestBan`: quem decide (Fundador/`reviewBanRequests`) ou Subadmin com `requestMemberBan` **na divisão do alvo**; nunca de si mesmo, nunca do Fundador, só de membros `ACTIVE`/`INACTIVE`, um pedido `PENDING` por pessoa; Subadmin não pede contra Administrador.
- `reviewBanRequest(APPROVE)`, no mesmo lote: pedido `APPROVED`; `sessions` apagadas; designações de Subadmin encerradas; exceções apagadas; espera cancelada; `member_status = BANNED`, `division_id = NULL`, `role = PLAYER`; eventos; `RECONCILE_MEMBER`. Depois, `processWaitlist` (a vaga liberada é reaproveitada). Só o Fundador bane um Administrador.
- `requestTransfer`: **não executa**; grava `TRANSFER_REQUESTED` e o aviso para quem aloca.

### 6.8 Notificações (`notifications/`)

- **Matriz** (`rules.ts`): cada um dos **12 tipos** declara `founder: true`, a permissão de Administrador que o recebe e (opcional) o grant de Subadmin. Os destinatários são calculados **em SQL no momento da gravação**, com a permissão **efetiva** (exceção > padrão), uma linha por pessoa.
- `dedupe_key` única: o mesmo fato não gera dois avisos. `autoResolveStmts(chave%, …)` resolve para todos quando a causa some.
- `safeTargetPath` só aceita caminho interno (`/…`, sem `//`, sem espaço ou barra invertida).
- Ler = destinatário; resolver exige `resolveNotifications` (Admin) ou `resolveDivisionNotifications` (Subadmin na divisão do aviso).

**Catálogo dos 12 tipos de aviso** (`notifications/rules.ts`; o Fundador recebe todos):

| Tipo | Situação que gera o aviso | Administrador precisa de | Subadmin da divisão precisa de |
| :-- | :-- | :-- | :-- |
| `APPLICATION_RECEIVED` | chegou um cadastro novo | `decideApplications` | — |
| `APPLICATION_AWAITING_DECISION` | previsto na matriz de destinatários; nenhum fluxo o emite hoje | `decideApplications` | — |
| `EVALUATION_AWAITING_RESULT` | candidato numa vaga, aguardando o resultado do teste | `registerEvaluationResults` | — |
| `SLOT_WAITING_RELEASE` | vaga usada, aguardando a equipe liberá-la | `manageRecruitmentSlots` | — |
| `APPROVED_WITHOUT_DIVISION` | aprovado no teste sem divisão com vaga (fica na fila de espera) | `assignMembersToDivisions` | — |
| `DIVISION_WITHOUT_LEADER` | divisão ativa sem nenhum líder | `viewDivisionManagement` | — |
| `DIVISION_LEADERSHIP_REVIEW_DUE` | a divisão atingiu as entradas que pedem revisão de liderança | `viewDivisionManagement` | `resolveDivisionNotifications` |
| `BAN_REQUESTED` | pedido de banimento a decidir | `reviewBanRequests` | — |
| `TRANSFER_REQUESTED` | pedido de transferência de divisão a atender | `assignMembersToDivisions` | — |
| `DISCORD_JOB_FAILED` | tarefa do Discord encerrada com erro (`DEAD`) | `viewDiscordStatus` | — |
| `SHEET_SYNC_FAILED` | envio à planilha com falha | `viewSheetStatus` | — |
| `DISCORD_IDENTITY_PENDING` | resultado de teste pelo Discord registrado para pessoa sem Discord vinculado ou sem o estado anterior conhecido: a equipe confere os cargos à mão | `viewDiscordStatus` | — |

**Outros códigos de estado** (`shared/constants.ts`): pedido de banimento (`ban_requests.status`) `PENDING`, `APPROVED`, `REJECTED`, `CANCELLED`; fila de espera de divisão, motivo `NEW_APPROVAL` ou `REASSIGNMENT` e estado `WAITING`, `ASSIGNED` ou `CANCELLED`; revisão de liderança `IDLE`, `DUE` ou `DONE`; vínculo do Discord (`discord_sync_status`) `NOT_LINKED`, `PENDING`, `SYNCED`, `FAILED` ou `UNLINK_PENDING`; modelos de mensagem automática `SERVER_WELCOME`, `CLAN_WELCOME` e `DIVISION_WELCOME` (o texto fica no bot; o banco guarda só o modelo); marcações de acompanhamento do membro `inGameClan`, `whatsappJoined`, `discordJoined` e `gameTagApplied`.

### 6.9 Visibilidade de dados pessoais

`settings.admin_visible_fields` (JSON) guarda quais grupos o Fundador liberou: `name`, `age`, `discord`, `whatsapp`. `hiddenFieldsFor` devolve os campos ocultos (o Fundador não tem nenhum); `personalFields` envia `null` para o que está oculto. A **busca** também respeita isso: só compara nome/Discord/WhatsApp se o campo estiver visível. Listas **nunca** trazem contatos. Id inexistente em `playerDetail` responde **403** a quem não é Administrador (impede enumerar ids).

---

## 7. Autenticação

**A senha nunca chega ao servidor.** No navegador (`shared/kdf.ts`):

```
chave = PBKDF2-HMAC-SHA-256( NFKC(senha) em UTF-8, sal = "team7ds:v1:" + UID, 600.000 iterações, 32 bytes ) → base64url (43 caracteres)
```

O servidor recebe `{ uid, key }` e guarda apenas:

```
auth_hash = HMAC-SHA-256( PEPPER, auth_salt + "." + key )   // auth_salt aleatório por conta (16 bytes)
```

- **`PEPPER`** é um segredo do servidor, **nunca** vai ao banco; trocá-lo invalida todas as senhas.
- A comparação é em **tempo constante** (`timingSafeEqual`). UID inexistente gasta o mesmo tempo (hash fictício).
- **Regras da senha** (`passwordSchema`): 8–128 caracteres, ≥ 1 letra e ≥ 1 número — validadas **no formulário**; o servidor valida o formato da chave (`^[A-Za-z0-9_-]{43}$`).
- **UID:** `^[0-9]{8,12}$`. **ID do clã** (`568353`) é outra coisa e não é login.

### 7.1 Sessão

- Token aleatório de **32 bytes** (base64url); no banco fica só o **SHA-256** (`sessions.id_hash`).
- Cookie: `__Host-t7ds_sid` em HTTPS (`t7ds_sid` em HTTP local), `HttpOnly`, `Secure` (em HTTPS), `SameSite=Lax`, `Path=/`, `Max-Age` de 30 dias.
- **Prazos** (`CONFIG.session`): jogador — ocioso 7 dias / absoluto 30 dias; **equipe** (Fundador, Administrador ativo ou Subadmin ativo) — ocioso 12 h / absoluto 7 dias. `last_seen_at` é atualizado a cada 10 min. No máximo **5 sessões por jogador** (as mais antigas são apagadas ao entrar).
- **Banido:** `sessionLoader` apaga as sessões, limpa o cookie e responde `ACCOUNT_BLOCKED`.
- `POST /api/auth/logout` apaga a sessão do aparelho.

### 7.2 Limites de tentativa (`lib/throttle.ts`)

`reserveAttempts` **reserva** a tentativa de forma **atômica antes** de conferir a senha (um `UPSERT … WHERE não bloqueada … RETURNING` por chave); assim rajadas paralelas não passam do limite.

| Limite | Chave | Valor |
| :-- | :-- | :-- |
| Login por UID **e** IP | `uid:<uid>:<iphash>` | 10 falhas / 15 min → bloqueio de 15 min |
| Login por IP | `ip:<iphash>` | 30 falhas / 15 min → bloqueio de 15 min |
| Cadastro por IP | `reg:<iphash>` | 10 / hora |
| Código de vínculo | por jogador | gerar: 5/h; errar: 10/h |

Senha **correta** devolve a tentativa (`refund`) e zera a chave do UID. Falha conta mesmo para UID inexistente (o 429 não revela quais UIDs existem). O IP é guardado só como `HMAC(PEPPER, "ip:"+IP)` e vem **exclusivamente** do cabeçalho da Cloudflare (`X-Forwarded-For` é ignorado).

---

## 8. Autorização

### 8.1 Níveis de rota (`permit`)

| Nível | Quem passa |
| :-- | :-- |
| `public` | qualquer um (inclusive sem sessão) |
| `session` | qualquer conta com sessão válida |
| `staff` + requisito | Fundador; ou Administrador com **uma** das permissões listadas; ou Subadmin com **um** dos grants listados (em qualquer divisão; o **escopo por divisão** é conferido no serviço) |
| `founder` | só o Fundador |
| `bot` | cabeçalho `Authorization: Bearer <BOT_API_KEY>` (comparação em tempo constante); chave ausente no servidor = tudo recusado |

Todas as rotas **declaram** o nível; um teste percorre as rotas registradas e **falha** se alguma não declarar (e se uma `staff` ficar sem requisito fora da lista de exceções).

### 8.2 Acesso efetivo (`lib/access.ts`, `lib/permissions.ts`)

Uma só consulta em lote carrega padrões, exceções e designações. Regras:

1. **Fundador:** `is_founder = 1` **e** `ACTIVE` → todas as permissões + a marca `founder`.
2. **Administrador:** `role = ADMIN` **e** `ACTIVE` (e não Fundador) → para cada permissão: **exceção** (`ALLOW`/`DENY`) se existir; senão o **padrão global**. Tudo parte de **desligado**.
3. **Subadmin:** designações `active = 1` de conta `ACTIVE`; cada uma com os grants ligados **daquela** divisão.
4. Conta **inativa, banida ou não-membro** perde todos os poderes (sem apagar as configurações). `isStaff` = Fundador, Administrador ativo ou algum Subadmin ativo (decide a sessão curta e o menu).

`scopeFor(principal, adminPerm, subPerm)` devolve o **escopo** de uma capacidade (todas as divisões, ou só algumas) e **é aplicado no SQL** (`WHERE division_id IN …`). O navegador **nunca** filtra por segurança.

### 8.3 Catálogo de permissões (`shared/constants.ts`)

**Administrador (25)** — `ADMIN_PERMISSIONS`:
`viewDashboard`, `viewApplications`, `decideApplications`, `viewEvaluations`, `registerEvaluationResults`, `authorizeRetakes`, `manageRecruitmentSlots`, `toggleRecruitment`, `viewMembers`, `changeMemberStatus`★, `manageMemberFlags`, `assignMembersToDivisions`★, `reviewBanRequests`★, `viewMemberHistory`, `viewGlobalHistory`, `viewDivisionManagement`, `manageDivisionCapacity`, `manageDivisionActivation`★, `manageIntegrations`★, `retryDiscordJobs`, `viewDiscordStatus`, `viewSheetStatus`, `retrySheetSync`, `viewNotifications`, `resolveNotifications`.
★ = `CRITICAL_ADMIN_PERMISSIONS` (o site pede confirmação extra; a API registra).

**Subadmin (9)** — `SUBADMIN_PERMISSIONS`: `viewDivisionMembers`, `viewDivisionMemberDetails`, `changeDivisionMemberStatus`, `manageDivisionMemberFlags`, `requestMemberBan`, `viewDivisionMemberHistory`, `viewOwnDivisionHistory`, `requestMemberTransfer`, `resolveDivisionNotifications`.

**`founder`** é uma marca, **nunca** uma permissão concedível. Exceção individual aceita `INHERIT` (apaga a exceção), `ALLOW` ou `DENY`.

### 8.4 Quem concede

Só `permit("founder")` altera permissões, cargos de Administrador, líderes, configurações e campos visíveis. Ninguém altera as próprias permissões.

---

## 9. Segurança

| Tema | Como é tratado |
| :-- | :-- |
| **Segredos** | `PEPPER` (hash de senha e IP), `BOT_API_KEY` (bot ↔ API), `SHEETS_HMAC_SECRET` e `SHEETS_WEBAPP_URL` (planilha). Ficam em **segredos da Cloudflare** (Pages: `PEPPER`, `BOT_API_KEY`, `SHEETS_*`; Worker de cron: só `SHEETS_*`) e em `.dev.vars` (ignorado pelo Git). Nunca em arquivo versionado, log ou resposta (há teste que varre isso) |
| **CSRF** | `originCheck` (§3) + cookie `SameSite=Lax` |
| **XSS** | React escapa por padrão; **CSP** em `public/_headers`: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'`; mais HSTS (`max-age=31536000`), `nosniff`, `Referrer-Policy: same-origin`, `COOP: same-origin`, `Permissions-Policy` (câmera, microfone, geolocalização vazios) |
| **Injeção** | SQL parametrizado (`sqlf`); corpo validado por Zod `.strict()`; texto sem caracteres de controle/invisíveis/inversão (`CONTROL_CHARS`) |
| **Força bruta / robôs** | §7.2; campo isca `website` (preenchido ⇒ `VALIDATION_FAILED`) |
| **IDOR / enumeração** | escopo no SQL; 403 em ids de divisão/pessoa fora do escopo mesmo conhecendo o id |
| **Links** | só `https` de `chat.whatsapp.com`, `discord.gg`, `discord.com`, sem usuário, senha ou porta (`isAllowedLink`) |
| **Dados sensíveis para fora** | planilha e Discord só recebem listas **fechadas** de campos; sequências de 17+ dígitos (parecem ID do Discord) são removidas/recusadas |
| **Corpo e tempo** | 16 KB; 10 s para ler; `PAYLOAD_TOO_LARGE`/`REQUEST_TIMEOUT` |
| **Logs** | uma linha JSON por requisição, sem dados pessoais; erros internos só com o nome do tipo |
| **Resposta** | `Cache-Control: no-store` em toda a API |
| **Push** | o texto é **sempre genérico** ("Você tem um aviso novo"): nunca nome, UID, contato, divisão ou motivo; assinar exige **sessão** e conta não banida; só endereços `https` de serviço de push são aceitos; o `sw.js` só abre caminhos internos do próprio site; `public/_headers` serve `/sw.js` com `Cache-Control: no-cache` e `/manifest.webmanifest` como `application/manifest+json`; sem as chaves `VAPID_*` o recurso fica desligado |
| **Buscadores** | `X-Robots-Tag: noindex, nofollow` em `/login`, `/painel`, `/painel/*`, `/gestao` e `/gestao/*` (`public/_headers`), somado ao `meta robots` que o site define por rota (FRONT §14); `robots.txt` bloqueia só `/api/` |
| **Bot** | só entra por `Bearer`; as tarefas entregam o **mínimo** de dados e **nunca** contatos |

O que **não** tem interruptor: assinatura HMAC, CSRF, limites de tentativa e Fundador único.

### 9.1 Segredos

| Segredo | Onde vive | Se vazar |
| :-- | :-- | :-- |
| `PEPPER` | Cloudflare (Pages) + gerenciador de senhas | Troque **só se não houver contas**: trocar depois impede todo mundo de entrar; sem o `PEPPER` guardado as contas se perdem se o ambiente for refeito |
| `SHEETS_HMAC_SECRET` | Cloudflare (Pages e cron) + Propriedades do script no Apps Script | Gere novo, grave nos **3** lugares e republique |
| `BOT_API_KEY` | Cloudflare (Pages) + variáveis da hospedagem do bot | Gere novo, grave nos **2** lugares, republique e reinicie o bot |
| `SHEETS_WEBAPP_URL` | Cloudflare (Pages e cron) | Implante nova versão no Apps Script, com URL nova |
| `VAPID_PRIVATE_KEY` | Cloudflare (Pages e cron) + gerenciador de senhas | Gere um par novo com `node scripts/gen-vapid.mjs`, grave nos **2** destinos junto com a chave pública e republique; as inscrições feitas com o par anterior deixam de valer e cada pessoa reativa em *Perfil › Notificações no aparelho* |
| `VAPID_PUBLIC_KEY` · `VAPID_SUBJECT` | Cloudflare (Pages e cron) | A chave pública pode aparecer em qualquer lugar; o *subject* é um `mailto:` ou `https:` de contato do remetente |
| `DISCORD_TOKEN` | só na hospedagem do bot | *Discord Developer Portal → Bot → Reset Token* e atualize na hospedagem |
| Login do `wrangler` / token de API | computador de quem publica | Revogue em *Cloudflare → My Profile → API Tokens / Sessões* |

Regras:

1. **Nunca** cole segredo em chat, e-mail, print, *issue* do GitHub nem em conversa com IA. Trate como **comprometido** qualquer valor que já tenha passado por um desses caminhos e use valores **novos** em produção.
2. Segredos de produção ficam só no painel da Cloudflare, da hospedagem do bot e do Apps Script, e num **gerenciador de senhas**. O `.dev.vars` serve apenas para o computador de desenvolvimento, com valores **diferentes** dos de produção.
3. Segredo que chegou ao GitHub precisa ser **trocado**: apagar o commit não adianta, o histórico guarda.
4. **Rotação:** `BOT_API_KEY`, `SHEETS_HMAC_SECRET` e o token do bot a cada 6 a 12 meses e sempre que alguém da equipe técnica sair.
5. **Menor privilégio:** use o login OAuth do `wrangler`; se criar token de API para automação, dê só *Cloudflare Pages: Edit*, *Workers Scripts: Edit* e *D1: Edit*, na conta do clã e com data de validade.

### 9.2 Contas que mandam em tudo (2FA em todas)

Quem entra numa destas contas controla o site, o banco ou o bot:

- **Cloudflare** (site, banco, segredos): app autenticador ou chave de segurança, **não** SMS; guarde os códigos de recuperação off-line.
- **Google** da planilha e do Apps Script (a planilha tem dados pessoais): verificação em duas etapas; compartilhe só com quem precisa, como **Leitor** quando bastar.
- **GitHub:** 2FA obrigatório (chaves de acesso são melhores).
- **Discord** do Fundador, dos Administradores e do dono da aplicação do bot; no servidor, *Configurações → Moderação* permite exigir 2FA de quem tem cargo com poder de moderação.
- **Hospedagem do bot:** 2FA se oferecido, senha única e longa.
- **E-mail** que recebe a recuperação de todas essas contas: é a chave-mestra, com 2FA e senha exclusiva.

Senhas: gerenciador de senhas, **uma por serviço**, 16 caracteres ou mais, nunca a senha do jogo.

### 9.3 Repositório e dependências

1. Repositório **privado** enquanto possível. Se for público, tire o link de convite do Discord do `README.md` (qualquer pessoa entraria sem passar pelo recrutamento) e revise a pasta `docs/` por nomes, IDs e e-mails.
2. Antes do primeiro `git add`, confira que o `.gitignore` cobre `.dev.vars`, `bot/.env`, `bot/discord-ids.json`, `backups/`, `segredos/` e `sheets/*.xlsx`, e leia a lista do `git status`.
3. No GitHub, *Settings → Code security*: **Secret scanning**, **Push protection**, **Dependabot alerts** e **Dependabot security updates**. Em *Branches*, proteja `main` (pull request, testes verdes, sem push forçado). Quem não escreve código não recebe permissão de escrita.
4. `npm audit` de vez em quando: o que roda em produção (`npm audit --omit=dev`) deve dar **0**; o relatório completo costuma apontar só ferramentas de desenvolvimento (wrangler/miniflare, eslint, drizzle-kit), que rodam apenas no computador. **Nunca** use `npm audit fix --force`: troca versões principais (chega a sugerir **rebaixar** o `drizzle-kit`) e pode quebrar o projeto sem aviso. Atualize pacote a pacote e confira tudo antes de publicar.

### 9.4 Cloudflare

- **Bot Fight Mode** e **Security Level** (*Security → Settings*) ajudam contra automação, mas no `pages.dev` nem todas as regras de WAF existem (são do domínio próprio): não são a única proteção. As proteções reais (limite de tentativas, verificação de origem, CSP) estão no código.
- **Alertas** (*Notifications*): deploy com falha e uso próximo do limite do plano gratuito.
- **Logs:** o código registra só o **tipo** do erro. Cron: `npx wrangler tail team7ds-cron`; site: *Pages → team7ds → Functions → Real-time Logs*.
- **Acesso à conta:** convide só quem for imprescindível, com o menor papel; revise a lista a cada trimestre.
- **Domínio próprio** (opcional) libera WAF e regras de limite, e-mail com o domínio do clã e um endereço que não muda se a hospedagem mudar (FRONT §14.6).

---

## 10. Parâmetros (`worker/config.ts` e `shared/constants.ts → LIMITS`)

| Parâmetro | Valor |
| :-- | :-- |
| Sessão jogador / equipe | ocioso 7 d / 12 h; absoluto 30 d / 7 d; toque a cada 10 min; máx. 5 por jogador |
| Login | 10 falhas por UID+IP, 30 por IP, janela e bloqueio de 15 min |
| Cadastro | 10 por IP por hora |
| Outbox | lote 20; espera base 1 min, dobrando até 6 h, ±20 %; 10 tentativas; `SENT` guardado 7 dias; timeout de envio 15 s |
| Planilha | janela da assinatura 5 min |
| Limpeza | contadores e sessões velhas: 24 h de carência |
| `fillSlots` | 3 retentativas por par |
| Campos | nome 2–60; idade 16–99; nick 3–12; UID 8–12 dígitos; Discord 2–32; WhatsApp nome 2–60 e número 10–15 dígitos; nota ≤ 500; motivo de banimento 5–500 |
| Divisão | nome 2–40; capacidade 1–100 (padrão 30); máx. 80 por movimento |
| Paginação | padrão 25, máx. 50 (`before` = cursor por id) |
| Vínculo Discord | código de 8 caracteres do alfabeto `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`; validade 10 min; 5 gerações/h; 10 erros/h |
| Bot | lote de 10 tarefas; lease de 2 min; offline após 90 s sem batimento |
| Contato adicional (`POST /me/contact`) | 5 tentativas por hora por pessoa (a senha é reconfirmada) |
| Push | até 8 aparelhos por pessoa; 15 envios por execução do cron; inscrição removida em `404`/`410` ou após 5 falhas seguidas |
| Corpo | 16 KB; leitura em até 10 s |
| KDF | 600.000 iterações |

---

## 11. Fluxos críticos

**Cadastro → conta (um lote):** esquema + isca + limite por IP → derivar `auth_hash` → lote: `guard(recrutamento aberto)` + jogador + sessão + evento + aviso + tarefa de aviso no Discord → cookie + `201 { code }`.

**Login:** esquema → `lockedFor` (consulta barata) → `reserveAttempts` → busca + comparação em tempo constante → (banido: devolve a tentativa e `ACCOUNT_BLOCKED`) → cria sessão, apaga as mais antigas além de 5, zera a chave do UID → cookie.

**Aprovação do cadastro → fila → vaga:** `decideApplication` (guarda `PENDING` e `NOT_MEMBER`) → tentativa nº 1 → `fillSlots` → `assign` (guarda da cabeça da fila e da vaga) → aviso "aguardando resultado".

**Resultado "Aprovado":** `registerResult` (§6.4) numa só transação: tentativa, vaga, divisão (ou espera), membro, integração, eventos, avisos, tarefa de cargos. Depois `checkLeadershipReview`.

**Liberação de vaga:** `releaseSlot` → `AVAILABLE` → `fillSlots` encaminha a próxima pessoa.

**Fila de espera por divisão:** qualquer evento que libere espaço → `processWaitlist` → `allocateStmts` (guarda do cursor) → `DIVISION_ALLOCATED` + `RECONCILE_MEMBER`; o cron repete a cada 5 min.

**Vínculo do Discord:** (1) jogador autenticado `POST /me/discord/link-code` → gera 8 símbolos aleatórios (sem viés), grava só o **hash**, invalida códigos anteriores; (2) no Discord, `/vincular codigo:…` → o bot envia `{ code, discordUserId }` (o id vem de `interaction.user.id`) a `POST /bot/discord/link/complete` → um lote com guarda grava `discord_user_id` (único), `DISCORD_LINKED` e enfileira a reconciliação; (3) desvincular: `POST /me/discord/unlink` com a chave da senha, ou o Fundador; a reconciliação com `unlink: true` roda **antes** de o vínculo cair (`UNLINK_PENDING`), e o gatilho limpa o estado depois.

**Banimento:** §6.7. **Desativar divisão:** §6.5. **Excluir conta (esqueceu a senha):** operação manual do Fundador, §15.

**Planilha:** §12.1. **Discord:** §12.2.

---

## 12. Integrações externas

### 12.1 Planilha do Google (espelho de mão única)

- **Fila `outbox`:** os gatilhos do banco enfileiram `ROW` (aba Membros, chave = código), `DIVISION` (aba Divisões) e `EVENT` (aba Histórico). A fila só guarda a **referência**; os dados são lidos **na hora do envio**.
- **Envio (`integrations/sheets.ts → processOutbox`):** a cada ~5 min (cron `1,6,11,…,56`), reserva até **20** itens vencidos (renomeia a `dedupe_key` com `#id`, de modo que mudança nova durante o envio crie item novo), monta os itens em **duas consultas** e faz **um POST** ao Apps Script com `{ ts, payload, sig }`, onde `sig = hex(HMAC-SHA-256(SHEETS_HMAC_SECRET, ts + "." + payload))` e `payload` é **texto JSON**. O resultado volta **item a item**.
- **Falha:** o item volta com espera crescente (1 min → 6 h, ±20 %); após **10** tentativas vira `FAILED` e gera `SHEET_FAILED` + aviso `SHEET_SYNC_FAILED`; ao voltar, `SHEET_RECOVERED`. `retrySheet` zera os `FAILED` e envia na hora; `resyncSheet` reenfileira **todos** os cadastros e divisões (o **histórico não** é reenviado: só acrescenta).
- **Estado** (`sheet-status.ts`): `NOT_CONFIGURED` (sem URL/segredo) → `FAILED` (há item falho) → `PENDING` → `SYNCED`; guarda `sheet_last_ok_at`.
- **Apps Script (`sheets/Code.gs`):** valida HMAC e **janela de 5 min**; só depois interpreta o JSON; valida **cabeçalhos da linha 2** antes de qualquer escrita (tolera espaços, acento, caixa, caracteres invisíveis e variações do ✓; coluna trocada **recusa o lote** daquela aba, nomeando a coluna); **lista fechada de campos** por aba, com tipo, tamanho e vocabulário; recusa campo desconhecido, nome de campo suspeito (senha, chave, token, e-mail…) e sequência de 17+ dígitos; **nunca apaga nem limpa** intervalos; só grava o que **mudou**; anti-fórmula (`= + - @` e texto só de dígitos viram texto literal); `LockService` (um envio por vez, espera de 30 s); Membros não passa da linha **9195**; Histórico **só acrescenta**; UID repetido em outra linha falha o item.
- **Estrutura fixa** (linha 1 = título, linha 2 = cabeçalhos, dados da linha 3):

| Aba | Colunas gravadas pelo script | Nunca tocadas |
| :-- | :-- | :-- |
| `Membros` | A–O e Q–S: `ID`, `Data de Cadastro`, `UID do Blood`, `Nick do Blood`, `Usuário Discord`, `Exibição Discord`, `Numero WhatsApp`, `Nome WhatsApp`, `Idade`, `Dispositivo`, `WH✓`, `DS✓`, `CLÃ ✓`, `TAG✓`, **`Ativo/Inativo✓`** (Sim se `ACTIVE`), *(P `Pontuação`)*, `Estado`, `Cargo`, `Divisão` | **P**, **T–W** (T livre; painel dinâmico em U:V) |
| `Divisões` | A, B, D–H: `ID`, `Nome`, *(C `Descrição`)*, `Líder 1`, `Líder 2`, `Quantidade de membros`, `Capacidade`, `Situação` (`ativa`/`inativa`) | **C** |
| `Histórico` | A–G (só acrescenta): `ID`, `UID`, `Nick`, `Tipo`, `Descrição`, `Responsável`, `Data` | — |

- **Vocabulários:** `Dispositivo` = Mobile/Computador/Ambos; marcações = Sim/Não; `Cargo` = Fundador, Administrador, Subadmin, Membro, Candidato, Banido; `Estado` = texto derivado (ex.: "Cadastro pendente", "Na fila do teste", "Membro ativo - aguardando divisão", "Banido").
- **Eventos espelhados** (`SHEET_EVENT_TYPES`, 27): cadastro (recebido, aprovado, recusado, reaberto), plataforma, fila, vaga, resultados, nova tentativa, entrou no Discord, membro criado, integração, situação, cargo, divisão, Subadmin, marcações, banimento **aprovado**, espera/alocação, vínculo/desvínculo do Discord, contato adicionado e Discord trocado pela equipe. Permissões, configurações e eventos de sistema **não** vão.
- **Limite conhecido:** sem *nonce*, um envio assinado capturado pode ser repetido por até 5 min — inofensivo porque tudo é idempotente.

### 12.2 Discord (bot por polling com lease)

O **site é quem decide**; o bot **executa** (`bot/src/core/types.ts`: "o bot nunca decide regra de negócio").

**Filas (`discord_outbox`)** — tipos de tarefa (`DISCORD_JOB_KINDS`): `RECONCILE_MEMBER`, `SEND_MESSAGE`, `KICK_RECRUITMENT_GUEST`, `REGISTRATION_NOTICE`, `ADMIN_ROLE_NOTICE`, `SUBADMIN_ROLE_NOTICE`, `DIVISION_CREATE`, `DIVISION_DELETE`. Estados: `PENDING → PROCESSING → SENT | FAILED | DEAD`. Chaves de deduplicação (`rec:<id>`, `kick:<tentativa>`, `reg:<id>`…) impedem repetição; se já há uma reconciliação **em andamento**, enfileira uma "seguinte" (`:next`).

**Cargos desejados** (`modules/discord/roles.ts`, função pura): identificados por **chave estável** (`COMMUNITY`, `CLAN`, `ADMINS`, `DIVISION:<id>`, `SUBADMIN:<id>`), nunca pelo nome visual. Regras: tentativa ativa → `recruitment: KEEP` e nada desejado; reprovado/ausente **pelo Discord**, `NOT_MEMBER` e que **não** era do servidor antes → `REMOVE` sem restaurar o geral; senão `COMMUNITY`, e só se `ACTIVE`: `CLAN`, `DIVISION:<id>`, `ADMINS` (Administrador não Fundador), `SUBADMIN:<d>` (+ `DIVISION:<d>`) para cada divisão liderada.

**Ciclo do bot** (`bot/src/core/loop.ts`):
1. `GET /api/bot/discord/jobs?limit=10&botId=…` — o servidor **arrenda** até 10 tarefas (lease de 2 min, `leaseToken`), cada uma com **dados do momento**, mínimos e autorizados (para reconciliação: `discordUserId`, código, `desired`, `recruitment`; para aviso de cadastro: código, nome, apelido, UID, plataforma; **nunca** contatos);
2. executa (`executor.ts`, idempotente): `reconcileMember` (chaves → IDs do `discord-ids.json`; adiciona o que falta, remove só o conjunto **gerenciado**; invariante "em recrutamento" ⇄ "👥 geral" não coexistem; confere hierarquia com `canManageRoles`), `kickRecruitmentGuest` (**só** sem nenhum cargo geral/interno e com permissão de expulsar), `sendTemplate` (todas as mensagens usam texto padrão e canais do arquivo de IDs ou da divisão; menções restritas ao usuário, nunca `@everyone`/`@here`/cargos), `registrationNoticeJob`, `createDivisionJob` (categoria + 2 canais + 2 cargos; **idempotente**: reaproveita o que já existe com o mesmo nome; devolve os IDs em `result` no `complete`) e `deleteDivisionJob` (apaga categoria, canais e cargos; ignora o que já não existe);
3. `POST …/jobs/:id/complete` ou `…/fail` **sempre com o `leaseToken`**; a falha leva um **código fixo** (`DISCORD_ERROR_CODES`: `MISSING_PERMISSIONS`, `UNKNOWN_MEMBER`, `UNKNOWN_ROLE`, `UNKNOWN_CHANNEL`, `ROLE_HIERARCHY`, `RATE_LIMITED`, `NETWORK`, `CONFIG_MISSING`, `IDENTITY_UNRESOLVED`, `DISCORD_API`, `UNKNOWN`) — **nunca texto livre**;
4. **Erros permanentes** (`MISSING_PERMISSIONS`, `UNKNOWN_ROLE`, `UNKNOWN_CHANNEL`, `ROLE_HIERARCHY`, `CONFIG_MISSING`) ou 10 tentativas → `DEAD` + evento `DISCORD_JOB_DEAD` + aviso `DISCORD_JOB_FAILED`; os demais voltam à fila com `backoffMs`;
5. espera entre buscas: 500 ms com tarefas; sem tarefas, 5 s dobrando a cada 6 buscas vazias até **15 s**; com a API fora, backoff até 60 s; **batimento a cada 45 s** (`POST /bot/discord/heartbeat` com estado `READY`/`DEGRADED`/`STOPPING`, versão, `guildId`, último erro). O site considera o bot **offline** após **90 s** sem batimento (`BOT_OFFLINE_AFTER_MS`).

**Eventos do Discord → API** (`bot/src/core/gateway.ts` → `POST /bot/discord/events`, `botEventSchema`): `ROLE_GAINED` (só **ganhos reais** de cargo, por diferença antes/depois) → enfileira a mensagem correspondente com atraso de **10 s**; `RECRUITMENT_STARTED` (grava se a pessoa já tinha o cargo geral — `was_server_member_before`); `MEMBER_LEFT` (sem ação de negócio; o vínculo permanece).

**Estrutura de divisão (migração `0004`):** `createDivision` enfileira `DIVISION_CREATE` (dedupe `divcreate:<id>`) e `deleteDivision` enfileira `DIVISION_DELETE` (dedupe `divdelete:<id>`, payload com os IDs gravados), ambos só com `discord_sync_enabled` ligado. O `complete` de `DIVISION_CREATE` grava a linha em `discord_divisions` (sem chave estrangeira); o de `DIVISION_DELETE` a apaga. A migração `0004` recria `discord_outbox` com esses dois tipos no CHECK (o SQLite não altera CHECK). Cada cargo ganho gera uma tarefa **por mensagem** (`messageTemplatesForRole`): clã → `CLAN_WELCOME` e `CLAN_WELCOME_2`; subadmin → `SUBADMIN_ROLE_NOTICE` (chat da divisão) e `SUBADMIN_CHAT_NOTICE` (chat dos subadmins), para uma falha não repetir a outra. O bot também trata `guildMemberAdd`: quem entra já com cargo (convite que concede cargo) conta como cargo ganho; a deduplicação de 60 s evita aviso duplo. **O bot não dá o cargo de membro ao entrar**: isso é do convite.

**Contatos (rotas):** `POST /me/contact` (senha + um bloco novo; só membro `ACTIVE`/`INACTIVE`; 5 tentativas/hora; evento `CONTACT_ADDED`) e `PUT /manage/members/:id/discord` (`manageMemberFlags` ou, para Subadmin da divisão do alvo, `manageDivisionMemberFlags`; grava o novo Discord, vira `BOTH` se só havia WhatsApp, invalida códigos abertos, desfaz o vínculo antigo pela fila e registra `DISCORD_CHANGED`).

**Push (migração `0005`):** tabelas `push_subscriptions` (um aparelho por linha, `endpoint` único, máximo 8 por pessoa) e `push_state` (cursores `last_recipient_rowid` e `last_event_id`, iniciados no máximo atual: só o que surgir depois gera push). Rotas: `GET /push/config`, `POST /push/subscribe`, `POST /push/unsubscribe` (sessão). `worker/lib/webpush.ts` cifra com `aes128gcm` (RFC 8291) e assina com VAPID/ES256 usando só WebCrypto. `worker/jobs/push.ts` roda no cron do outbox (a cada 5 min): lê os avisos novos da central (`notification_recipients`) e os acontecimentos do jogador em `PUSH_EVENT_TYPES`, e envia **texto genérico** ao `/gestao/notificacoes` ou `/painel`; no máximo **15 envios por execução** (o limite de 50 chamadas por invocação inclui o D1); `404/410` apaga a inscrição e 5 falhas seguidas também. Segredos novos: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` e `VAPID_SUBJECT` (opcionais: sem eles o push fica desligado e nada mais muda). O par é gerado com `node scripts/gen-vapid.mjs`.

**Modo degradado:** sem `discord-ids.json` válido (ou com `REPLACE_ME`), o bot **sobe** em `DEGRADED` e as tarefas afetadas falham com `CONFIG_MISSING`. O interruptor `discord_sync_enabled` impede criar/entregar tarefas de cargo e expulsão (desvincular continua funcionando).

**Comando `/vincular`** (`bot/src/core/link-command.ts`): o bot registra `vincular codigo:<8 caracteres>` no servidor ao iniciar (escopo `applications.commands`) e responde de forma **efêmera**. O ID do Discord vem **sempre** da interação assinada pelo Discord (`interaction.user.id`), nunca do texto digitado. **Textos das mensagens automáticas** ficam em `bot/src/core/messages.ts`: só dados não sensíveis e menções restritas ao usuário (nunca `@everyone`, `@here` ou cargos).

---

## 13. APIs e comunicação

### 13.1 Convenções

- Base: `/api`. JSON em UTF-8. Mutações exigem `Content-Type: application/json` e `Origin` do próprio site.
- **Autenticação:** cookie de sessão (rotas de pessoas) · `Authorization: Bearer` (rotas do bot).
- **Sucesso simples:** `{ "ok": true }`. Listas paginadas: `{ items, nextCursor }` (`Page<T>` em `shared/api-types.ts`), parâmetros `before` (id) e `limit` (padrão 25, máx. 50).
- **Sem atualização otimista no cliente:** o site só mostra "feito" após a resposta (FRONT §5).

### 13.2 Formato e códigos de erro

`{ "error": { "code", "message", "fields"?, "requestId" } }` — `fields` mapeia caminho → mensagem; `Retry-After` acompanha `RATE_LIMITED`.

| Código | HTTP | Quando |
| :-- | :-- | :-- |
| `VALIDATION_FAILED` | 400 | corpo/consulta inválidos, campo desconhecido, isca preenchida |
| `UNAUTHENTICATED` | 401 | sem sessão ou expirada |
| `INVALID_CREDENTIALS` | 401 | UID ou senha incorretos |
| `FORBIDDEN` | 403 | sem permissão (inclui chave do bot errada/ausente e CSRF) |
| `ACCOUNT_BLOCKED` | 403 | conta banida |
| `RECRUITMENT_CLOSED` | 403 | cadastro com recrutamento fechado |
| `NOT_FOUND` | 404 | registro/rota inexistente |
| `REQUEST_TIMEOUT` | 408 | corpo demorou mais de 10 s |
| `UID_TAKEN` | 409 | UID já cadastrado |
| `STATE_CHANGED` | 409 | o registro mudou (guarda falhou) |
| `CAPACITY_EXCEEDED` | 409 | não cabe na divisão (ninguém é movido) |
| `CONFLICT` | 409 | recusa de regra, com mensagem própria |
| `PAYLOAD_TOO_LARGE` | 413 | corpo > 16 KB |
| `RATE_LIMITED` | 429 | muitas tentativas |
| `INTERNAL_ERROR` | 500 | falha interna ("Nada foi confirmado") |

### 13.3 Catálogo de rotas

Legenda de acesso: **pub** pública · **ses** sessão · **fun** Fundador · **bot** chave do bot · **staff[…]** equipe com uma das permissões (A = Administrador, S = Subadmin com grant).

| Método e caminho | Acesso | O que faz |
| :-- | :-- | :-- |
| `GET /health` | pub | `{ ok: true }` |
| `GET /public/status` | pub | `{ recruitmentOpen }` (**sem** links) |
| `POST /applications` | pub | cadastro (cria conta + sessão), `201 { code }` |
| `POST /auth/login` · `POST /auth/logout` | pub · ses | entrar · sair |
| `GET /session` | pub | `{ me }` (200 também para visitante, `me: null`) |
| `GET /me` | ses | situação completa do jogador (`MeResponse`) |
| `GET /me/events` · `POST /me/events/seen` | ses | linha do tempo · marcar como visto |
| `POST /me/evaluation/platform` | ses | escolher WhatsApp/Discord |
| `POST /me/evaluation/joined` | ses | "Já entrei" |
| `POST /me/discord/link-code` · `POST /me/discord/unlink` | ses | gerar código · desvincular (reconfirma a chave) |
| `GET /staff/summary` | A viewDashboard | contadores e recrutamento |
| `GET /staff/players` | A viewApplications/viewEvaluations/viewMembers | lista, filtros `PENDING_APPLICATION`/`AWAITING_RESULT`/`QUEUED`/`ALL`, busca `q` |
| `GET /staff/players/:id` | A (as 3 acima) · S viewDivisionMemberDetails | detalhe (campos conforme visibilidade) |
| `POST /staff/players/:id/application` | A decideApplications | `APPROVE`/`REJECT`/`REOPEN` |
| `POST /staff/attempts/:id/result` | A registerEvaluationResults | `APPROVED`/`REJECTED`/`ABSENT` |
| `POST /staff/players/:id/attempts` | A authorizeRetakes | nova tentativa |
| `PUT /staff/recruitment` | A toggleRecruitment | abrir/pausar |
| `GET /staff/evaluation` | A viewEvaluations | filas e vagas; cada vaga traz `hasInvite` (tem link de convite?): vaga ligada e livre **sem** link não é entregue, e a tela da equipe a marca "Sem link de convite" |
| `GET /staff/events` | A viewGlobalHistory/viewMemberHistory | histórico (`scope`) |
| `GET /manage/slots` · `PATCH /manage/slots/:id` · `POST /manage/slots/:id/release` | A manageRecruitmentSlots | vagas |
| `GET /manage/members` | A viewMembers · S viewDivisionMembers | membros (escopo no SQL) |
| `PATCH /manage/members/:id` | A changeMemberStatus · S changeDivisionMemberStatus | `{status}` **ou** `{admin}` (este só Fundador) |
| `PUT /manage/members/:id/flags` · `POST /manage/players/:id/integration` | A manageMemberFlags · S manageDivisionMemberFlags | marcações · confirmar integração |
| `POST /manage/members/:id/transfer-request` | A assignMembersToDivisions · S requestMemberTransfer | pedido (vira aviso) |
| `POST /manage/members/:id/ban-request` · `GET /manage/ban-requests` | A reviewBanRequests · S requestMemberBan | abrir · listar (`PENDING`/`ALL`) |
| `POST /manage/ban-requests/:id/review` | A reviewBanRequests | `APPROVE`/`REJECT` |
| `GET /manage/divisions` | A viewDivisionManagement · S viewDivisionMembers/viewOwnDivisionHistory | divisões (escopo) |
| `POST /manage/divisions` · `DELETE /manage/divisions/:id` | fun | criar · remover |
| `PATCH /manage/divisions/:id` | A manageDivisionCapacity/manageDivisionActivation | campos por dono (§6.5) |
| `POST /manage/divisions/move` | A assignMembersToDivisions | mover (`preview`) |
| `GET /manage/divisions/:id/events` | A viewGlobalHistory · S viewOwnDivisionHistory | histórico da divisão |
| `POST /founder/divisions/:id/leaders` · `DELETE …/leaders/:playerId` | fun | designar/remover líder |
| `PUT /founder/divisions/:id/leadership` · `POST …/leadership/rearm` | fun | registrar os 2 eleitos · rearmar gatilho |
| `GET /founder/divisions/:id/deactivation` · `POST …/deactivate` | fun | prévia · desativar (`MANUAL`/`AUTO`) |
| `GET /founder/permissions` | fun | visão geral |
| `PUT /founder/permissions/defaults` · `…/admins/:id` · `…/subadmins/:id` | fun | padrão · exceção · grant por designação |
| `GET /founder/settings` · `PATCH /founder/settings` | fun | configurações |
| `PUT /founder/admin-fields` | fun | campos pessoais liberados ao Administrador |
| `POST /founder/players/:id/discord/unlink` | fun | desvincular qualquer conta |
| `GET /notifications` · `POST /notifications/:id/read` · `…/resolve` | A viewNotifications/resolveNotifications · S resolveDivisionNotifications | central de avisos (`tab`) |
| `GET /manage/integrations/sheet` · `POST …/retry` · `POST …/resync` | A viewSheetStatus · retrySheetSync · manageIntegrations | planilha |
| `GET /manage/integrations/discord` · `POST …/retry` | A viewDiscordStatus · retryDiscordJobs | bot e tarefas |
| `GET /bot/config` | bot | interruptores (`syncEnabled`, `techLogEnabled`) |
| `GET /bot/discord/divisions` | bot | IDs criados pelo bot por divisão (lidos ao iniciar) |
| `GET /bot/discord/jobs` · `POST …/jobs/:id/complete` · `…/fail` | bot | arrendar, concluir, falhar |
| `POST /bot/discord/link/complete` | bot | confirmar vínculo |
| `POST /bot/discord/heartbeat` · `POST /bot/discord/events` | bot | batimento · eventos |

`PATCH /manage/members/:id` aceita **`status` ou `admin`, nunca os dois**. Os tipos de resposta ficam em `shared/api-types.ts`.

---

## 14. Tarefas agendadas

Três gatilhos (o plano gratuito permite 5 **por conta**); cada **invocação** tem limite próprio de **50 chamadas** (D1 incluído), por isso rodam em invocações separadas, defasadas em 1 minuto. Os textos precisam ser **iguais** em `wrangler.jsonc` e `worker/crons.ts` (há teste).

| Cron | Tarefa | O que faz |
| :-- | :-- | :-- |
| `*/5 * * * *` | `reconcile` | `fillSlots` das duas plataformas; `processWaitlist` (até 4); aviso de divisões ativas **sem líder** (até 4, pré-filtrado em SQL); gatilho de revisão de liderança; cadastros pendentes sem aviso (até 8); tarefas Discord presas em `PROCESSING` voltam à fila (ou `DEAD` após 10). Usa `countedD1` e só abre etapa cara se gastou **< 24** chamadas |
| `1,6,11,…,56 * * * *` | `processOutbox` | envia até 20 itens à planilha (§12.1) e, logo depois, as notificações push (§12.2); uma falha de um não derruba o outro |
| `0 6 * * *` (03:00 de Brasília) | `cleanup` | apaga sessões e contadores vencidos (24 h de carência); `outbox` e `discord_outbox` `SENT` > 7 dias; `DEAD` > 30 dias; códigos de vínculo vencidos há 1 h; avisos resolvidos > 90 dias. **O histórico não é apagado** |

Em produção, **só o Worker `team7ds-cron`** executa os crons (o Pages não tem Cron Triggers); em desenvolvimento, o Worker único (`worker/index.ts`) executa `fetch` e `scheduled` juntos.

---

## 15. Publicação, operação e rotina

### 15.1 Arquitetura de produção

**Endereço:** `https://team7ds.pages.dev`. Projeto **Cloudflare Pages `team7ds`** (site + API em `/api/*`) **+** Worker **`team7ds-cron`** (só as 3 tarefas agendadas, sem endereço público) **+** banco **D1 `team7ds-db`** **+** planilha Google (espelho) **+** bot do Discord numa hospedagem Node (a prevista é a FadeHost). O Pages não tem Cron Triggers, por isso o Worker de cron é separado. Os comandos abaixo são do **Windows PowerShell**, executados dentro da pasta do projeto (onde está o `package.json`).

**Ordem:** (1) preparar Node, login e ID do banco; (2) ver se já existem contas; (3) gerar segredos; (4) criar o projeto Pages; (5) migrar o banco; (6) publicar; (7) gravar os segredos e republicar o site; (8) conferir site e crons; (9) abrir o recrutamento e criar o Fundador; (10) configurar a planilha; (11) configurar o bot; (12) checklist; (13) buscadores (FRONT §14.2).

### 15.2 Preparar

```powershell
node -v          # precisa ser 22.22 ou maior
npm ci           # instala exatamente o que está no package-lock.json
npx wrangler login
npx wrangler whoami   # mostra e-mail e conta; com mais de uma conta, o deploy pergunta em qual publicar
npx wrangler d1 list  # mostra o ID do banco team7ds-db
```

Em `wrangler.jsonc`, `database_id` deve ser o ID real do `team7ds-db` (não é segredo e pode ir para o GitHub). O `npm run deploy` **se recusa** a rodar com o ID de marcação (zeros).

### 15.3 Contas existentes decidem o que se pode trocar

```powershell
npx wrangler d1 execute DB --remote --command "SELECT COUNT(*) AS contas FROM players;"
```

- **0 contas:** pode (e deve) gerar **todos** os segredos novos.
- **1 ou mais:** **não troque o `PEPPER`**; gere só `BOT_API_KEY` e `SHEETS_HMAC_SECRET` novos. Se o `PEPPER` vazou de verdade e já há contas, o caminho é apagar as contas de teste ou pedir nova senha a todos, e essa é uma decisão do Fundador.

Não use `SELECT *` em `players` nem cole resultados de consultas em chats: há dados pessoais.

### 15.4 Segredos de produção

Gere valores novos (ficam só na memória da janela do PowerShell; não a feche até terminar) e guarde os três no gerenciador de senhas com os nomes `PEPPER`, `SHEETS_HMAC_SECRET` e `BOT_API_KEY`:

```powershell
function Novo-Segredo { $b = New-Object byte[] 48; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b) }
$PEPPER = Novo-Segredo
$HMAC   = Novo-Segredo
$BOT    = Novo-Segredo
```

Para colar um valor no Apps Script ou na hospedagem do bot use `Set-Clipboard $HMAC` e `Ctrl+V`, em vez de imprimir na tela. Cada destino recebe só o que usa:

| Segredo | Pages (site + API) | Worker `team7ds-cron` |
| :-- | :-: | :-: |
| `PEPPER` | sim | — |
| `BOT_API_KEY` | sim | — |
| `SHEETS_HMAC_SECRET` | sim | sim |
| `SHEETS_WEBAPP_URL` | sim | sim |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (opcionais) | sim | sim |

`SHEETS_WEBAPP_URL` só existe depois da planilha (15.8). Grave os demais por arquivos temporários (sem quebra de linha escondida), apagados em seguida:

```powershell
# Pages (se NÃO trocou o PEPPER, retire "PEPPER = $PEPPER;")
$f = Join-Path $env:TEMP "t7ds-pages.json"
@{ PEPPER = $PEPPER; BOT_API_KEY = $BOT; SHEETS_HMAC_SECRET = $HMAC } | ConvertTo-Json | Set-Content -Path $f -Encoding ascii
npx wrangler pages secret bulk $f --project-name team7ds
Remove-Item $f

# Worker de cron
$f = Join-Path $env:TEMP "t7ds-cron.json"
@{ SHEETS_HMAC_SECRET = $HMAC } | ConvertTo-Json | Set-Content -Path $f -Encoding ascii
npx wrangler secret bulk $f --name team7ds-cron
Remove-Item $f
```

**Notificações push (opcional).** Sem as três variáveis `VAPID_*` o push fica desligado: a seção *Notificações no aparelho* nem aparece no Perfil e o resto do site funciona igual. Para ligar, gere o par de chaves **uma vez**, na sua máquina, e grave nos **dois** destinos (o site responde à inscrição e o cron faz o envio):

```powershell
node scripts/gen-vapid.mjs   # mostra VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY
$f = Join-Path $env:TEMP "t7ds-vapid.json"
@{ VAPID_PUBLIC_KEY = "COLE_A_PUBLICA"; VAPID_PRIVATE_KEY = "COLE_A_PRIVADA"; VAPID_SUBJECT = "mailto:seu-email@exemplo.com" } | ConvertTo-Json | Set-Content -Path $f -Encoding ascii
npx wrangler pages secret bulk $f --project-name team7ds
npx wrangler secret bulk $f --name team7ds-cron
Remove-Item $f
npm run deploy:site
```

A chave privada é segredo (gerenciador de senhas, nunca no Git); o `VAPID_SUBJECT` aceita `mailto:` ou `https:`. No computador de desenvolvimento use as mesmas variáveis no `.dev.vars`.

Conferir **só os nomes** (a Cloudflare nunca mostra valores): `npx wrangler pages secret list --project-name team7ds` e `npx wrangler secret list --name team7ds-cron`. Segredo novo no Pages só vale para **novos** deploys: rode `npm run deploy:site` depois de gravar.

### 15.5 Criar, migrar e publicar

```powershell
npm run pages:create        # wrangler pages project create team7ds --production-branch main
npm run db:migrate:remote   # seguro repetir; diz que não há migrações pendentes
npm run deploy              # typecheck → build → montagem de dist/pages e dist/cron (com a conferência de segredos) → Worker de cron → Pages
```

Se o nome `team7ds` estiver em uso por outra pessoa, a Cloudflare dá outro endereço (ex.: `team7ds-abc.pages.dev`): anote-o e siga 15.10 antes de continuar. **Faça backup antes de qualquer migração nova** (15.12).

Mensagens do `deploy` e o que fazer:

| Mensagem | O que fazer |
| :-- | :-- |
| `database_id de marcação (zeros)` | colar o ID real em `wrangler.jsonc` (15.2) |
| `Conferência de segredos falhou` | algo com valor de segredo entrou em `dist`: não publique; veja só os **nomes** dos arquivos listados |
| erro de login ou permissão | `npx wrangler login` de novo |
| projeto `team7ds` não encontrado | refazer `npm run pages:create` |

Se existir outro Worker publicado com os mesmos crons, tudo roda **em dobro** e o limite de 5 crons por conta é desperdiçado: mantenha só o `team7ds-cron`.

### 15.6 Conferir o site e os crons

1. A home abre com o fundo animado e o selo **ONLINE** (ou "Recrutamento fechado", normal até 15.7).
2. `https://team7ds.pages.dev/api/health` responde `{ "ok": true }`.
3. `/privacidade`, `/termos`, `/contato` e uma página inexistente (ex.: `/abc`) mostram as páginas certas; `/robots.txt`, `/sitemap.xml`, `/manifest.webmanifest` e `/sw.js` abrem (o `/sw.js` responde com `cache-control: no-cache`).
4. Cabeçalhos: `curl.exe -I https://team7ds.pages.dev/` e `curl.exe -I https://team7ds.pages.dev/login` devem mostrar `content-security-policy`, `strict-transport-security` e `x-content-type-options`; em `/login` também `x-robots-tag: noindex, nofollow`. Se este último faltar, não é grave: o site também marca `noindex` por dentro.
5. Crons: no painel, *Workers & Pages → `team7ds-cron` → Settings → Trigger Events* lista **3 horários** (`*/5 * * * *`, `1,6,11,…,56 * * * *`, `0 6 * * *`); depois de 10 minutos, os *Logs* mostram execuções sem erro. Ao vivo: `npx wrangler tail team7ds-cron` (`Ctrl+C` sai); `internalError` pede a linha do log.

### 15.7 Abrir o recrutamento e criar o Fundador

1. Cadastre-se pelo site (`/recrutamento`) com o **seu** UID do Blood Strike, apelido e senha forte. Se aparecer fechado, abra o recrutamento:

```powershell
npx wrangler d1 execute DB --remote --command "UPDATE settings SET recruitment_open = 1 WHERE id = 1;"
```

2. Torne a **sua** conta Fundador (troque `SEU_UID`, entre aspas simples). Só funciona se ainda **não houver** Fundador; "1 row" é o resultado certo, e depois de atualizar a página aparece **Gestão**:

```powershell
npx wrangler d1 execute DB --remote --command "UPDATE players SET role='ADMIN', is_founder=1, member_status='ACTIVE', application_status='APPROVED', integration_status='CONFIRMED', member_since=strftime('%s','now')*1000 WHERE uid='SEU_UID' AND NOT EXISTS (SELECT 1 FROM players WHERE is_founder=1);"
```

3. Em *Gestão › Configurações › Vagas*, ponha os links reais de convite (só domínios do Discord e do WhatsApp). **Sem link a vaga não é entregue.**
4. Ligue a verificação em duas etapas nas contas de §9.2.

### 15.8 Planilha Google (Apps Script)

A planilha é **espelho**: o banco é a fonte oficial.

1. No Google Drive, abra a planilha real do clã (abas *Membros*, *Divisões* e *Histórico*).
2. *Extensões → Apps Script*: apague o conteúdo e cole **todo** o `sheets/Code.gs`; em *Configurações do projeto*, marque "Mostrar arquivo de manifesto appsscript.json" e cole o conteúdo de `sheets/appsscript.json`.
3. *Propriedades do script → Adicionar:* nome `SHEETS_HMAC_SECRET`, valor igual ao `$HMAC` gravado na Cloudflare (**exatamente o mesmo**).
4. *Implantar → Nova implantação → Aplicativo da Web*: executar como **Eu**; acesso **Qualquer pessoa** (a proteção é a assinatura). Autorize quando o Google pedir (o aviso "app não verificado" é normal em scripts próprios: *Avançado → Acessar…*).
5. Copie a URL do aplicativo da Web (termina em `/exec`) e grave nos dois destinos:

```powershell
$URL = "COLE_AQUI_A_URL_QUE_TERMINA_EM_/exec"
$f = Join-Path $env:TEMP "t7ds-url.json"
@{ SHEETS_WEBAPP_URL = $URL } | ConvertTo-Json | Set-Content -Path $f -Encoding ascii
npx wrangler pages secret bulk $f --project-name team7ds
npx wrangler secret bulk $f --name team7ds-cron
Remove-Item $f
npm run deploy:site
```

6. Em *Gestão › Integrações* a planilha deixa de ser "Não configurada"; em até 5 minutos o cadastro aparece na aba **Membros**.

Mudou o `Code.gs`? *Implantar → Gerenciar implantações → editar → Nova versão*, senão a URL continua com o código antigo. Se o Apps Script recusar com "cabeçalho diferente", é a proteção funcionando: a linha 2 da aba precisa ter exatamente os cabeçalhos esperados (a coluna 15 é **`Ativo/Inativo✓`**).

### 15.9 Bot do Discord

**No Discord Developer Portal:** o bot precisa estar no servidor com permissão de gerenciar cargos e mensagens, e o cargo do bot precisa estar **acima** dos cargos que concede. Gere um **novo token** (*Bot → Reset Token*) se o antigo apareceu em algum lugar.

**`discord-ids.json`** (no computador; **nunca** no GitHub): copie `bot/discord-ids.example.json` para `bot/discord-ids.json` e troque todos os `REPLACE_ME` por IDs reais (Discord → Configurações → Avançado → Modo desenvolvedor; botão direito → Copiar ID). Canais das mensagens: `serverWelcome`, `clanWelcome`, `clanWelcome2`, `subadminChat`. O bot precisa das permissões **Gerenciar Cargos** e **Gerenciar Canais**, com o cargo dele **acima** dos cargos que cria. **FadeHost (plano grátis):** 256 MB de RAM, 0,25 vCPU, 1 GB de tráfego por dia (acima disso o bot pausa até 00:00 UTC) e 3 GB em `/data`; o bot só faz chamadas de saída (≈ 6 mil por dia em repouso) e **não grava IDs em disco** (as divisões criadas ficam no D1).

**Na hospedagem (caminho "enviar o código" da FadeHost):**

1. Zip **só da pasta `bot/`**, sem `node_modules` e **com** o `discord-ids.json`:

```powershell
$tmp = Join-Path $env:TEMP "t7ds-bot"
Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory $tmp | Out-Null
Copy-Item bot\package.json, bot\package-lock.json, bot\tsconfig.json, bot\discord-ids.json $tmp
Copy-Item bot\src (Join-Path $tmp "src") -Recurse
Compress-Archive -Path "$tmp\*" -DestinationPath "$env:USERPROFILE\Desktop\bot-team7ds.zip" -Force
Remove-Item $tmp -Recurse -Force
```

2. Envie o zip no painel. Comando de início: `npm start` (a hospedagem precisa rodar `npm install` antes; se houver o campo, `npm install && npm start`).
3. **Variáveis de ambiente** (no painel, nunca no zip): `DISCORD_TOKEN` (token do bot), `BOT_API_KEY` (igual ao da Cloudflare), `GUILD_ID` (ID do servidor), `API_URL` = `https://team7ds.pages.dev` (https obrigatório) e `DISCORD_IDS_PATH` = `./discord-ids.json`.
4. No console ao vivo, `node -v` precisa mostrar **22.22 ou mais** (a FadeHost não documenta a versão; se for menor, peça Node 22 LTS) e o log deve conectar ao Discord sem erro.
5. Teste: o comando `/vincular` aparece no Discord e, no site, em *Perfil*, a seção Discord tem o botão **Gerar código de vínculo**, que cria um código de 8 símbolos de uso único, válido por 10 minutos.

Se o bot ficar "conectando" sem entrar, o plano pode estar bloqueando a conexão WebSocket (só HTTPS 443 é documentado): peça à hospedagem para liberar `gateway.discord.gg:443`. O site funciona sem o bot; só os cargos e avisos automáticos ficam na fila, e o bot pega as tarefas quando voltar.

### 15.10 Endereço diferente de `team7ds.pages.dev`

Se a Cloudflare der outro endereço ou o clã passar a usar domínio próprio:

```powershell
node scripts/set-site-url.mjs https://novo-endereco.pages.dev
npm run test:all
npm run deploy:site
```

O script lê o endereço atual de `src/content/site.ts` e troca em `index.html`, `public/robots.txt`, `public/sitemap.xml` e no exemplo do bot; aceita só `https://` sem caminho. Atualize também o `API_URL` do bot e cadastre o endereço novo no Search Console (FRONT §14.6).

### 15.11 Checklist final

- `https://team7ds.pages.dev` abre e `/api/health` responde.
- `wrangler d1 list` mostra o banco e a sua conta de Fundador existe em `players`.
- `pages secret list` mostra `PEPPER`, `BOT_API_KEY`, `SHEETS_HMAC_SECRET` e `SHEETS_WEBAPP_URL`; `secret list` do cron mostra o HMAC e a URL.
- Só o Worker `team7ds-cron` existe, com 3 triggers.
- Cadastro de teste → aparece em *Gestão › Inscrições* → aparece na planilha em até 5 minutos.
- Bot online no Discord e `/vincular` funcionando; links de vaga reais preenchidos.
- Se o push foi ligado: em *Perfil › Notificações no aparelho* o botão de ativar aparece e uma conta de teste recebe o aviso genérico.
- 2FA ligado em Cloudflare, Google, Discord, GitHub e hospedagem do bot (§9.2).
- Segredos no gerenciador de senhas; `.dev.vars` com valores só de desenvolvimento.
- Search Console e Bing cadastrados (FRONT §14.2); backup feito (15.12).

### 15.12 Backup, atualização, logs e rotina

- **Backup do D1** (antes de qualquer migração e ao menos uma vez por semana):

```powershell
New-Item -ItemType Directory backups -Force | Out-Null
npx wrangler d1 export DB --remote --output "backups\team7ds-$(Get-Date -Format yyyy-MM-dd).sql"
```

  `backups/` está no `.gitignore` e tem dados pessoais: guarde em pasta privada ou criptografada, mantenha de 4 a 8 backups semanais e nunca envie ao GitHub. Restauração: `wrangler d1 export` e o **Time Travel** do D1 (painel da Cloudflare → D1 → Time Travel).
- **Atualizar o site** depois de mudar o código: `npm run test:all` e `npm run deploy`.
- **Logs:** `npx wrangler tail team7ds-cron` (crons) e o painel do Pages (API); cada requisição tem `X-Request-Id`, o mesmo que aparece em `error.requestId`, que é o dado a enviar ao pedir ajuda.
- **Estado das integrações:** telas e rotas de §13.3 (planilha: `SYNCED/PENDING/FAILED/NOT_CONFIGURED`; bot: `online/offline`, tarefas pendentes e com falha, último erro).
- **Excluir conta** (esqueceu a senha ou pediu exclusão): `scripts/delete-player.sql` (leia o cabeçalho e faça backup antes) — põe a vaga ocupada em `WAITING_RELEASE`, apaga o jogador (sessões e tentativas vão junto; eventos ficam, sem vínculo) e nunca apaga o Fundador.
- **Incidente** (suspeita de vazamento), nesta ordem: (1) trocar segredos e encerrar as sessões (apagar a tabela de sessões desloga todos); (2) trocar senhas e 2FA das contas de §9.2; (3) avisar de forma simples os jogadores afetados; (4) registrar o que houve.

| Quando | O quê |
| :-- | :-- |
| Toda semana | backup do D1; olhar *Gestão › Integrações* (planilha e Discord saudáveis) |
| Todo mês | `npm audit` sem `--force`; alertas do Dependabot; revisar a lista de Administradores e Subadmins |
| A cada trimestre | revisar quem tem acesso à Cloudflare, ao Google, ao GitHub e à hospedagem do bot |
| A cada 6 a 12 meses | rotacionar `BOT_API_KEY`, `SHEETS_HMAC_SECRET` e o token do bot |
| Sempre que alguém sair | tirar cargos e acessos no mesmo dia |

### 15.13 Problemas comuns

| Sintoma | Causa provável | Solução |
| :-- | :-- | :-- |
| Erro 500 ao cadastrar | `PEPPER` não gravado ou com caractere extra | regravar o segredo (15.4) e `npm run deploy:site` |
| Ninguém entra depois de mexer em segredo | o `PEPPER` mudou | voltar ao valor antigo (gerenciador de senhas) |
| Planilha não atualiza | `SHEETS_HMAC_SECRET` diferente entre Cloudflare e Apps Script, URL antiga ou cabeçalho da linha 2 alterado | conferir os três (15.8) e *Gestão › Integrações* |
| Bot não faz nada | `BOT_API_KEY` diferente, `API_URL` sem https ou IDs errados | conferir variáveis e o log |
| Push não chega | `VAPID_*` ausentes em um dos destinos (Pages ou cron), permissão negada no navegador ou, no iPhone, site não instalado na tela inicial | conferir os nomes com `secret list` nos dois destinos (15.4) e as condições da seção Notificações no aparelho |
| Crons duplicados | outro Worker com os mesmos crons ainda publicado | manter só `team7ds-cron` (15.5) |
| Mudei o `Code.gs` e nada mudou | faltou nova versão da implantação | 15.8 (nota final) |

### 15.14 GitHub

O deploy **não depende** do GitHub (é manual, com `npm run deploy`). O repositório traz um fluxo de **integração contínua** (`.github/workflows/ci.yml`) que, em cada *pull request* e em cada *push* na `main`, roda no Node 24: `npm ci`, `verify:files`, `typecheck`, `lint`, `format:check`, `test:all` e, no bot, `npm ci`, `typecheck` e `test`; ele só verifica, não publica. Ao subir o código: **nunca** suba `.dev.vars`, `bot/discord-ids.json`, `bot/.env`, `backups/`, `segredos/` nem `sheets/*.xlsx` (todos já no `.gitignore`). Antes do primeiro commit rode `git init`, `git add -A` e `git status`, leia a lista e **pare** se aparecer qualquer um desses arquivos. Repositório público exige as providências de §9.3.

---

## 16. Vocabulário compartilhado com o front-end

Estes nomes são **o contrato**: mudar um deles exige mudar `shared/` e o site no mesmo conjunto de alterações.

| Contrato | Onde está | Quem usa no site |
| :-- | :-- | :-- |
| Estados e códigos (`ApplicationStatus`, `AttemptState`, `MemberStatus`, `IntegrationStatus`, `SlotState`, `SheetStatus`…) | `shared/constants.ts` | tradução e cor em `src/lib/labels.ts` (DESIGN §6.4) |
| Permissões (`ADMIN_PERMISSIONS`, `SUBADMIN_PERMISSIONS`, `founder`) | `shared/constants.ts` | `me.permissions`, `me.subadminOf` → menu e rotas (FRONT §3) |
| Códigos de erro e `fields` | `worker/lib/http-error.ts` | mensagens em `src/lib/errors.ts` (FRONT §6) |
| Esquemas e limites (`LIMITS`, `applicationFormSchema`, `loginFormSchema`, `passwordSchema`) | `shared/schemas.ts` | formulários (FRONT §8) |
| Chave derivada da senha | `shared/kdf.ts` | `deriveKey` no cadastro e no login (FRONT §7) |
| Tipos de resposta (`MeResponse`, `Page<T>`, `StaffPlayerDetail`…) | `shared/api-types.ts` | `src/lib/api.ts` |
| Tipos de evento e rótulos | `shared/constants.ts`, `shared/event-labels.ts` | linha do tempo e histórico |
| Código público | `shared/code.ts` (`playerCode`/`parsePlayerCode`) | busca e exibição |
| Links permitidos | `ALLOWED_LINK_HOSTS`, `isAllowedLink` | validação de links em Configurações |
| Cookie de sessão | `__Host-t7ds_sid` / `t7ds_sid` | **invisível ao JavaScript** (`HttpOnly`): o site só descobre a sessão por `GET /api/session` |
