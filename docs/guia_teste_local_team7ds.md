# 7DS E-SPORTS — Guia de Testes Locais

> **Papel deste documento:** explicar **todos os testes que existem na aplicação**, o que cada um cobre, **como rodar** (PowerShell, Windows) e **como ler o resultado**. Não explica como o código funciona (ver `arquitetura_backend_team7ds.md` = BACK e `arquitetura_frontend_team7ds.md` = FRONT), nem como publicar (ver `INSTALL.md`). Os cenários de negócio que os testes verificam estão em `especificacao_funcional_team7ds.md` (ESPEC §21).
>
> Todos os comandos rodam **na pasta do projeto** (onde está o `package.json`), exceto onde dito.

---

## 1. Mapa das verificações

| # | Verificação | Comando | O que prova | Rede/conta |
| :-- | :-- | :-- | :-- | :-- |
| 1 | Arquivos do projeto | `npm run verify:files` | todos os arquivos esperados existem; nenhum segredo dentro do projeto | não |
| 2 | Formatação | `npm run format:check` | Prettier | não |
| 3 | Análise estática | `npm run lint` | ESLint | não |
| 4 | Tipos | `npm run typecheck` | TypeScript do Worker, de `shared/` e do site | não |
| 5 | Migrações | `node scripts/check-migrations.mjs` | migrações do zero e sobre banco antigo | não |
| 6 | **API no runtime real** | `npm test` | regras, permissões, segurança, fluxos (workerd + D1 local) | não |
| 7 | **Regras em Node** | `npm run test:node` | SQLite real + fluxos cruzados + capacidade | não |
| 8 | **Site** | `npm run test:site` | componentes, formulários, páginas (jsdom) | não |
| 9 | Tudo acima de 6–8 | `npm run test:all` | os três acima em sequência | não |
| 10 | **Bot** | `npm run test:bot` | tipos + testes do núcleo do bot | não |
| 11 | Bot de ponta a ponta simulado | `node scripts/bot-smoke.mjs` | laço real com Discord e API simulados | não |
| 12 | **Planilha** | (dentro de `npm run test:node`/Vitest) + `node scripts/fake-sheets.mjs` | `Code.gs` contra um Google simulado; servidor de planilha falsa | não |
| 13 | **Ponta a ponta (navegador)** | `npm run e2e` | roteiro completo com todos os papéis, CSP, contraste, segurança | baixa o Chromium |
| 14 | **Depuração completa** | `npm run debug:full` | roda **todas** as fases e gera relatório | tudo acima |
| 15 | Simulação de publicação | `npm run deploy:sim` | monta `dist/pages` e `dist/cron` e confere 22 itens | não |
| 16 | Carga local | `npm run stress:local` | 120 visitantes simultâneos | não |

Nada disso toca a Cloudflare, o Google ou o Discord de verdade. **O que não é coberto** está na seção 14.

---

## 2. Pré-requisitos (uma vez)

```powershell
node -v                    # v22.22 ou mais novo (recomendado v24)
npm install                # na raiz do projeto
cd bot; npm install; cd .. # dependências do bot
```

- Use `npm install` (não `npm ci`) para o E2E, para trazer o Playwright; o CI do GitHub usa `npm ci`.
- **Não rode** `npm audit fix --force`.
- O E2E baixa o Chromium na primeira execução (`npx playwright install chromium` se pedir).
- O `.dev.vars` local (segredos de desenvolvimento) é criado pelo E2E **só se não existir**; o `verify:files` avisa sobre ele de propósito (é esperado no seu computador; **nunca** vai ao Git — ver INSTALL §4).

---

## 3. Comandos do dia a dia

| Quero… | Comando |
| :-- | :-- |
| Conferir tudo antes de commitar | `npm run format:check; npm run lint; npm run typecheck; npm run test:all; npm run test:bot` |
| Corrigir a formatação | `npm run format` |
| Rodar **um** arquivo de teste | `npx vitest run --config vitest.config.ts worker/test/flow.test.ts` (troque o `--config` e o caminho conforme a suíte, §4) |
| Rodar testes com nome parecido | `npx vitest run --config vitest.site.config.ts -t "Cadastro"` |
| Ver o site | `npm run dev` → `http://localhost:5173` (site e API juntos) |
| Testar a produção dividida localmente | `npm run build` e `npm run preview:pages` (porta `8788`; usa o seu `.dev.vars`) |

Para o **desenvolvimento**, antes do primeiro `npm run dev`: `npm run db:migrate:local` (cria o banco local em `.wrangler/state`).

---

## 4. Suítes por camada

### 4.1 Estáticos

| Verificação | Detalhe |
| :-- | :-- |
| `verify:files` | confere arquivos obrigatórios (configuração, `worker/`, `shared/`, `src/`, `bot/`, `sheets/`, `scripts/`, `e2e/`, `migrations/`, `public/_headers`, páginas institucionais, etc.) e **acusa** `.dev.vars` ou segredos dentro do projeto |
| `typecheck` | três projetos TypeScript: `tsconfig.json` (Worker + shared), `tsconfig.node.json` (scripts/config) e `tsconfig.app.json` (site); `typecheck:e2e` confere os tipos do E2E |
| `lint` | ESLint 9 (`eslint.config.js`) com typescript-eslint e react-hooks |
| `format:check` | Prettier (120 colunas, aspas duplas, vírgula final) |
| `check-migrations` | aplica as 4 migrações **do zero** e **sobre um banco legado** num SQLite isolado (`node:sqlite`), e confere integridade, chaves estrangeiras, catálogos (10 vagas, `settings`) e gatilhos |

### 4.2 API no runtime Workers — `npm test` (`vitest.config.ts`, `wrangler.test.jsonc`)

Roda **dentro do `workerd`** com D1 local e migrações reais (`worker/test/setup.ts`). Arquivos em `worker/test/`:

| Arquivo | Cobre |
| :-- | :-- |
| `account.test.ts` | cadastro, login, sessão, limites, `/me` |
| `flow.test.ts` | fluxo completo: cadastro → fila → vaga → resultado → divisão |
| `permissions.test.ts` | matriz de papéis, padrão × exceção, Subadmin por divisão, **toda rota declara `permit`** |
| `founder-only.test.ts` | rotas exclusivas do Fundador recusam os demais e não mudam o banco |
| `subadmin-privacy.test.ts` | isolamento entre divisões, IDOR, campos pessoais e ID do Discord nunca expostos |
| `divisions.test.ts`, `division-deactivation.test.ts` | alocação, rodízio, espera, mover, desativação (manual/automática) |
| `concurrency.test.ts` | corridas: duas decisões simultâneas, vaga única, capacidade |
| `bot.test.ts` | rotas do bot: arrendar, concluir, falhar, vínculo, batimento, eventos |
| `sheet.test.ts` | montadores e envio à planilha (itens, assinatura, falha e recuperação) |
| `cron.test.ts`, `ops.test.ts` | `reconcile`, limpeza e operações |
| `hardening.test.ts` | origem (CSRF), corpo, cabeçalhos, cookie, erros sem texto de banco |
| `secrets.test.ts` | nenhum segredo ou dado de acesso em respostas, logs ou código |

### 4.3 Regras em Node — `npm run test:node` (`vitest.node.config.ts`)

SQLite **real** (`node:sqlite`) com um *shim* do D1 (`d1-shim.ts`) e as migrações reais. Arquivos em `worker/test-node/`: `rules`, `permissions`, `services`, `migration`, `notifications`, `discord`, `cross-flow`, `crons` (inclui a igualdade `wrangler.jsonc` × `worker/crons.ts`) e **`capacity`** (o teste **falha** se um ciclo de cron passar de 50 chamadas ao D1 ou varrer tabela inteira — ver STACK §6).

### 4.4 Site — `npm run test:site` (`vitest.site.config.ts`, jsdom)

`src/lib/{api,labels}.test.ts`, `src/lib/permissions.test.tsx`, `src/components/common/{DataTable,ConfirmDialog,StatusBadge}.test.tsx`, `src/components/fx/fx.test.tsx`, `src/features/account/{LoginForm,ApplyForm}.test.tsx`, `src/pages/{Home,Dashboard}.test.tsx`, `src/pages/staff/ApplicationDetail.test.tsx` e **`src/pages/legal/Legal.test.tsx`** (Privacidade, Termos e Contato). A API é um **`fetch` falso** (`mockApi`): chamar uma rota sem resposta definida **falha o teste** (FRONT §12).

### 4.5 Bot — `npm run test:bot` (= `cd bot; npm run typecheck; npm test`)

`bot/src/core/core.test.ts`: IDs de cargos/canais (`parseIds`), executor (reconciliação, expulsão, mensagens), laço (arrendar, concluir, falha com código fixo, backoff), eventos do portão, comando `/vincular`. **Não usa o Discord real.**

### 4.6 Planilha

- **`sheets/code.test.ts`**: roda o **mesmo `Code.gs`** que vai ao Apps Script contra o Google simulado de `sheets/fake-google.ts` (apóstrofo de texto literal, fórmulas, limites, registro de gravações). Prova: HMAC e janela de 5 min, cabeçalhos da linha 2, **coluna O = `Ativo/Inativo✓`** (o cabeçalho antigo `Situação` é **recusado** e nada é gravado), só células próprias, só o que mudou, histórico só acrescenta, anti-fórmula, UID repetido, limite de 9195 linhas.
- **`scripts/fake-sheets.mjs`**: sobe uma **planilha falsa** em `http://localhost:8788` com a estrutura real; use com o `npm run dev` para ver as três abas (§9).

---

## 5. Teste de ponta a ponta (E2E) — `npm run e2e`

Playwright em **Chromium**, contra o **build de produção** com CSP ligada, com banco **limpo e isolado** (`.wrangler/e2e-state`; o seu banco de desenvolvimento e o seu `.dev.vars` não são tocados).

```powershell
npm run e2e                 # build de produção + CSP (recomendado)
$env:E2E_DEV = "1"; npm run e2e   # servidor de desenvolvimento (sobe mais rápido)
npm run e2e -- --headed     # mostra o navegador
npm run e2e -- --grep "#07" # só um passo (os passos dependem dos anteriores!)
npm run e2e:relatorio       # abre o relatório navegável
```

O que faz: cria `.dev.vars` só se não existir → recria o banco de teste e aplica as migrações → monta o build e sobe `http://127.0.0.1:5199` → roda os testes → escreve `e2e-results/RELATORIO.md` e `results.json`. **Para pedir ajuda, envie só esses dois arquivos** (a pasta `e2e-results/artefatos` pode passar de 200 MB).

| Arquivo | Conteúdo |
| :-- | :-- |
| `00-validacao-do-cadastro.spec.ts` | #02 (campos inválidos) e #03 (sem contato) — independentes entre si |
| `01-roteiro.spec.ts` | roteiro **em ordem**: #01 home do visitante; #04 cadastro correto; #05 UID repetido; #06 bloqueio por tentativas; preparação (links das vagas, divisão "Alfa"); #07 aprovar cadastro; #08 escolher plataforma e receber vaga (a próxima conta fica na fila); #09 "Já entrei"; #10 resultado "Aprovado"; #11 liberar vaga; #12 reprovar + nova tentativa; Administrador e Subadmin; #13 mover (não cabe); #14 mover (cabe); #15 banimento em duas etapas; #16 recém-designados sem poder; #17/#17b permissões e campo pessoal; #18 pausar recrutamento; #19 Integrações; `[fim]` estado final do banco |
| `02-extras.spec.ts` | funções de cada papel fora do roteiro: painel/perfil/sair, guardas de rota (incluindo que **`/regras` não existe**), Administrador (reprovar/reabrir/aprovar; histórico sem Sistema), Fundador (membros, divisões, configurações, integrações, histórico) |
| `03-visual-e-acessibilidade.spec.ts` | #20 tema Claro/Escuro/Sistema e **contraste WCAG 2.2** de todas as telas (incluindo `/privacidade`, `/termos`, `/contato`); #21 só teclado e `Esc`; #22 sem rolagem lateral de 320 a 2560 px; #23/#23b animações ligadas por padrão e "Reduzir animações"; regressões do vídeo de 11/11 |
| `04-seguranca.spec.ts` | origem (CSRF), corpo, cabeçalhos/cookie/CSP, matriz de permissões, injeção de SQL, XSS, limites e senha derivada no navegador |
| `helpers/watch.ts` | o **"detetive"**: reprova qualquer erro/aviso de console, exceção, violação de CSP, requisição falha ou HTTP 4xx/5xx **não provocado** |
| `helpers/contrast.ts`, `db.ts`, `seed.ts`, `api.ts`, `session.ts`, `ui.ts`, `env.ts` | auditoria de contraste, atalhos no banco de teste e utilitários |

Observações:

- A única resposta 4xx tratada como normal é a recusa anônima de sessão; nos testes que provocam outros 4xx de propósito, o detetive é liberado.
- O limite de 10 cadastros/hora é limpo entre os passos e testado à parte.
- **Estado atual:** a entrega de 04/12/2026 informa **58/58** testes passando (build de produção, CSP ligada, 4,4 min). O `e2e/README.md` ainda traz uma seção "Estado após a migração dos papéis" dizendo que a suíte não havia sido rodada: **está desatualizada**; rode `npm run e2e` no seu computador para confirmar e atualize aquela seção.
- Roteiros ainda **sem cobertura E2E** (cobertos só por testes de Worker/Node): notificações, vínculo do Discord, fila de espera de divisão e revisão de liderança.

---

## 6. Segurança e capacidade (onde estão os testes)

| Tema | Onde |
| :-- | :-- |
| CSRF, corpo, cabeçalhos, cookie, erros sem texto de banco | `worker/test/hardening.test.ts`, `e2e/tests/04-seguranca.spec.ts` |
| Permissões, IDOR, privacidade do Subadmin, Fundador exclusivo | `worker/test/{permissions,subadmin-privacy,founder-only}.test.ts` |
| Nenhum segredo em respostas/logs/código | `worker/test/secrets.test.ts`; `assemble-deploy` e `deploy:sim` (nenhum segredo em `dist`) |
| Injeção de SQL, XSS, curingas de busca | E2E `04-seguranca` |
| Senha derivada no navegador | `ApplyForm.test.tsx`, E2E `04-seguranca` |
| Limites de chamadas ao D1 por ciclo | `worker/test-node/capacity.test.ts` |
| Assinatura e janela da planilha | `sheets/code.test.ts`, `worker/test/sheet.test.ts` |

---

## 7. Depuração completa — `npm run debug:full`

Executa **todas** as fases independentes, **mesmo que alguma falhe**, e escreve `e2e-results/RELATORIO.md`, `results.json` e `logs/`. Não conserta nada e **nunca conta como sucesso o que não rodou**.

```powershell
npm run debug:full         # tudo (leva vários minutos, inclui o E2E)
npm run debug:full:quick   # pula as fases lentas (E2E), com justificativa no relatório
```

Fases (`id`): `files`, `migrations`, `format`, `lint`, `typecheck`, `typecheck-e2e`, `test-worker`, `test-node`, `test-site`, `bot`, `bot-smoke`, `build`, `deploy-dry-run`, `e2e`.

Estados: **PASSED** (passou) · **FAILED** (falhou) · **BLOCKED** (dependência faltando ou fase anterior falhou) · **SKIPPED** (dispensada de propósito) · **NOT_RUN** (devia rodar e não rodou).
**Código de saída:** `0` = tudo obrigatório passou · `1` = alguma fase falhou · `2` = nenhuma falhou, mas há fase obrigatória bloqueada/não executada.

---

## 8. Simulação de publicação — `npm run deploy:sim`

Roda `scripts/deploy-sim.mjs`: monta (se preciso) `dist/pages` e `dist/cron` e confere **22 itens**, entre eles: o Pages tem `_worker.js`, `_routes.json` só com `/api/*`, `wrangler.jsonc` gerado com o binding `DB` e `compatibility_date`; o Worker de cron tem os **3 crons**, `workers_dev` e `preview_urls` desligados e **nenhum** `fetch` público útil; **nenhum arquivo de segredo, source map ou valor do `.dev.vars`** em `dist/pages` ou `dist/cron`; `_headers` com CSP presente. Aparece um **AVISO** enquanto o `database_id` ainda for o de desenvolvimento (zeros) — troque pelo ID real **antes** do deploy (INSTALL §5).

---

## 9. Testando a planilha localmente (sem Google)

1. Em `.dev.vars` (cópia de `.dev.vars.example`) ponha `SHEETS_WEBAPP_URL=http://localhost:8788/exec` e um `SHEETS_HMAC_SECRET` (o mesmo será lido pelo script).
2. Terminal 1: `node scripts/fake-sheets.mjs` (abre `http://localhost:8788` com as abas **Membros**, **Divisões** e **Histórico**).
3. Terminal 2: `npm run dev`. Cadastre/decida pessoas; **o envio ocorre a cada ~5 min** (cron) — para testar rápido, use o botão de **reenviar tudo** em Gestão › Integrações (como Fundador).
4. Para provar a falha: pare o `fake-sheets`; o estado vira **Com falha** e volta ao normal ao reiniciá-lo.

---

## 10. Testando o bot localmente

- **Sem Discord:** `node scripts/bot-smoke.mjs` — sobe o laço real com Discord e API simulados, entrega uma tarefa de cada tipo e confere cargos, mensagem, conclusão e **falha com código fixo**. Saída 0 = ok (exige Node ≥ 22.18).
- **Com Discord de teste** (servidor seu, bot seu): siga INSTALL §9 e rode `cd bot; npm start` com `API_URL` apontando ao seu `npm run dev` **por HTTPS** (o bot exige `https`; para teste local use o endereço do `preview:pages` publicado atrás de um túnel, ou publique primeiro e teste contra o `pages.dev`). Verifique: bot online; `/vincular` funcionando; cargo ajustado ao aprovar alguém; mensagem no chat da divisão.

---

## 11. Carga local — `npm run stress:local`

```powershell
npm run build
$env:E2E_PORT = "5199"; node scripts/stress-local.mjs 120 10   # 120 simultâneos × 10 rodadas
```

Mede latência e erros de `/`, `/api/health`, `/api/session` (visitante e logado), `/api/public/status`, `/api/me`, `/api/me/events` contra o build de produção no `workerd` local. **Limites desta medição:** máquina local, sem rede real, sem o limite de CPU da Cloudflare e sem D1 remoto — serve para achar **erros e travamentos** e comparar versões, **não** para prometer latência de produção. Resultado de referência (120 simultâneos × 7 rotas × 1.200 pedidos): **0 erros**; p50 ≈ 0,2 s nas rotas públicas e ≈ 1,4 s nas de jogador logado (PBKDF2 não roda no servidor; o custo é o banco local).

---

## 12. Teste manual passo a passo

Para quem prefere **ver o site funcionando à mão** antes de publicar (ou para repetir um passo que o E2E acusou). Nada aqui usa a Cloudflare, o Google ou o Discord reais, e nada custa dinheiro. Use **duas janelas**: uma normal (Fundador/Administrador) e uma anônima (candidato).

### 12.1 Preparar (uma vez)

```powershell
npm install
function Novo-Segredo { $b = New-Object byte[] 48; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b) }
@"
PEPPER=$(Novo-Segredo)
SHEETS_HMAC_SECRET=$(Novo-Segredo)
BOT_API_KEY=$(Novo-Segredo)
SHEETS_WEBAPP_URL=
"@ | Set-Content -Path .dev.vars -Encoding ascii
npm run db:migrate:local
npx wrangler d1 execute DB --local --command "UPDATE settings SET recruitment_open = 1 WHERE id = 1;"
npm run dev
```

- **Use exatamente `-Encoding ascii`:** o PowerShell 5 grava um caractere invisível no começo do arquivo com outras codificações e o primeiro segredo (`PEPPER`) deixa de ser lido (sintoma: erro 500 ao cadastrar). Confira com `Get-Content .dev.vars` (4 linhas, 3 com valor).
- `PEPPER` trocado depois de criar contas = ninguém entra mais (apague `.wrangler\state` e recomece).
- `http://localhost:5173` deve mostrar a home com o fundo animado e o selo **ONLINE**; o `npm run dev` **não** aplica os cabeçalhos de segurança (a CSP é testada em §12.5). Parar: `Ctrl + C` (se mudar o `.dev.vars`, pare e rode de novo).

### 12.2 Contas de teste

Cadastre **pelo site** (`/recrutamento`); UID de 8 a 12 dígitos, nick de 3 a 12 caracteres, senha com letra e número (use `Teste1234`). Para cadastrar a próxima, saia (Perfil › Sair) ou use a janela anônima. Use WhatsApp, Discord e "os dois" em contas diferentes.

| Conta | UID | Nick | Para quê |
| :-- | :-- | :-- | :-- |
| 1 | `10000001` | `Fundador` | virar **Fundador** |
| 2 | `10000002` | `Administrador` | virar **Administrador** |
| 3 | `10000003` | `Admin` | segundo Administrador (permissões diferentes) |
| 4 | `10000004` | `Candidato1` | fluxo completo |
| 5 | `10000005` | `Candidato2` | testa a fila |

### 12.3 Fundador e Administradores

O primeiro **Fundador** não tem tela (de propósito); faz-se no banco, **uma vez**:

```powershell
npx wrangler d1 execute DB --local --command "UPDATE players SET role='ADMIN', is_founder=1, member_status='ACTIVE', application_status='APPROVED', integration_status='CONFIRMED', member_since=strftime('%s','now')*1000 WHERE uid='10000001' AND NOT EXISTS (SELECT 1 FROM players WHERE is_founder=1);"
```

"1 row" afetada = certo (0 = já existe um Fundador). Atualize a página: aparece **Gestão** no cabeçalho.

**Administradores — dois caminhos:** (A, recomendado) pelo fluxo real: aprove a conta 2 em *Gestão › Inscrições*, registre **Aprovado** e confirme a integração; depois, em *Gestão › Membros*, use **Dar Administrador** (só o Fundador vê). (B, atalho) no banco:

```powershell
npx wrangler d1 execute DB --local --command "UPDATE players SET member_status='ACTIVE', application_status='APPROVED', integration_status='CONFIRMED', member_since=strftime('%s','now')*1000, role='ADMIN' WHERE uid IN ('10000002','10000003');"
```

Um Administrador **nasce sem nenhuma permissão**: em *Gestão › Permissões* libere o padrão global ou exceções por pessoa. Para testar **Subadmin**: *Gestão › Divisões* → designar (até 2 por divisão) → *Permissões* → ligar as permissões daquela divisão. Depois de mudar um cargo, quem estava logado deve **atualizar a página** (o site guarda as permissões por até 30 s; o servidor vale na hora).

### 12.4 Roteiro de 23 itens

**Preparação** (*Configurações › Vagas*): as 10 vagas vêm **sem link** e sem link a vaga **não é entregue**. Ponha links de mentira nas primeiras vagas (`https://discord.gg/teste1`, `https://chat.whatsapp.com/teste1`; só esses domínios são aceitos) e **Salvar**. Nas telas, **Confirmar liberação** é o botão de liberar a vaga.

| # | O que fazer | O que deve acontecer |
| :-- | :-- | :-- |
| 1 | Home deslogado | fundo animado visível; cabeçalho só com **Início** e **Recrutamento**; "ENTRE AGORA" ao lado de "VER REGRAS"; 10 regras na própria página; só TikTok e Instagram; rodapé com Privacidade, Termos e Contato |
| 2 | Cadastrar com UID de 7 dígitos, nick de 2 letras, senha só com letras | erros junto de cada campo; nada é enviado |
| 3 | Cadastrar sem nenhum contato | "Preencha pelo menos um dos dois meios de contato." |
| 4 | Cadastrar a conta 4 corretamente | vai a `/painel` com "Cadastro recebido com sucesso!" |
| 5 | Repetir o UID 10000004 | "Este UID já tem cadastro." junto do campo |
| 6 | Sair e errar a senha **10 vezes** (mesmo UID) | da 11ª em diante, "Muitas tentativas…" com minutos; **pare aqui** (veja §13) |
| 7 | Fundador: *Gestão › Inscrições* → abrir a conta 4 → **Aprovar** | o candidato passa a ver a avaliação |
| 8 | Conta 4 escolhe a plataforma (se "os dois") | recebe a vaga e **Abrir convite**; a conta 5, aprovada depois, fica **na fila** com posição |
| 9 | Conta 4 clica **Já entrei** | "Equipe avisada"; aparece "Já entrei ✓" em *Gestão › Avaliações* |
| 10 | Fundador: **Registrar resultado** da conta 4 (Aprovado) | vira membro; a vaga fica "Aguardando liberação" |
| 11 | **Confirmar liberação** da vaga | a conta 5 (fila) recebe a vaga sozinha |
| 12 | Resultado "Reprovado" na conta 5 → **Autorizar nova tentativa** | tentativa nº 2 entra na fila |
| 13 | *Gestão › Divisões*: criar "Alfa" (capacidade 1) e **mover** 2 integrantes | a **prévia** diz que não cabe; confirmar fica desabilitado; ninguém é movido |
| 14 | Mover 1 integrante e confirmar | ocupação "1/1"; o painel do jogador mostra a divisão |
| 15 | *Gestão › Membros*: **Pedir banimento** da conta 4 → *Gestão › Banimentos*: **Aprovar banimento** | a conta 4, logada em outra janela, cai para o login; ao entrar: "Acesso bloqueado" |
| 16 | Administrador sem permissões: abrir Gestão | não vê nada além do que foi liberado; campos pessoais "Oculto" quando não liberados |
| 17 | Fundador: *Configurações › Campos visíveis ao Administrador*: marcar 1 campo | só o Fundador vê a seção; o Administrador passa a ver aquele campo e só ele |
| 18 | *Gestão › Resumo*: pausar o recrutamento | visitante vê "Recrutamento fechado"; `/recrutamento` sem formulário |
| 19 | *Gestão › Integrações* | planilha "Não configurada" e boas-vindas "Ainda sem envio" (normal) |
| 20 | Tema: Claro, Escuro, Sistema | sem "piscar" ao recarregar; legível nos dois |
| 21 | Só teclado (`Tab`, `Enter`, `Esc`) na home, no cadastro e num diálogo | foco sempre visível; `Esc` fecha e o foco volta ao botão |
| 22 | Diminuir a janela até ~360 px | sem rolagem lateral; tabelas viram cartões; menu vira gaveta |
| 23 | Windows › Acessibilidade › Efeitos visuais: desligar animações; recarregar | **as animações do site continuam ligadas** (decisão do dono): para pará-las use o menu de tema → "Reduzir animações" |

### 12.5 Com as proteções de produção (CSP) ligadas

```powershell
npm run build
npm run preview
```

Abra o endereço mostrado, abra o Console (`F12`) e percorra o site: **nenhum** erro vermelho de "Content Security Policy" e, com o visitante deslogado, **nenhuma** linha vermelha (o site pergunta `/api/session`, que responde 200). Extensões do navegador (ex.: Console Ninja) podem acrescentar mensagens que não são do site: teste em janela anônima sem extensões.

### 12.6 Usar a API sem o site

A API nunca recebe a senha, e sim a **chave derivada** dela. Gere a chave (a senha é pedida no terminal e não aparece) e cadastre:

```powershell
node scripts/derive-key.mjs 10000001
$body = '{"name":"Fulano","age":20,"gamePlatform":"PC","commPlatform":"DISCORD","nick":"Fulano","uid":"10000001","key":"COLE_A_CHAVE","discordDisplay":"Fulano","discordUsername":"fulano","website":""}'
curl.exe -i -X POST http://localhost:5173/api/applications -H "Content-Type: application/json" -H "Origin: http://localhost:5173" -d $body
```

A resposta traz o cookie de sessão. A rota do bot sem Discord: `curl.exe -s http://localhost:5173/api/bot/config -H "Authorization: Bearer COLE_O_BOT_API_KEY"` devolve as boas-vindas e os interruptores; **sem** o cabeçalho (ou com chave errada) dá **403 `FORBIDDEN`**.

### 12.7 Roteiro de 15 minutos depois do deploy


Faça **depois** do deploy (INSTALL §15), com uma **conta de teste**:

1. Abra o `https://team7ds.pages.dev` (ou seu domínio): início, `/privacidade`, `/termos`, `/contato` abrem; só TikTok/Instagram aparecem.
2. Cadastre-se com dados de teste (UID de 8–12 dígitos). Deve entrar em "Meu processo".
3. Como Fundador: **Gestão › Inscrições** → aprovar. O candidato escolhe a plataforma (se "Ambos") e recebe a vaga.
4. Registrar **Aprovado** → o candidato vira membro com divisão; a vaga fica "Aguardando liberação" → **liberar**.
5. Conferir **Gestão › Integrações**: planilha **Sincronizado** (até 5 min) e bot **online**; a linha apareceu em `Membros`.
6. `/vincular` no Discord com o código da página; cargos ajustados; mensagem de boas-vindas.
7. Pedir e aprovar um banimento de uma conta de teste; confirmar que ela perde acesso.
8. Trocar tema e testar com o teclado; abrir no celular.
9. `npx wrangler tail --name team7ds-cron` e o painel do Pages **sem erros 500** durante o roteiro.

---


## 13. Como ler resultados e problemas comuns

| Sintoma | Causa provável | O que fazer |
| :-- | :-- | :-- |
| `verify:files` aponta `.dev.vars` | arquivo local de segredos | esperado no seu computador; **não** versionar |
| `Rota sem resposta no teste: GET /api/...` | o teste do site chamou uma rota sem `mockApi` | adicionar a rota no teste |
| `test` (Workers) falha no início | migrações ou `wrangler.test.jsonc` inconsistentes | `node scripts/check-migrations.mjs` |
| `capacity.test.ts` falha | um ciclo passou de 50 chamadas ao D1 ou varreu tabela | revisar a consulta nova (BACK §14) |
| E2E: "violação de CSP" | script ou estilo inline novo | mover para arquivo externo (a CSP não permite inline) |
| E2E: contraste < 4,5:1 | cor nova fora dos tokens | usar tokens (DESIGN §3.1) |
| `deploy:sim` falha em "segredo em dist" | `.dev.vars` ou mapa de código no build | rodar `npm run build` de novo (o `assemble-deploy` limpa) |
| `deploy:sim` AVISO de `database_id` | ainda é o de zeros | INSTALL §5 |
| Playwright não acha o navegador | Chromium não instalado | `npx playwright install chromium` |
| Erro 500 ao cadastrar no local / `PEPPER` | `.dev.vars` ausente, na pasta errada ou gravado com BOM | refaça §12.1 com `-Encoding ascii` e reinicie o `npm run dev` |
| Site diz "Recrutamento fechado" no local | faltou abrir o recrutamento ou o banco é outro | rode o `UPDATE settings …` do §12.1 e reinicie |
| "UID ou senha incorretos" numa conta recém-criada | o `PEPPER` mudou depois do cadastro | zere o banco: `Remove-Item -Recurse -Force .wrangler\state` e refaça §12.1 |
| "Muitas tentativas" ao testar o limite | é o limite funcionando (10 por UID e rede em 15 min) | `npx wrangler d1 execute DB --local --command "DELETE FROM throttle;"` |
| Vaga não é entregue ao candidato | vaga sem link ou plataforma desligada em Configurações | §12.4 (preparação) |
| Cargo novo não aparece | permissões em cache por até 30 s | atualize a página |
| Fundo parado e rolagem "dura" | o menu de tema está em "Animações: reduzidas" | escolha **Ligar** (fica salvo em `t7ds-motion`) |
| Erro estranho em qualquer fase | — | rode `npm run debug:full` e envie só `RELATORIO.md` e `results.json` (sem segredos) |

---

## 14. O que os testes **não** cobrem

- **Deploy real** na Cloudflare (`wrangler pages deploy`), a **aplicação dos bindings D1 no Pages** pela configuração gerada, o nome `team7ds` livre no `pages.dev` e a **execução dos crons em produção**.
- **Google real** (Apps Script e Sheets): só o simulado. Na primeira ligação, use uma **cópia** da planilha (INSTALL §8).
- **Discord real** e **hospedagens de bot**: só simulações.
- Outros navegadores além do **Chromium** (conferir à mão: INSTALL §12).
- Revisão jurídica das páginas de Privacidade e Termos (`src/content/legal.ts`): é do dono do clã.
