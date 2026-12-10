# Subir o Team7DS no GitHub: passo a passo

Dec 4, 2026 · @Adriana Tx9

São 20 pull requests, um por conjunto de arquivos, todos com os mesmos comandos; o único push direto na main é o commit inicial, e cada conjunto abre o pull request logo depois do push da sua branch.

## 1. Antes de começar

Você precisa do Git, do GitHub CLI (`gh`) e de uma conta no GitHub; todos os comandos abaixo são para o PowerShell do Windows, de preferência o 7, porque o 5.1 às vezes estraga acentos em mensagens de commit.

```powershell
winget install --id Git.Git -e
winget install --id GitHub.cli -e
winget install --id Microsoft.PowerShell -e
```

Feche o terminal, abra de novo (digite `pwsh` para entrar no PowerShell 7) e confira:

```powershell
git --version
gh --version
```

Entre na sua conta do GitHub pelo navegador (escolha GitHub.com, depois HTTPS, depois "Login with a web browser"):

```powershell
gh auth login
```

Diga ao Git quem é você. Use o e-mail da sua conta GitHub (ou o endereço `noreply` que aparece em GitHub > Settings > Emails, se quiser esconder o seu):

```powershell
git config --global user.name "Seu Nome"
git config --global user.email "seu-email@exemplo.com"
git config --global init.defaultBranch main
git config --global core.autocrlf false
git config --global pull.rebase false
```

O `core.autocrlf false` evita que o Windows troque o fim de linha dos arquivos; o `.gitattributes` do passo seguinte fecha essa regra dentro do projeto.

Daqui em diante, onde estiver `SEU_USUARIO`, escreva o seu nome de usuário do GitHub.

## 2. Preparar a pasta e criar o repositório

A ideia é deixar todos os arquivos na mesma pasta, ainda sem versionar, e ir entregando ao Git um conjunto por vez com `git add` por caminho; por isso o `git add .` fica proibido até o fim.

**2.1 Pasta do projeto.** Extraia o `team7ds.zip` em uma pasta sem acentos nem espaços e entre nela:

```powershell
cd C:\dev\team7ds\team7ds
Get-ChildItem -Name
```

Você deve ver as pastas `bot`, `docs`, `e2e`, `migrations`, `public`, `scripts`, `shared`, `sheets`, `src` e `worker`, e arquivos como `README.md`, `package.json` e `wrangler.jsonc`. Não deve existir `.git` nem `node_modules`. Este zip não traz `.dev.vars`; se você copiar o seu para esta pasta, tudo bem: o `.gitignore` o esconde do Git e este guia nunca usa `git add .`, então ele não é versionado (a prova está no passo 2.6).

**2.2 Documentos.** O zip já traz o `README.md` (identidade do clã) na raiz e os oito documentos em `docs/`. Confira:

```powershell
Get-ChildItem -Name docs
```

Devem aparecer seis arquivos `*_team7ds.md` (as duas arquiteturas, a especificação funcional, o guia de design, o guia de teste local e a stack) e os dois guias, que na versão 1.0.0 ficavam em `docs/` com nomes com espaços (hoje estão em `docs/deploy/`, veja a seção 11). Nomes com espaços, nos comandos, vêm sempre entre aspas. O zip não traz o `INSTALL.md`, e a versão antiga dele descreve a publicação por `wrangler deploy` em `workers.dev`, que o projeto trocou pelo Cloudflare Pages (`team7ds.pages.dev`); por isso este guia não o versiona, e deixei um commit opcional no conjunto 2 caso você tenha uma versão atualizada. Use sempre o `git add` por caminho deste documento, nunca `git add -A`.

**2.3 Regra de fim de linha do projeto:**

```powershell
Set-Content -Path .gitattributes -Encoding ascii -Value "* text=auto eol=lf"
```

**2.4 Criar o repositório local e o remoto (privado, vazio):**

```powershell
git init -b main
gh repo create team7ds --private --description "Site de recrutamento e gestão do clã 7DS E-SPORTS (Blood Strike)" --source=. --remote=origin
```

O repositório fica privado de propósito: o código não tem segredos, e o `README.md` contém o link de convite do Discord. Se um dia você tornar o repositório público, tire esse link do README antes, senão qualquer pessoa entra no servidor sem passar pelo recrutamento.

**2.5 Commit inicial direto na main** (o único de todo o processo):

```powershell
git add .gitignore .gitattributes README.md
git status
```

O `git status` deve mostrar só esses três arquivos em verde ("Changes to be committed") e todo o resto em vermelho como "Untracked files". Se algo mais estiver em verde, rode `git restore --staged .` e repita o `git add`. Depois:

```powershell
git commit -m "chore: commit inicial com README, .gitignore e .gitattributes"
git push -u origin main
```

Confira no navegador, em `https://github.com/SEU_USUARIO/team7ds`, que a página mostra o README do clã.

**2.6 Confirmar que o `.dev.vars` está protegido.** Este é o passo que impede o vazamento dos seus segredos locais:

```powershell
git check-ignore -v .dev.vars
git status --short
```

O primeiro comando deve imprimir uma linha que começa com `.gitignore:` e termina com `.dev.vars`. O segundo não pode listar `.dev.vars` (nem `node_modules`). Se o primeiro não imprimir nada, pare e não continue: o arquivo seria versionado. Em nenhum momento use `git add .`, `git add -A` ou `git add -f`.

## 3. O ciclo padrão de cada conjunto

Todo conjunto repete os mesmos sete passos, e o pull request nasce no passo 5: depois que todos os commits do conjunto estão prontos e a branch foi enviada, e antes de qualquer merge na main. O próximo conjunto só começa depois que o anterior foi mesclado e a sua main local foi atualizada.

```powershell
# 1. voltar para a main atualizada
git switch main
git pull

# 2. criar a branch do conjunto
git switch -c TIPO/NOME-DA-BRANCH

# 3. para cada commit do conjunto: adicionar só os caminhos dele, conferir e commitar
git add CAMINHO1 CAMINHO2
git status --short
git commit -m "tipo(escopo): mensagem"

# 4. enviar a branch ao GitHub
git push -u origin TIPO/NOME-DA-BRANCH

# 5. abrir o pull request (aqui ele nasce)
gh pr create --base main --title "TÍTULO" --body "DESCRIÇÃO"

# 6. conferir e mesclar
gh pr view --web
gh pr merge --merge --delete-branch

# 7. atualizar a main local
git switch main
git pull
```

No passo 3, o `git status --short` mostra `A` (verde) nos arquivos que entram neste commit e `??` nos que ainda não foram entregues; se aparecer `A` em algo que não é do commit, tire com `git restore --staged CAMINHO` antes de commitar. No passo 6, o `gh pr view --web` abre a página do pull request: olhe a aba "Files changed" e confirme que só aparecem os arquivos do conjunto; depois o `gh pr merge` faz o merge e apaga a branch.

Pelo navegador, o mesmo passo 5 e 6 é: botão "Compare & pull request" > "Create pull request" > "Merge pull request" > "Confirm merge" > "Delete branch".

**Convenções usadas em todo o guia**

- Branch: `tipo/assunto-em-minúsculas`, com `chore/` para configuração, `docs/` para documentação, `feat/` para funcionalidade, `test/` para testes e `ci/` para automação.
- Commit: `tipo(escopo): o que foi adicionado`, em português e no presente ("adiciona", "configura").
- Merge: "merge commit" (`--merge`), que mantém os commits da branch no histórico. Veja o resultado com `git log --oneline --graph`.
- Acentos nas mensagens: depois do primeiro commit, rode `git log -1`; se os acentos saírem quebrados, você está no PowerShell 5.1: abra o 7 (`pwsh`) e refaça com `git commit --amend -m "..."`.

**O que esperar até o conjunto 18.** Os conjuntos se referem uns aos outros (o Worker importa `shared/`, o site importa o Worker, e o `tsc` confere tudo junto), então o projeto só compila inteiro quando o conjunto 18 entrar. Por isso não rode `npm run typecheck` nem os testes no meio do caminho; a conferência completa está na seção 9.

## 4. Mapa dos 20 conjuntos

A ordem vai das fundações para o que depende delas: configuração, documentos, contrato compartilhado, banco, Worker, integrações, testes do Worker, site, e por fim scripts, E2E e CI. Conferi por script que cada um dos 329 arquivos do zip mais recente pertence a exatamente um conjunto; o `.gitignore` e o `README.md` entram no commit inicial.

| Nº | Branch | O que entra | Arquivos |
| --- | --- | --- | --- |
| 1 | `chore/configuracao-base` | package.json (com os scripts de build e deploy), TypeScript, Vite, Vitest, ESLint, Prettier, Wrangler, modelo de segredos | 17 |
| 2 | `docs/documentacao-do-projeto` | os oito documentos de `docs/`, incluindo os guias de deploy e de segurança | 8 |
| 3 | `feat/contrato-compartilhado` | `shared/` (constantes, esquemas, chave KDF, tipos da API) | 8 |
| 4 | `feat/banco-de-dados` | `migrations/`, `drizzle.config.ts`, `worker/db/` | 14 |
| 5 | `feat/worker-nucleo` | `worker/lib/`, `worker/middleware/`, manipuladores e as três entradas (desenvolvimento, Pages e crons) | 27 |
| 6 | `feat/conta-e-recrutamento` | módulos `account` e `recruitment` | 3 |
| 7 | `feat/avaliacao-e-vagas` | módulo `evaluation` (fila e vagas) | 3 |
| 8 | `feat/divisoes-e-membros` | módulos `divisions` e `members` | 4 |
| 9 | `feat/gestao-permissoes-e-avisos` | módulos `permissions`, `staff`, `history`, `settings`, `notifications` | 10 |
| 10 | `feat/planilha-e-tarefas-agendadas` | `sheets/`, integração da planilha, `worker/jobs/` | 9 |
| 11 | `feat/integracao-discord` | módulo `discord`, rota do bot e a pasta `bot/` | 26 |
| 12 | `test/testes-do-worker` | `worker/test/` e `worker/test-node/` (inclui o teste de SEO) | 30 |
| 13 | `feat/site-fundacao` | `index.html`, `public/` (CSP, robots, sitemap, imagem de prévia), estilos, `src/lib/` (com SEO), textos do clã, endereço oficial e textos legais | 37 |
| 14 | `feat/site-componentes` | `src/components/` (ui, layout, common, hud, fx) | 53 |
| 15 | `feat/site-rotas-e-moldura` | `src/app/` | 5 |
| 16 | `feat/site-publico-e-conta` | Home, Cadastro, Login, 404, página de erro, páginas legais e `features/account` | 20 |
| 17 | `feat/site-painel-do-jogador` | Painel, Perfil e `features/player` | 6 |
| 18 | `feat/site-gestao` | telas e funções da equipe e da gestão | 18 |
| 19 | `chore/scripts-e-e2e` | `scripts/` (deploy no Pages e troca de endereço incluídos) e `e2e/` | 29 |
| 20 | `ci/github-actions` | verificação automática no GitHub (arquivo novo) | 1 |

## 5. Conjuntos 1 a 3: configuração, documentação e contrato compartilhado

Cada bloco abaixo é o ciclo da seção 3 já preenchido: você pode colar o bloco inteiro no PowerShell. Ele termina na main atualizada, então o bloco seguinte já começa dali.

### Conjunto 1: `chore/configuracao-base`

```powershell
git switch -c chore/configuracao-base

git add package.json package-lock.json
git commit -m "chore: adiciona package.json, o lockfile e os scripts de build, teste e deploy"

git add tsconfig.json tsconfig.app.json tsconfig.node.json tsconfig.e2e.json
git commit -m "chore: configura TypeScript estrito para Worker, site, testes e E2E"

git add vite.config.ts vitest.config.ts vitest.node.config.ts vitest.site.config.ts components.json
git commit -m "chore: configura Vite, Vitest e shadcn/ui"

git add eslint.config.js .prettierrc.json .prettierignore
git commit -m "chore: configura ESLint e Prettier"

git add wrangler.jsonc wrangler.test.jsonc .dev.vars.example
git commit -m "chore: configura o Worker da Cloudflare e adiciona o modelo de segredos locais"

git push -u origin chore/configuracao-base
gh pr create --base main --title "chore: configuração base do projeto" --body "Adiciona package.json, TypeScript, Vite, Vitest, ESLint, Prettier e Wrangler. Nenhum segredo: .dev.vars.example é só o modelo."
gh pr view --web
gh pr merge --merge --delete-branch
git switch main
git pull
```

Atenção ao último `git add` do conjunto: é `.dev.vars.example` (o modelo). O arquivo `.dev.vars`, com os segredos reais, nunca entra; o `.gitignore` já o bloqueia.

### Conjunto 2: `docs/documentacao-do-projeto`

```powershell
git switch -c docs/documentacao-do-projeto

git add docs/especificacao_funcional_team7ds.md
git commit -m "docs: adiciona a especificação funcional"

git add docs/arquitetura_backend_team7ds.md docs/arquitetura_frontend_team7ds.md
git commit -m "docs: adiciona as arquiteturas de back-end e de front-end"

git add docs/guia_completo_design_frontend_team7ds.md docs/stack_tecnologica_team7ds.md
git commit -m "docs: adiciona o guia de design e a stack tecnológica"

git add docs/guia_teste_local_team7ds.md
git commit -m "docs: adiciona o guia de teste local"

git add "docs/Guia 1 Deploy em producao Team7DS.md" "docs/Guia 2 Seguranca e buscas Team7DS.md"
git commit -m "docs: adiciona os guias de deploy em produção e de segurança e buscas"

git push -u origin docs/documentacao-do-projeto
gh pr create --base main --title "docs: documentação do projeto" --body "Adiciona especificação funcional, arquiteturas de back-end e de front-end, guia de design, stack tecnológica, guia de teste local e os guias de deploy e de segurança. Só documentos, nenhum código."
gh pr view --web
gh pr merge --merge --delete-branch
git switch main
git pull
```

Opcional: se você tiver uma versão atualizada do `INSTALL.md` (da publicação no Pages), coloque-o na raiz e inclua este commit antes do `git push` acima:

```powershell
git add INSTALL.md
git commit -m "docs: adiciona o INSTALL com a publicação no Cloudflare Pages"
```

### Conjunto 3: `feat/contrato-compartilhado`

```powershell
git switch -c feat/contrato-compartilhado

git add shared/constants.ts shared/code.ts shared/event-labels.ts
git commit -m "feat(shared): adiciona constantes, código público do cadastro e rótulos de eventos"

git add shared/schemas.ts shared/schemas.test.ts
git commit -m "feat(shared): adiciona esquemas Zod de validação com testes"

git add shared/kdf.ts shared/kdf.test.ts
git commit -m "feat(shared): adiciona a derivação de chave da senha (PBKDF2) usada pelo site e pela API"

git add shared/api-types.ts
git commit -m "feat(shared): adiciona os tipos do contrato da API"

git push -u origin feat/contrato-compartilhado
gh pr create --base main --title "feat: contrato compartilhado entre site e API" --body "Constantes, esquemas Zod, derivação de chave e tipos da API em shared/. É a base que o Worker e o site importam."
gh pr view --web
gh pr merge --merge --delete-branch
git switch main
git pull
```

## 6. Conjuntos 4 a 9: banco de dados e back-end

Mesmo formato da seção anterior: cole um bloco por vez, e só passe ao próximo quando o `git pull` final terminar.

### Conjunto 4: `feat/banco-de-dados`

```powershell
git switch -c feat/banco-de-dados

git add migrations/0000_init.sql migrations/0001_integrity.sql
git commit -m "feat(db): cria as tabelas iniciais e os gatilhos de integridade"

git add migrations/0002_roles_divisions_discord_notifications.sql migrations/0003_events_type_idx.sql
git commit -m "feat(db): adiciona papéis, divisões, Discord e notificações (v2) e o índice de eventos"

git add migrations/meta drizzle.config.ts worker/db/schema.ts
git commit -m "feat(db): adiciona o esquema Drizzle e os metadados das migrações"

git add worker/db/client.ts worker/db/errors.ts worker/db/raw.ts worker/db/sqlf.ts worker/db/db.test.ts
git commit -m "feat(db): adiciona o cliente D1, os erros e o construtor de lotes atômicos (sqlf)"

git push -u origin feat/banco-de-dados
gh pr create --base main --title "feat: banco de dados (migrações D1 e acesso)" --body "Quatro migrações SQL, esquema Drizzle e a camada de acesso ao D1 com lotes atômicos e guarda de estado."
gh pr view --web
gh pr merge --merge --delete-branch
git switch main
git pull
```

### Conjunto 5: `feat/worker-nucleo`

```powershell
git switch -c feat/worker-nucleo

git add worker/env.ts worker/cloudflare-env.d.ts worker/config.ts
git commit -m "feat(worker): define o ambiente tipado, os segredos esperados e a configuração"

git add worker/lib/
git commit -m "feat(worker): adiciona as bibliotecas internas (criptografia, limite de login, eventos, permissões e tempo)"

git add worker/middleware/
git commit -m "feat(worker): adiciona os middlewares de sessão, origem, permissão e erros"

git add worker/app.ts worker/handlers.ts worker/crons.ts
git commit -m "feat(worker): monta a aplicação Hono, os manipuladores de requisição e de cron e a configuração dos crons"

git add worker/index.ts worker/pages-entry.ts worker/cron-entry.ts
git commit -m "feat(worker): adiciona as três entradas (desenvolvimento, Cloudflare Pages e Worker de crons)"

git push -u origin feat/worker-nucleo
gh pr create --base main --title "feat: núcleo do Worker" --body "Ambiente, bibliotecas internas, middlewares, manipuladores e as três entradas: desenvolvimento, Pages (site e API) e Worker de crons. As rotas dos módulos chegam nos próximos pull requests."
gh pr view --web
gh pr merge --merge --delete-branch
git switch main
git pull
```

### Conjunto 6: `feat/conta-e-recrutamento`

```powershell
git switch -c feat/conta-e-recrutamento

git add worker/modules/account/
git commit -m "feat(account): adiciona cadastro, login, sessão, perfil e ações do jogador no próprio processo"

git add worker/modules/recruitment/
git commit -m "feat(recruitment): adiciona a decisão dos cadastros (aprovar, reprovar e reabrir)"

git push -u origin feat/conta-e-recrutamento
gh pr create --base main --title "feat: conta do jogador e recrutamento" --body "Módulos account e recruitment: cadastro por UID e chave derivada, login, sessões e decisão dos cadastros."
gh pr view --web
gh pr merge --merge --delete-branch
git switch main
git pull
```

### Conjunto 7: `feat/avaliacao-e-vagas`

```powershell
git switch -c feat/avaliacao-e-vagas

git add worker/modules/evaluation/rules.ts
git commit -m "feat(evaluation): adiciona as regras de estado das tentativas de avaliação"

git add worker/modules/evaluation/fill.ts
git commit -m "feat(evaluation): adiciona o preenchimento das vagas e a fila por ordem de espera"

git add worker/modules/evaluation/service.ts
git commit -m "feat(evaluation): adiciona o registro de resultado, a nova tentativa e a liberação de vaga"

git push -u origin feat/avaliacao-e-vagas
gh pr create --base main --title "feat: avaliação e vagas" --body "Módulo evaluation: fila, 10 vagas (5 WhatsApp e 5 Discord), resultado, nova tentativa e liberação de vaga."
gh pr view --web
gh pr merge --merge --delete-branch
git switch main
git pull
```

### Conjunto 8: `feat/divisoes-e-membros`

```powershell
git switch -c feat/divisoes-e-membros

git add worker/modules/divisions/
git commit -m "feat(divisions): adiciona alocação automática, fila de espera, revisão de liderança e gestão de divisões"

git add worker/modules/members/
git commit -m "feat(members): adiciona listagem, situação, marcações, cargo de Administrador, integração e pedidos de banimento"

git push -u origin feat/divisoes-e-membros
gh pr create --base main --title "feat: divisões e membros" --body "Módulos divisions e members: alocação automática, transferência tudo-ou-nada, situação dos membros e banimento por pedido."
gh pr view --web
gh pr merge --merge --delete-branch
git switch main
git pull
```

### Conjunto 9: `feat/gestao-permissoes-e-avisos`

```powershell
git switch -c feat/gestao-permissoes-e-avisos

git add worker/modules/permissions/
git commit -m "feat(permissions): adiciona o padrão global, as exceções por Administrador e as permissões de Subadmin"

git add worker/modules/notifications/
git commit -m "feat(notifications): adiciona a central de avisos e suas regras"

git add worker/modules/staff/ worker/modules/history/
git commit -m "feat(staff): adiciona resumo, inscrições, avaliações e histórico da equipe e as rotas da planilha"

git add worker/modules/settings/
git commit -m "feat(settings): adiciona as configurações do Fundador, as vagas e os campos visíveis ao Administrador"

git push -u origin feat/gestao-permissoes-e-avisos
gh pr create --base main --title "feat: gestão, permissões e avisos" --body "Módulos permissions, notifications, staff, history e settings: o que a equipe e o Fundador usam para gerir o clã."
gh pr view --web
gh pr merge --merge --delete-branch
git switch main
git pull
```

## 7. Conjuntos 10 a 12: planilha, Discord e testes do Worker

Com o conjunto 12 mesclado, todo o back-end está no GitHub.

### Conjunto 10: `feat/planilha-e-tarefas-agendadas`

```powershell
git switch -c feat/planilha-e-tarefas-agendadas

git add sheets/
git commit -m "feat(sheets): adiciona o Apps Script (abas Membros, Divisões e Histórico) e o teste com Google simulado"

git add worker/integrations/sheets.ts worker/integrations/sheet-status.ts
git commit -m "feat(worker): adiciona o envio assinado para a planilha e o status da sincronização"

git add worker/jobs/
git commit -m "feat(worker): adiciona as tarefas agendadas (fila da planilha, reconciliação e limpeza)"

git push -u origin feat/planilha-e-tarefas-agendadas
gh pr create --base main --title "feat: planilha e tarefas agendadas" --body "Apps Script da planilha (espelho de mão única), envio assinado pelo Worker e os três crons: fila da planilha, reconciliação e limpeza."
gh pr view --web
gh pr merge --merge --delete-branch
git switch main
git pull
```

### Conjunto 11: `feat/integracao-discord`

```powershell
git switch -c feat/integracao-discord

git add worker/modules/discord/ worker/integrations/bot.ts
git commit -m "feat(discord): adiciona vínculo por código, fila de tarefas, cargos e a API do bot no Worker"

git add bot/.gitignore bot/.env.example bot/discord-ids.example.json bot/package.json bot/package-lock.json bot/tsconfig.json
git commit -m "feat(bot): configura o projeto do bot do Discord"

git add bot/src/core bot/src/config.ts bot/src/config.test.ts
git commit -m "feat(bot): adiciona o núcleo do bot (tarefas, mensagens e /vincular), sem depender do discord.js"

git add bot/src/discord bot/src/index.ts
git commit -m "feat(bot): adiciona o adaptador do discord.js e o ponto de entrada"

git push -u origin feat/integracao-discord
gh pr create --base main --title "feat: integração com o Discord" --body "Lado do Worker (vínculo, fila de tarefas, cargos, API do bot) e o programa do bot, que só executa tarefas e nunca decide regra de negócio. Nenhum ID real: só o modelo discord-ids.example.json."
gh pr view --web
gh pr merge --merge --delete-branch
git switch main
git pull
```

Se você já criou o `bot/discord-ids.json` ou o `bot/.env` com dados reais, eles não entram: o `bot/.gitignore` os bloqueia. Confirme no `git status --short` antes do primeiro commit do conjunto: nenhum dos dois pode aparecer.

### Conjunto 12: `test/testes-do-worker`

```powershell
git switch -c test/testes-do-worker

git add worker/test/
git commit -m "test(worker): adiciona os testes no runtime do Worker (workerd) com D1 local"

git add worker/test-node/
git commit -m "test(worker): adiciona os testes de serviços contra SQLite real e o fluxo cruzado com o bot"

git push -u origin test/testes-do-worker
gh pr create --base main --title "test: testes do Worker" --body "Testes de API no runtime do Worker e testes de serviços contra SQLite real, incluindo o fluxo cadastro, planilha, aprovação, divisão e bot."
gh pr view --web
gh pr merge --merge --delete-branch
git switch main
git pull
```

## 8. Conjuntos 13 a 18: o site

O site é entregue de baixo para cima: fundação, componentes, moldura, páginas públicas, painel do jogador e gestão. Ao mesclar o conjunto 18, o projeto inteiro compila.

### Conjunto 13: `feat/site-fundacao`

```powershell
git switch -c feat/site-fundacao

git add index.html public/
git commit -m "feat(site): adiciona o index.html com SEO, os cabeçalhos de segurança (CSP), robots.txt, sitemap, imagem de prévia, ícone e script de tema"

git add src/styles/
git commit -m "feat(site): adiciona tokens de design, fontes locais e estilos globais"

git add src/lib/
git commit -m "feat(site): adiciona cliente de API, cache, permissões, rótulos, tema, SEO e utilitários"

git add src/content/ src/test/ src/main.tsx
git commit -m "feat(site): adiciona os textos do clã, o endereço oficial, os textos legais, as ferramentas de teste e o ponto de entrada"

git push -u origin feat/site-fundacao
gh pr create --base main --title "feat: fundação do site" --body "index.html, CSP, SEO (robots, sitemap, imagem de prévia), tokens de design, cliente de API, cache, permissões na interface, textos do clã (src/content/clan.ts, cópia do README.md) e textos legais."
gh pr view --web
gh pr merge --merge --delete-branch
git switch main
git pull
```

Lembrete que o próprio README.md já faz: o `src/content/clan.ts` é uma cópia manual do texto do README. Quando mudar identidade, regras ou links no README, mude também no `clan.ts`, no mesmo commit.

### Conjunto 14: `feat/site-componentes`

```powershell
git switch -c feat/site-componentes

git add src/components/ui/
git commit -m "feat(site): adiciona os componentes base (shadcn/ui sobre Radix)"

git add src/components/layout/
git commit -m "feat(site): adiciona cabeçalho, menus, rodapé, links dos documentos, logotipo e seletor de tema"

git add src/components/common/
git commit -m "feat(site): adiciona os componentes comuns (formulários, tabelas, diálogos, estados de tela e barreira de erro)"

git add src/components/hud/
git commit -m "feat(site): adiciona os componentes visuais do estilo HUD"

git add src/components/fx/
git commit -m "feat(site): adiciona os efeitos visuais (fundo animado, cursor tático e glitch)"

git push -u origin feat/site-componentes
gh pr create --base main --title "feat: componentes do site" --body "Componentes base, layout, componentes comuns, HUD e efeitos. Nenhum deles conhece a API nem as regras do clã: recebem tudo por props."
gh pr view --web
gh pr merge --merge --delete-branch
git switch main
git pull
```

### Conjunto 15: `feat/site-rotas-e-moldura`

```powershell
git switch -c feat/site-rotas-e-moldura

git add src/app/guards.tsx src/app/routes.tsx src/app/RouteTransition.tsx
git commit -m "feat(site): adiciona a tabela de rotas, os guards de acesso e a transição de páginas"

git add src/app/App.tsx src/app/AppFrame.tsx
git commit -m "feat(site): adiciona os providers e a moldura da aplicação"

git push -u origin feat/site-rotas-e-moldura
gh pr create --base main --title "feat: rotas e moldura do site" --body "Rotas em português, guards de sessão e permissão, transição de página e a moldura com cabeçalho, menu e rodapé."
gh pr view --web
gh pr merge --merge --delete-branch
git switch main
git pull
```

### Conjunto 16: `feat/site-publico-e-conta`

```powershell
git switch -c feat/site-publico-e-conta

git add src/features/account/
git commit -m "feat(site): adiciona os formulários de cadastro e login, o vínculo do Discord e os utilitários da conta"

git add src/pages/Home.tsx src/pages/Home.test.tsx
git commit -m "feat(site): adiciona a página inicial com as regras do clã e o teste"

git add src/pages/Apply.tsx src/pages/Login.tsx src/pages/NotFound.tsx src/pages/ErrorPage.tsx
git commit -m "feat(site): adiciona as páginas de recrutamento, login, 404 e de erro"

git add src/pages/legal/
git commit -m "feat(site): adiciona as páginas legais (privacidade, termos e contato) com teste"

git push -u origin feat/site-publico-e-conta
gh pr create --base main --title "feat: páginas públicas e conta" --body "Home com as 10 regras, cadastro (a senha vira chave no navegador e nunca é enviada), login, 404, página de erro e páginas legais (privacidade, termos e contato)."
gh pr view --web
gh pr merge --merge --delete-branch
git switch main
git pull
```

### Conjunto 17: `feat/site-painel-do-jogador`

```powershell
git switch -c feat/site-painel-do-jogador

git add src/features/player/
git commit -m "feat(site): adiciona o painel de avaliação e a linha do tempo do jogador"

git add src/pages/Dashboard.tsx src/pages/Dashboard.test.tsx src/pages/Profile.tsx
git commit -m "feat(site): adiciona as páginas Meu processo e Perfil, com teste"

git push -u origin feat/site-painel-do-jogador
gh pr create --base main --title "feat: painel do jogador" --body "Meu processo com os cinco cartões de estado, próximo passo, convite da vaga, linha do tempo e o perfil."
gh pr view --web
gh pr merge --merge --delete-branch
git switch main
git pull
```

### Conjunto 18: `feat/site-gestao`

```powershell
git switch -c feat/site-gestao

git add src/features/staff/ src/features/mod/
git commit -m "feat(site): adiciona as ações da equipe, os itens de histórico e a barra de salvar da gestão"

git add src/pages/staff/
git commit -m "feat(site): adiciona as telas da equipe (resumo, inscrições, avaliações, avisos e histórico)"

git add src/pages/mod/
git commit -m "feat(site): adiciona as telas de gestão (membros, divisões, permissões, banimentos, integrações e configurações)"

git push -u origin feat/site-gestao
gh pr create --base main --title "feat: telas da equipe e da gestão" --body "Resumo, inscrições, avaliações, avisos, histórico, membros, divisões, permissões, banimentos, integrações e configurações. Com isto o site fica completo."
gh pr view --web
gh pr merge --merge --delete-branch
git switch main
git pull
```

## 9. Conjuntos 19 e 20, conferência final e versão 1.0.0

### Conjunto 19: `chore/scripts-e-e2e`

```powershell
git switch -c chore/scripts-e-e2e

git add scripts/assemble-deploy.mjs scripts/deploy.mjs scripts/set-site-url.mjs
git commit -m "chore: adiciona os scripts de montagem, de publicação no Cloudflare Pages e de troca do endereço do site"

git add scripts/
git commit -m "chore: adiciona os scripts de verificação, migração, simulação de deploy, carga e planilha falsa"

git add e2e/README.md e2e/playwright.config.ts e2e/run.mjs e2e/report.mjs e2e/helpers/
git commit -m "test(e2e): adiciona o executor do Playwright, o relatório e os helpers (detetive de console, contraste e banco isolado)"

git add e2e/tests/
git commit -m "test(e2e): adiciona os cinco arquivos de teste (validação, roteiro, extras, visual e segurança)"

git push -u origin chore/scripts-e-e2e
gh pr create --base main --title "chore: scripts e teste E2E" --body "Scripts de verificação, simulação de deploy, publicação no Cloudflare Pages, troca do endereço do site e o teste de ponta a ponta com Playwright (cinco papéis, CSP, contraste e segurança)."
gh pr view --web
gh pr merge --merge --delete-branch
git switch main
git pull
```

### Conferência final, antes do conjunto 20

Agora que os 19 conjuntos estão na main, confirme duas coisas: que o GitHub tem tudo e nada a mais, e que o projeto roda.

```powershell
git status --short
(git ls-files | Measure-Object).Count
git ls-files | Select-String -Pattern "(^|/)\.dev\.vars$|(^|/)discord-ids\.json$|(^|/)\.env$"
git log --oneline --graph --decorate -n 40
```

O primeiro comando não deve listar nada (se listar arquivos com `??`, há algo que ficou de fora: descubra o que é e entregue em uma branch `fix/...` com PR; um `.dev.vars` seu não aparece porque é ignorado). O segundo deve dar 330, que são os 329 arquivos do zip mais o `.gitattributes` (e mais o `INSTALL.md`, se você o adicionou). O terceiro não pode imprimir nada: se imprimir, um arquivo secreto foi versionado e você deve parar e tratar isso antes de continuar. O quarto mostra o histórico em forma de árvore, uma ramificação por conjunto.

Depois rode as verificações do projeto, na raiz, em um clone limpo ou na mesma pasta:

```powershell
npm ci
npm run verify:files
npm run typecheck
npm run lint
npm run format:check
npm run test:all
cd bot
npm ci
npm run typecheck
npm test
cd ..
```

Se algo falhar no seu computador, corrija em uma branch `fix/assunto` com o mesmo ciclo da seção 3 (um commit `fix(escopo): ...` e um pull request). O teste de ponta a ponta (`npm run e2e`) baixa o Chromium e demora mais; rode-o uma vez agora, mas ele fica fora do CI.

### Conjunto 20: `ci/github-actions`

Este conjunto é o único com arquivo novo. Ele faz o GitHub rodar as verificações sozinho em todo pull request daqui para frente.

```powershell
git switch -c ci/github-actions
New-Item -ItemType Directory -Force .github/workflows | Out-Null
notepad .github/workflows/ci.yml
```

Cole este conteúdo no Bloco de Notas, salve e feche:

```yaml
name: CI

on:
  pull_request:
  push:
    branches: [main]

jobs:
  verificar:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
          cache: npm
      - run: npm ci
      - run: npm run verify:files
      - run: npm run typecheck
      - run: npm run lint
      - run: npm run format:check
      - run: npm run test:all
      - run: cd bot && npm ci && npm run typecheck && npm test
```

```powershell
git add .github/workflows/ci.yml
git commit -m "ci: adiciona a verificação automática (tipos, lint, formato e testes) a cada pull request"

git push -u origin ci/github-actions
gh pr create --base main --title "ci: verificação automática no GitHub" --body "Roda verify:files, typecheck, lint, format:check e os testes do Worker, do site e do bot a cada pull request e a cada push na main."
gh pr checks --watch
gh pr merge --merge --delete-branch
git switch main
git pull
```

Este é o único pull request em que o `gh pr checks --watch` faz diferença: ele espera o GitHub terminar as verificações e mostra o resultado antes do merge. Não executei este arquivo aqui; na primeira vez, abra a aba Actions do repositório e leia o log se ficar vermelho. Se falhar por algo do projeto (e não do arquivo), não faça o merge: corrija na própria branch com novo commit e novo `git push`, o pull request se atualiza sozinho.

### Marcar a versão 1.0.0

```powershell
git tag -a v1.0.0 -m "Versão 1.0.0: recrutamento, gestão, planilha e bot do Discord"
git push origin v1.0.0
gh release create v1.0.0 --title "v1.0.0" --notes "Primeira versão completa do site e da API do 7DS E-SPORTS."
```

### Daqui para frente

- Toda mudança nova, pequena que seja, segue a seção 3: branch, commits, push, pull request, merge. Nunca faça commit direto na main.
- Logo depois do primeiro push, abra no GitHub *Settings > Code security* e ligue o que o seu plano oferecer (secret scanning, push protection, Dependabot), e proteja a main como descreve a parte A4 do Guia 3 (`Guia03-SegurancaBuscasTeam7DS.md`). Em repositório privado no plano gratuito, parte disso não está disponível; sem a proteção por regra, a disciplina é sua.
- Quando o site novo entrar no ar no Cloudflare Pages, o README manda trocar o link do "Website atual" para `https://team7ds.pages.dev` e remover a nota: faça em uma branch `docs/atualiza-link-do-site` e confira se o `src/content/clan.ts` cita o endereço, para mudar no mesmo commit.
- A publicação no Pages e no Worker de crons, a troca dos segredos e o bot seguem o `docs/deploy/Guia02-DeployProducaoTeam7DS.md`. O `.dev.vars` e os segredos ficam só no seu computador e na Cloudflare, nunca no GitHub.

## 10. Se algo der errado

Na maioria dos casos o erro é pegar um arquivo a mais ou a menos no `git add`, e todos têm conserto simples enquanto o pull request ainda não foi mesclado.

| Situação | O que fazer |
| --- | --- |
| Adicionei um arquivo errado com `git add` e ainda não commitei | `git restore --staged CAMINHO` tira o arquivo do commit sem apagá-lo |
| Fiz o commit errado e ainda não dei push | `git reset --soft HEAD~1` desfaz o commit e deixa os arquivos prontos para adicionar de novo |
| A mensagem do último commit saiu errada (ou com acento quebrado), sem push | `git commit --amend -m "mensagem certa"` |
| Já dei push, mas o pull request ainda não foi mesclado | Corrija com `--amend` ou um commit novo e rode `git push --force-with-lease` (só na sua branch); o pull request se atualiza sozinho |
| Abri o pull request errado e quero desistir | `gh pr close --delete-branch`, depois `git switch main` e `git branch -D NOME-DA-BRANCH`, e refaça o conjunto |
| Criei a branch antes de atualizar a main | `git fetch origin` e `git rebase origin/main` dentro da branch, antes do push |
| `gh` diz que não está autenticado | `gh auth login` de novo |
| `fatal: a branch named ... already exists` | `git switch main`, `git branch -D NOME-DA-BRANCH` e comece o conjunto de novo |
| Um arquivo secreto (`.dev.vars`, `bot/discord-ids.json`, `.env`) apareceu no `git status` em verde | Antes do commit: `git restore --staged CAMINHO`. Depois do commit, sem push: `git reset --soft HEAD~1` e refaça sem ele. Se já foi para o GitHub, trate o segredo como vazado: gere valores novos (o `PEPPER` novo só é seguro antes de existirem contas em produção) e me peça ajuda para limpar o histórico |

## 11. Subir o que mudou depois do 1.0.0

Use esta seção quando o 1.0.0 já está no GitHub e você tem arquivos novos ou alterados na pasta do projeto (zip novo, guias reorganizados, ID do banco). Ela envia tudo em **uma branch, até quatro commits e um pull request**, espera o CI ficar verde e só então faz o merge. Se um commit disser `nothing to commit`, aquele conjunto já está no GitHub: pule para o próximo.

**11.1 Pôr os arquivos novos na pasta e ver o que mudou.** Se recebeu um zip, extraia em uma pasta temporária e copie por cima do projeto, sem `.git` nem `node_modules` (o primeiro caminho é onde você extraiu o zip; o segundo é o seu projeto):

```powershell
robocopy "C:\dev\team7ds-novo" "C:\dev\team7ds\team7ds" /E /XD .git node_modules
cd C:\dev\team7ds\team7ds
git switch main
git pull
git status --short
git log --oneline -5
```

O `git status --short` mostra `M` (alterado), `D` (apagado) e `??` (novo). Os seus segredos (`.dev.vars`, `bot\.env`, `bot\discord-ids.json`) e a pasta `segredos/` **não podem aparecer**: o `.gitignore` os esconde. Se aparecer algum, pare e rode `git check-ignore -v CAMINHO`.

**11.2 Criar a branch e os commits:**

```powershell
git switch -c docs/guias-de-deploy-e-atualizacao

# 1) Guias de deploy (movidos para docs/deploy) e documentação
git rm "docs/Guia 1 Deploy em producao Team7DS.md" "docs/Guia 2 Seguranca e buscas Team7DS.md"
git add docs/deploy/
git add docs/arquitetura_backend_team7ds.md docs/arquitetura_frontend_team7ds.md docs/especificacao_funcional_team7ds.md docs/guia_completo_design_frontend_team7ds.md docs/stack_tecnologica_team7ds.md README.md bot/README.md
git rm docs/guia_teste_local_team7ds.md
git commit -m "docs: move os guias para docs/deploy e atualiza a documentacao"
```

Se o `git rm` reclamar que o arquivo "did not match any files", ele já saiu do repositório: ignore e siga. Os próximos commits só valem se a atualização de push e Discord (a do 1.1.0) **ainda não** estiver no GitHub; confira com `git log --oneline -5` e com o `git status --short`:

```powershell
# 2) Configuração e scripts
git add .gitignore .dev.vars.example package.json package-lock.json vitest.config.ts scripts/verify-files.mjs scripts/stress-local.mjs scripts/gen-vapid.mjs
git commit -m "chore: script de chaves VAPID e verify-files multi-migracao"

# 3) Notificações push
git add migrations/0005_push.sql public/apple-touch-icon.png public/icon-192.png public/icon-512.png public/manifest.webmanifest public/sw.js public/_headers index.html src/lib/push.ts src/features/account/PushSettings.tsx src/features/account/PushSettings.test.tsx worker/jobs/push.ts worker/lib/webpush.ts worker/modules/push/routes.ts worker/modules/push/service.ts worker/test/push.test.ts
git commit -m "feat(push): notificacoes push no navegador (service worker, VAPID e rotas)"

# 4) Contatos, estrutura do Discord por divisão e o restante
git add migrations/0004_discord_division_structure.sql src/features/account/Contacts.tsx src/features/account/Contacts.test.tsx worker/test/contacts.test.ts
git add -u
git commit -m "feat(discord): estrutura por divisao, contatos na conta e ajustes do bot e do site"
```

O `git add -u` só pega arquivos que **já estavam versionados**; nunca adiciona arquivo novo nem a pasta `segredos/`. Antes de enviar, confira:

```powershell
git status --short
git ls-files | Select-String -Pattern "segredos|\.dev\.vars$|\.env$|discord-ids\.json$"
```

O primeiro comando deve vir vazio. O segundo só pode mostrar `.dev.vars.example`, `bot/.env.example` e `bot/discord-ids.example.json`. Se aparecer qualquer outra coisa, **não continue**: `git reset --soft HEAD~4` (ajuste o número aos commits que fez), `git restore --staged CAMINHO` e refaça.

**11.3 Enviar, abrir o pull request e esperar o CI:**

```powershell
git push -u origin docs/guias-de-deploy-e-atualizacao
gh pr create --base main --title "docs: guias de deploy reorganizados e atualizacao" --body "Move os guias para docs/deploy (Guia01 GitHub, Guia02 deploy, Guia03 seguranca), atualiza a documentacao e inclui o que faltar de push e estrutura do Discord."
Start-Sleep -Seconds 20; gh pr checks --watch
```

Só siga quando aparecer **All checks were successful** (uns 3 minutos). Se ficar vermelho, **não faça o merge**: leia o log na aba Actions, corrija na mesma branch com novo commit e novo `git push`.

**11.4 Mesclar e atualizar a main:**

```powershell
gh pr merge --merge --delete-branch
git switch main
git pull
```

**11.5 Colocar no ar.** O merge **não** publica o site (o deploy é manual). Siga o `docs/deploy/Guia02-DeployProducaoTeam7DS.md` desde o Passo 0. Como o banco D1 foi recriado, ele já aplica todas as migrações (0000 a 0005) no Passo 5; o backup só passa a valer depois que o banco tiver dados.

**11.6 Guardar o ID do banco novo (depois do Passo 0 do Guia 2).** O `wrangler.jsonc` do repositório tem o ID de zeros. Depois de `npx wrangler d1 create team7ds-db` você colou o ID real; ele **não é segredo** e é bom estar no GitHub para o deploy sair igual em qualquer máquina. Em uma branch própria:

```powershell
git switch -c chore/id-do-banco-d1
git add wrangler.jsonc
git commit -m "chore: registra o database_id do novo banco D1"
git push -u origin chore/id-do-banco-d1
gh pr create --base main --title "chore: database_id do novo D1" --body "Registra o ID do banco D1 recriado (nao e segredo)."
Start-Sleep -Seconds 20; gh pr checks --watch
```

Com o CI verde:

```powershell
gh pr merge --merge --delete-branch
git switch main
git pull
```

Opcional, para marcar a versão depois do site no ar:

```powershell
git tag -a v1.1.0 -m "Versão 1.1.0: push, contatos, Discord por divisão e guias de deploy"
git push origin v1.1.0
gh release create v1.1.0 --title "v1.1.0" --notes "Notificações push, contatos na conta, estrutura do Discord por divisão e guias de deploy reorganizados."
```

**Os três documentos de deploy ficam separados, em `docs/deploy/`:** `Guia01-SubirTeam7DSGitHub.md` (este, só Git e GitHub), `Guia02-DeployProducaoTeam7DS.md` (Cloudflare, planilha, bot, segredos, sem nada de Git) e `Guia03-SegurancaBuscasTeam7DS.md` (segurança e buscas).