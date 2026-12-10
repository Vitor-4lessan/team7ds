# Guia 2 — Deploy completo em produção do Team7DS

**Endereço final:** https://team7ds.pages.dev
**Arquitetura (opção A):** projeto **Cloudflare Pages `team7ds`** (site + API em `/api/*`) **+** Worker **`team7ds-cron`** (só as 3 tarefas agendadas) **+** banco **D1 `team7ds-db`** **+** planilha Google (espelho) **+** bot do Discord na **FadeHost**.

> **Situação deste guia:** a versão 1.0.0 do código **já está no GitHub** (veja o Guia 1); no Cloudflare o Pages, o Worker e o banco D1 foram **apagados**, então o deploy recomeça do zero. O `wrangler.jsonc` do repositório tem o ID de zeros de propósito: o ID do banco novo você cola no Passo 0. Para saber **de onde vem cada segredo, URL e ID e onde ele fica**, veja o **Apêndice A** no fim.
>
> **Começando do zero:** siga os passos na ordem. Os Passos 1 e 3 são **só para quem já tinha algo publicado** e aqui dizem para pular. Os segredos ficam **nos próprios arquivos** (`.dev.vars`, `bot\.env`, `bot\discord-ids.json`): o Passo 2 cria os arquivos e o Passo 7 grava na Cloudflare com um bloco de comandos.
>
> Todos os comandos são para o **Windows PowerShell**, rodando **dentro da pasta do projeto** (onde está o `package.json`). Troque o caminho do primeiro comando pelo seu:
> ```powershell
> cd "C:\CAMINHO\DA\PASTA\team7ds"
> ```

## O que foi e o que NÃO foi testado (leia antes)

| Testado aqui (máquina local, sem Cloudflare real) | **Não** testado (só dá para saber fazendo) |
| :-- | :-- |
| Os blocos de comando dos Passos 2 e 7 (PowerShell 7 no Linux, com `npx`/`npm` simulados): criam os arquivos, recusam sobrescrever, montam o JSON certo para Pages e cron e apagam o temporário | Os mesmos blocos no **Windows PowerShell** e as gravações reais na Cloudflare (Passo 7) |
| Typecheck, lint, 448 testes automáticos (Worker 136 · Node 198 · site 114) mais 39 do bot e 58 testes e2e passam | `wrangler pages deploy` de verdade na sua conta |
| `npm run build` gera as duas pastas de deploy; `npm run deploy:sim` (22 conferências) passa; nenhum segredo vai para dentro delas | O nome `team7ds` estar livre no Pages (se não estiver, veja o **Passo 12**) |
| A pasta do cron foi aceita pelo wrangler em simulação (dry-run) | Os crons rodando na Cloudflare real (confira no **Passo 9**) |
| Os cabeçalhos de segurança passam no teste do build de produção local | O `X-Robots-Tag` nas rotas do app no Pages real (o `meta robots` do site cobre se falhar) |
| | Versão do Node e WebSocket na FadeHost (**Passo 11**) |

Por isso, cada etapa abaixo termina com **"Como saber que deu certo"**. Se algo não bater, **pare e me mande a mensagem de erro** (sem colar segredos).

---

## Ordem geral (resumo)

0. Preparar: Node, login, **criar o banco D1** e colar o ID novo
1. ~~Contas no banco~~ (pule: banco novo)
2. Gerar os segredos e criar os arquivos `.dev.vars` e `bot\.env`
3. ~~Apagar Worker antigo~~ (pule: já apagado)
4. Criar o projeto Pages `team7ds`
5. Banco: aplicar as migrações 0000 a 0005
6. Publicar (`npm run deploy`) — **cria o Worker de cron**
7. Gravar os segredos na Cloudflare (um bloco de comandos que lê o `.dev.vars`)
8. Conferir o site
9. Conferir os crons
10. Abrir o recrutamento e virar Fundador
11. Planilha Google (Apps Script)
12. Se o endereço do Pages não for exatamente `team7ds.pages.dev`
13. Bot do Discord (FadeHost)
14. Checklist final (15 minutos)
15. Backup, rotina e problemas

---

## Passo 0 — Preparar

```powershell
node -v          # precisa ser 22.22 ou maior
npm ci           # instala exatamente o que está no package-lock.json
npx wrangler login
npx wrangler whoami
```

`wrangler whoami` deve mostrar o seu e-mail e a sua conta. Se aparecer mais de uma conta, o deploy pergunta em qual publicar: escolha a certa.

**Criar o banco D1** (o antigo foi apagado, então o ID é novo):

```powershell
npx wrangler d1 create team7ds-db
```

O comando mostra um bloco com `"database_id": "…"`. Se o wrangler perguntar *“Would you like Wrangler to add it on your behalf?”*, responda **n** e faça à mão: abra `wrangler.jsonc`, troque `00000000-0000-0000-0000-000000000000` pelo ID mostrado (só o ID; não é segredo) e salve. Se esquecer o ID: `npx wrangler d1 list`.
O `npm run deploy` **se recusa** a rodar com o ID de zeros, então não tem como errar em silêncio. O ID **não é segredo**, mas é novo: depois que o site estiver no ar, guarde a mudança no GitHub (Guia 1, seção 11.6).

**Como saber que deu certo:** `node -v` ≥ 22.22, `wrangler d1 list` mostra `team7ds-db` e o ID em `wrangler.jsonc` é o mesmo da lista.

---

## Passo 1 — Já existe alguma conta no banco de produção?

> **Começando do zero: PULE este passo.** O banco acabou de ser criado e está vazio, então não há conta cujo `PEPPER` possa quebrar.

Só vale para quem já tem contas num banco existente: **trocar o PEPPER com contas existentes impede todo mundo de entrar.**

```powershell
npx wrangler d1 execute DB --remote --command "SELECT COUNT(*) AS contas FROM players;"
```

- **`contas = 0`** → pode trocar **todos** os segredos.
- **`contas > 0`** → **NÃO troque o PEPPER** (não use `-Forcar` no Passo 7).

---

## Passo 2 — Gerar os segredos e criar os arquivos

Os valores que já passaram por conversa ou arquivo enviado devem ser tratados como **vazados**: gere novos. Os segredos ficam **nos próprios arquivos** da sua máquina, todos ignorados pelo Git (nunca vão para o repositório nem para o zip):

| Arquivo | O que tem |
| :-- | :-- |
| `.dev.vars` (raiz do projeto) | PEPPER, SHEETS_HMAC_SECRET, BOT_API_KEY, SHEETS_WEBAPP_URL, VAPID_* (site e Worker) |
| `bot\.env` | DISCORD_TOKEN, BOT_API_KEY, GUILD_ID, API_URL, DISCORD_IDS_PATH (o bot **não lê** este arquivo sozinho: ele guarda os valores que você copia para o painel da FadeHost; veja o Apêndice A) |
| `bot\discord-ids.json` | IDs dos cargos e canais do Discord (Passo 13) |

Se já existir um `.dev.vars` ou `bot\.env` antigo, **apague ou renomeie** antes (o bloco abaixo se recusa a sobrescrever). Cole **tudo de uma vez** no PowerShell, dentro da pasta do projeto:

```powershell
function Novo-Segredo { $b = New-Object byte[] 48; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b) }
function Gravar-Arquivo($caminho, $linhas) { [IO.File]::WriteAllText((Join-Path (Get-Location) $caminho), (($linhas -join "`n") + "`n"), (New-Object Text.UTF8Encoding $false)) }
if ((Test-Path .dev.vars) -or (Test-Path bot\.env)) { throw "Ja existe .dev.vars ou bot\.env. Apague ou renomeie antes." }
$SITE = "https://team7ds.pages.dev"
$BOT = Novo-Segredo
$HMAC = Novo-Segredo
$vapid = node scripts/gen-vapid.mjs | Where-Object { $_ -match '^VAPID_(PUBLIC|PRIVATE)_KEY=' }
Gravar-Arquivo ".dev.vars" (@("PEPPER=$(Novo-Segredo)", "SHEETS_HMAC_SECRET=$HMAC", "BOT_API_KEY=$BOT", "SHEETS_WEBAPP_URL=") + $vapid + @("VAPID_SUBJECT=$SITE"))
Gravar-Arquivo "bot\.env" @("DISCORD_TOKEN=", "BOT_API_KEY=$BOT", "GUILD_ID=", "API_URL=$SITE", "DISCORD_IDS_PATH=./discord-ids.json")
if (-not (Test-Path bot\discord-ids.json)) { Copy-Item bot\discord-ids.example.json bot\discord-ids.json }
Set-Clipboard $HMAC
Write-Host "Arquivos criados: .dev.vars, bot\.env e bot\discord-ids.json. O SHEETS_HMAC_SECRET esta copiado (Ctrl+V no Apps Script, Passo 11)."
```

Depois abra os arquivos no VS Code e preencha o que falta (o **Apêndice A** explica onde conseguir cada valor): em `bot\.env`, `DISCORD_TOKEN` e `GUILD_ID` (Passo 13); em `.dev.vars`, `SHEETS_WEBAPP_URL` só depois do Passo 11.

> **Guarde uma cópia** dos três arquivos fora do computador (pen drive ou papel), principalmente o **PEPPER**: sem ele ninguém entra nas contas já criadas. Nunca cole os valores em chat, print ou repositório.

---

## Passo 3 — Apagar o Worker antigo (workers.dev)

> **Você já apagou o Pages, o Worker e o banco: PULE este passo.**

Só para quem tem um Worker antigo `team7ds` vivo (ele duplicaria os crons): `npx wrangler delete --name team7ds`. O banco é um recurso separado e não é apagado junto.

---

## Passo 4 — Criar o projeto Pages

```powershell
npm run pages:create
```

Isso roda `wrangler pages project create team7ds --production-branch main`.

- Se mostrar `https://team7ds.pages.dev` → perfeito.
- Se o nome já estiver em uso por outra pessoa, o Cloudflare dá outro endereço (por exemplo `team7ds-abc.pages.dev`). **Anote o endereço mostrado** e vá ao **Passo 12** antes de continuar.

---

## Passo 5 — Migrações do banco

O banco novo está vazio: aplique **todas** as migrações (0000 a 0005):

```powershell
npm run db:migrate:remote
```

Confirme com `y`. **Como saber que deu certo:** a lista mostra 0000, 0001, 0002, 0003, 0004 e 0005 como aplicadas; repetir o comando diz que não há migrações pendentes. **Faça o backup antes de qualquer migração futura** (Passo 15).

---

## Passo 6 — Publicar

```powershell
npm run deploy
```

Esse comando faz, em ordem: typecheck → build → montagem das pastas `dist/pages` e `dist/cron` (com a **conferência de que nenhum segredo entrou**) → publica o Worker de cron → publica o site no Pages.

**Como saber que deu certo:** no fim aparece a URL do deploy do Pages (o site ainda **não funciona por inteiro**: faltam os segredos do Passo 7). Se parar com um `✖`, leia a mensagem em português; as mais comuns:

| Mensagem | O que fazer |
| :-- | :-- |
| `database_id de marcação (zeros)` | Voltar ao Passo 0 e colar o ID real em `wrangler.jsonc` |
| `Conferência de segredos falhou` | Algo com valor de segredo entrou em `dist`. Não publique; me envie **só os nomes dos arquivos** listados |
| Erro de login/permissão | `npx wrangler login` de novo |
| Projeto `team7ds` não encontrado | Refazer o Passo 4 |

> O Pages **não** tem “Cron Triggers”; por isso o Worker `team7ds-cron` existe separado. Ele **não** tem endereço público.

---

## Passo 7 — Gravar os segredos na Cloudflare

Rode **depois do Passo 6** (o Worker `team7ds-cron` precisa existir para receber segredos). O bloco lê o `.dev.vars`, grava cada segredo no lugar certo por arquivo temporário (apagado em seguida, mesmo se der erro) e publica o site, porque segredo novo no Pages só vale para um deploy novo.

| Segredo | Pages (site + API) | Worker `team7ds-cron` |
| :-- | :-: | :-: |
| `PEPPER` | sim | — |
| `BOT_API_KEY` | sim | — |
| `SHEETS_HMAC_SECRET` | sim | sim |
| `SHEETS_WEBAPP_URL` (se preenchida) | sim | sim |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | sim | sim |

```powershell
function Enviar-Segredos {
  $d = @{}
  foreach ($l in Get-Content .dev.vars) { if ($l -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$') { $d[$Matches[1]] = $Matches[2].Trim('"', "'") } }
  foreach ($k in "PEPPER", "BOT_API_KEY", "SHEETS_HMAC_SECRET") { if (-not $d[$k]) { throw "Falta $k no .dev.vars" } }
  $pages = [ordered]@{ PEPPER = $d.PEPPER; BOT_API_KEY = $d.BOT_API_KEY; SHEETS_HMAC_SECRET = $d.SHEETS_HMAC_SECRET }
  $cron = [ordered]@{ SHEETS_HMAC_SECRET = $d.SHEETS_HMAC_SECRET }
  foreach ($k in "SHEETS_WEBAPP_URL", "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT") { if ($d[$k]) { $pages[$k] = $d[$k]; $cron[$k] = $d[$k] } }
  $f = Join-Path $env:TEMP "t7ds-segredos.json"
  try {
    $pages | ConvertTo-Json | Set-Content -Path $f -Encoding ascii
    npx wrangler pages secret bulk $f --project-name team7ds
    if ($LASTEXITCODE -ne 0) { throw "Falhou ao gravar no Pages" }
    $cron | ConvertTo-Json | Set-Content -Path $f -Encoding ascii
    npx wrangler secret bulk $f --name team7ds-cron
    if ($LASTEXITCODE -ne 0) { throw "Falhou ao gravar no cron" }
  } finally { if (Test-Path $f) { Remove-Item $f -Force } }
  npm run deploy:site
}
Enviar-Segredos
```

Se você mudar o `.dev.vars` depois (por exemplo, a URL da planilha no Passo 11), basta rodar `Enviar-Segredos` de novo **na mesma janela**; se fechou a janela, cole o bloco inteiro outra vez.

**Se já tem contas** (Passo 1): no `.dev.vars` mantenha o **PEPPER antigo**. Trocar o PEPPER impede todo mundo de entrar.

**Como saber que deu certo** (só mostra os nomes; a Cloudflare nunca mostra valores):

```powershell
npx wrangler pages secret list --project-name team7ds
npx wrangler secret list --name team7ds-cron
```

O Pages deve listar `BOT_API_KEY`, `PEPPER`, `SHEETS_HMAC_SECRET` e os três `VAPID_*`; o cron, `SHEETS_HMAC_SECRET` e os três `VAPID_*`.

---

## Passo 8 — Conferir o site

Abra https://team7ds.pages.dev e confira:

1. A home carrega com fundo animado e o selo **ONLINE** (ou “Recrutamento fechado”, normal até o Passo 10).
2. https://team7ds.pages.dev/api/health responde com `ok`.
3. https://team7ds.pages.dev/privacidade, /termos, /contato e uma página inexistente (ex.: /abc) mostram as páginas certas.
4. https://team7ds.pages.dev/robots.txt e /sitemap.xml abrem.
5. Cabeçalhos (PowerShell):
   ```powershell
   curl.exe -I https://team7ds.pages.dev/
   curl.exe -I https://team7ds.pages.dev/login
   ```
   Procure `content-security-policy`, `strict-transport-security`, `x-content-type-options`. Em `/login` procure também `x-robots-tag: noindex, nofollow` (se **não** aparecer, não é grave: o site também marca `noindex` por dentro).

---

## Passo 9 — Conferir os crons

No painel da Cloudflare: **Workers & Pages → `team7ds-cron` → Settings → Trigger Events** deve listar 3 horários (`*/5 * * * *`, `1,6,11,…,56 * * * *`, `0 6 * * *`). Depois de 10 minutos, em **Logs** do Worker devem aparecer execuções sem erro.
Para ver ao vivo:

```powershell
npx wrangler tail team7ds-cron
```

(`Ctrl+C` para sair.) Se aparecer `internalError`, me mande a linha.

---

## Passo 10 — Abrir o recrutamento e virar Fundador

1. **Cadastre-se pelo site** (https://team7ds.pages.dev/recrutamento) com o **seu** UID do Blood Strike, nick e uma senha forte. Ainda aparece fechado? Primeiro abra o recrutamento:

   ```powershell
   npx wrangler d1 execute DB --remote --command "UPDATE settings SET recruitment_open = 1 WHERE id = 1;"
   ```
2. Torne a **sua** conta Fundador (troque `SEU_UID` pelo número, entre aspas simples; só funciona se ainda **não houver** Fundador):

   ```powershell
   npx wrangler d1 execute DB --remote --command "UPDATE players SET role='ADMIN', is_founder=1, member_status='ACTIVE', application_status='APPROVED', integration_status='CONFIRMED', member_since=strftime('%s','now')*1000 WHERE uid='SEU_UID' AND NOT EXISTS (SELECT 1 FROM players WHERE is_founder=1);"
   ```
   “1 row” = certo. Atualize a página: aparece **Gestão**.
3. Em **Gestão › Configurações › Vagas**, coloque os links reais de convite (só aceita domínios do Discord e do WhatsApp). Sem link a vaga **não é entregue**.
4. Ative a **verificação em duas etapas** nas contas que mexem em tudo isso (Guia 3).

**Cuidado:** não use `SELECT *` em `players` nem cole resultados de consultas em chats; há dados pessoais.

---

## Passo 11 — Planilha Google (Apps Script)

A planilha é só **espelho**: o banco é a fonte oficial.

1. No Google Drive, abra **a planilha real do clã** (a que tem abas *Membros*, *Divisões* e *Histórico*).
2. **Extensões → Apps Script.** Apague o conteúdo, cole **todo** o `sheets/Code.gs` deste projeto e, em *Configurações do projeto*, marque “Mostrar arquivo de manifesto appsscript.json” e cole o conteúdo de `sheets/appsscript.json`.
3. **Configurações do projeto → Propriedades do script → Adicionar:** nome `SHEETS_HMAC_SECRET`, valor = o `SHEETS_HMAC_SECRET` do `.dev.vars` (o Passo 2 deixou copiado; se não, abra o `.dev.vars` e copie só o que vem depois do `=`). **Tem que ser exatamente o mesmo** gravado na Cloudflare, sem espaço antes ou depois.
4. **Implantar → Nova implantação → Tipo: Aplicativo da Web.** Executar como: **Eu**. Quem pode acessar: **Qualquer pessoa**. Autorize quando o Google pedir (aviso “app não verificado” é normal para scripts próprios: *Avançado → Acessar…*).
5. Copie a **URL do aplicativo da Web** (termina em `/exec`).
6. Abra o `.dev.vars`, cole a URL depois de `SHEETS_WEBAPP_URL=` (sem aspas), salve e rode `Enviar-Segredos` (Passo 7). Ele grava no Pages e no cron e publica o site.
7. Confira em **Gestão › Integrações**: planilha deixa de ser “Não configurada”. Em até 5 minutos o seu cadastro aparece na aba **Membros**.

> Se mudar o `Code.gs`, faça **Implantar → Gerenciar implantações → editar → Nova versão** (senão a URL continua com o código antigo).
> Se o Apps Script recusar com “cabeçalho diferente”, é a proteção funcionando: a linha 2 da aba precisa ter exatamente os cabeçalhos esperados (a coluna 15 é **`Ativo/Inativo✓`**).

---

## Passo 12 — Se o endereço do Pages não for exatamente `team7ds.pages.dev`

Só se o Passo 4 mostrou outro endereço (ex.: `team7ds-abc.pages.dev`):

```powershell
node scripts/set-site-url.mjs https://team7ds-abc.pages.dev
npm run test:all
npm run deploy:site
```

O script lê o endereço atual de `src/content/site.ts` e troca em `index.html`, `robots.txt`, `sitemap.xml` e no exemplo do bot. Use o novo endereço em `API_URL` do bot e no Search Console. Se você **precisar** do nome exato `team7ds.pages.dev` e ele estiver ocupado, a alternativa é um domínio próprio (Guia 3, seção B8).

---

## Passo 13 — Bot do Discord (FadeHost)

**Antes (no Discord Developer Portal):** o bot precisa estar no servidor com permissões de **gerenciar cargos, gerenciar canais** e mensagens (ele cria a categoria, os canais e os cargos de cada divisão nova), e o cargo do bot precisa estar **acima** dos cargos que ele concede. Gere um **novo token** (*Bot → Reset Token*) se o antigo apareceu em algum lugar e cole em `bot\.env` (`DISCORD_TOKEN=`); o ID do servidor vai em `GUILD_ID=`. **Como criar o bot, convidá-lo ao servidor, ligar o intent e copiar o token e os IDs, passo a passo: Apêndice A2 e A3.**

**Arquivo `discord-ids.json`** (só no seu computador; **nunca** em repositório nem em conversa): abra o `bot\discord-ids.json` (o Passo 2 já o criou a partir de `bot/discord-ids.example.json`) e troque todos os `REPLACE_ME` por IDs reais (Discord → Configurações → Avançado → Modo desenvolvedor; clique direito → Copiar ID). Os canais de boas-vindas do servidor (`serverWelcome`), do clã (`clanWelcome` e `clanWelcome2`) e dos subadmins (`subadminChat`) precisam existir antes. Divisões novas **não** entram no arquivo: o bot as cria e o site guarda os IDs.

**Limites da FadeHost grátis:** 256 MB de RAM, 0,25 vCPU, 1 GB de tráfego por dia e 3 GB em `/data`. O bot cabe com folga (só chamadas de saída, sem gravar em disco).

**Notificações push:** as chaves VAPID já foram geradas no Passo 2 e gravadas no Pages e no cron pelo Passo 7. Nada a fazer aqui.

**Na FadeHost (caminho recomendado: “Upload your code”):**

1. Crie um zip **só da pasta `bot/`**, **sem** `node_modules`, e **com** o `discord-ids.json`:
   ```powershell
   $tmp = Join-Path $env:TEMP "t7ds-bot"
   Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
   New-Item -ItemType Directory $tmp | Out-Null
   Copy-Item bot\package.json, bot\package-lock.json, bot\tsconfig.json, bot\discord-ids.json $tmp
   Copy-Item bot\src (Join-Path $tmp "src") -Recurse
   Compress-Archive -Path "$tmp\*" -DestinationPath "$env:USERPROFILE\Desktop\bot-team7ds.zip" -Force
   Remove-Item $tmp -Recurse -Force
   ```
2. No painel da FadeHost, envie o zip. Comando de início: `npm start` (ela precisa rodar `npm install` antes; se tiver o campo, use `npm install && npm start`).
3. **Variáveis de ambiente** (painel, nunca no zip; os valores estão no seu `bot\.env`):
   - `DISCORD_TOKEN` = token do bot
   - `BOT_API_KEY` = o do `bot\.env` (**igual** ao gravado na Cloudflare; o Passo 2 já pôs o mesmo nos dois arquivos)
   - `GUILD_ID` = ID do servidor
   - `API_URL` = `https://team7ds.pages.dev` (https é obrigatório)
   - `DISCORD_IDS_PATH` = `./discord-ids.json`
4. **Console ao vivo** da FadeHost: rode `node -v` (precisa ser **22.22 ou maior**; a FadeHost não documenta a versão — se for menor, abra um ticket pedindo Node 22 LTS) e confira o log do bot: deve conectar ao Discord sem erro.
5. **Teste:** no Discord, o comando `/vincular` aparece; no site, **Perfil → Vincular Discord** gera um código de 8 símbolos que vale 10 minutos.

**Não validado:** se o plano grátis da FadeHost bloqueia a conexão WebSocket com o Discord (só HTTPS 443 está documentado). Se o bot ficar “conectando” sem entrar, abra um ticket pedindo liberar `gateway.discord.gg:443`. O site funciona sem o bot; só os cargos/avisos automáticos ficam na fila (a API guarda as tarefas e o bot as pega quando voltar).

---

## Passo 14 — Checklist final (15 minutos)

- [ ] `https://team7ds.pages.dev` abre e `/api/health` responde
- [ ] `wrangler d1 list` mostra o banco e `players` tem a sua conta como Fundador
- [ ] `pages secret list` mostra PEPPER, BOT_API_KEY, SHEETS_HMAC_SECRET, SHEETS_WEBAPP_URL e VAPID_*; `secret list` do cron mostra HMAC, URL e VAPID_*
- [ ] Só existe o Worker `team7ds-cron`, com 3 triggers
- [ ] Cadastro de teste → aparece em Gestão › Inscrições → aparece na planilha em até 5 min
- [ ] Bot online no Discord e `/vincular` funcionando
- [ ] Links de vaga reais preenchidos
- [ ] 2FA ligado na Cloudflare, Google, Discord e FadeHost (Guia 3)
- [ ] Cópia de `.dev.vars`, `bot\.env` e `bot\discord-ids.json` guardada fora do computador (pen drive ou papel); nenhum deles no repositório
- [ ] Search Console e Bing cadastrados (Guia 3)
- [ ] Backup feito (abaixo)

## Passo 15 — Backup, rotina e problemas

**Backup do banco (antes de qualquer migração e ao menos uma vez por semana):**

```powershell
New-Item -ItemType Directory backups -Force | Out-Null
npx wrangler d1 export DB --remote --output "backups\team7ds-$(Get-Date -Format yyyy-MM-dd).sql"
```

A pasta `backups/` tem dados pessoais: **guarde em lugar privado** e nunca a envie a repositório ou conversa. Para restaurar o D1 há também o **Time Travel** (painel da Cloudflare → D1 → Time Travel).

**Atualizar o site depois de mudar o código:**

```powershell
npm run test:all
npm run deploy
```

**Problemas comuns**

| Sintoma | Causa provável | Solução |
| :-- | :-- | :-- |
| Erro 500 ao cadastrar | `PEPPER` não gravado ou gravado com caractere extra | corrigir o `.dev.vars` e rodar `Enviar-Segredos` (Passo 7) |
| Ninguém consegue entrar depois de mexer em segredo | O `PEPPER` mudou | Voltar ao valor antigo (sua cópia fora do computador) |
| Planilha não atualiza | `SHEETS_HMAC_SECRET` diferente entre Cloudflare e Apps Script, URL antiga, ou cabeçalho da linha 2 alterado | Conferir os três (Passo 11); veja *Gestão › Integrações* |
| Bot não faz nada | `BOT_API_KEY` diferente, `API_URL` sem https, IDs errados | Conferir variáveis e o log |
| Crons duplicados | Worker antigo ainda vivo | Passo 3 (`npx wrangler delete --name NOME_ANTIGO`) |
| Mudei o `Code.gs` e nada mudou | Faltou nova versão da implantação | Passo 11 (nota final) |

---

## Apêndice A — Onde cada segredo, URL e ID vive, e como obter

Regra de ouro: **os valores nascem nos seus três arquivos locais** (`.dev.vars`, `bot\.env`, `bot\discord-ids.json`) e daí são **copiados** para a infraestrutura. Nenhum deles vai para o GitHub, para o `wrangler.jsonc`, para um zip de código ou para uma conversa.

### A1. Mapa completo

| Valor | Como obter | Arquivo local | Cloudflare Pages (site + API) | Worker `team7ds-cron` | Apps Script | FadeHost (painel) |
| :-- | :-- | :-- | :-: | :-: | :-: | :-: |
| `PEPPER` | gerado no Passo 2 | `.dev.vars` | **sim** | — | — | — |
| `SHEETS_HMAC_SECRET` | gerado no Passo 2 | `.dev.vars` | **sim** | **sim** | **sim** (propriedade do script) | — |
| `BOT_API_KEY` | gerado no Passo 2 (o **mesmo** valor nos dois arquivos) | `.dev.vars` e `bot\.env` | **sim** | — | — | **sim** |
| `SHEETS_WEBAPP_URL` | URL `/exec` da implantação do Apps Script (Passo 11) | `.dev.vars` | **sim** | **sim** | — | — |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | `node scripts/gen-vapid.mjs` (Passo 2 já faz) | `.dev.vars` | **sim** | **sim** | — | — |
| `VAPID_SUBJECT` | o endereço do site, `https://team7ds.pages.dev` (Passo 2 já preenche) | `.dev.vars` | **sim** | **sim** | — | — |
| `DISCORD_TOKEN` | Discord Developer Portal → Bot → *Reset Token* (A2) | `bot\.env` | — | — | — | **sim** |
| `GUILD_ID` | Discord → clique direito no ícone do servidor → *Copiar ID do servidor* (A2) | `bot\.env` | — | — | — | **sim** |
| `API_URL` | `https://team7ds.pages.dev` (https obrigatório, sem barra no fim) | `bot\.env` | — | — | — | **sim** |
| `DISCORD_IDS_PATH` | fixo: `./discord-ids.json` | `bot\.env` | — | — | — | **sim** |
| IDs de cargos e canais | Discord, modo desenvolvedor → *Copiar ID* (A3) | `bot\discord-ids.json` | — | — | — | **vai dentro do zip** do bot (é arquivo, não variável) |
| `database_id` do D1 | `npx wrangler d1 create team7ds-db` (Passo 0) | `wrangler.jsonc` (**não é segredo**) | usado no deploy | usado no deploy | — | — |
| Links de convite das vagas | convites reais do Discord e do WhatsApp | — (não é arquivo) | gravado no **banco D1** pelo site: *Gestão › Configurações › Vagas* | — | — | — |
| Login da Cloudflare | `npx wrangler login` (abre o navegador) | guardado pelo próprio wrangler no seu usuário do Windows, **fora** da pasta do projeto | — | — | — | — |

Leitura rápida de cada coluna:

- **Cloudflare Pages** recebe: `PEPPER`, `BOT_API_KEY`, `SHEETS_HMAC_SECRET`, `SHEETS_WEBAPP_URL`, `VAPID_*`. Quem grava é o `Enviar-Segredos` (Passo 7); a Cloudflare nunca mostra os valores de volta, só os nomes.
- **Worker `team7ds-cron`** recebe só o que as tarefas agendadas usam: `SHEETS_HMAC_SECRET`, `SHEETS_WEBAPP_URL` e `VAPID_*`. **Não** recebe `PEPPER` nem `BOT_API_KEY`.
- **Apps Script** recebe só o `SHEETS_HMAC_SECRET` (Passo 11, passo 3).
- **FadeHost** recebe as cinco variáveis do bot no painel e o zip da pasta `bot/` com o `discord-ids.json`.
- **O bot não lê o `bot\.env` sozinho** (está no README do bot): o arquivo existe para você guardar os valores e copiá-los para o painel da FadeHost. Para rodar o bot no seu computador, carregue o arquivo no terminal e inicie:

  ```powershell
  Get-Content bot\.env | ForEach-Object { if ($_ -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$') { Set-Item "env:$($Matches[1])" $Matches[2] } }
  cd bot
  npm ci
  npm start
  ```

  (Não rodei esse bloco no Windows; ele só lê as linhas `NOME=valor` e define as variáveis na janela atual. Não precisa fazer isso para a produção.)

### A2. Discord: criar o bot, pegar o token e o ID do servidor

1. Abra https://discord.com/developers/applications → **New Application** → dê um nome (ex.: `Team7DS Bot`).
2. Menu **Bot**:
   - **Reset Token** → **Copy**. O token aparece **uma vez só**: cole direto em `bot\.env` na linha `DISCORD_TOKEN=` (sem aspas). Se perder, é só resetar de novo (o antigo deixa de valer).
   - Em **Privileged Gateway Intents**, ligue **Server Members Intent** e salve. Sem isso o bot não entra.
3. Menu **OAuth2 → URL Generator**:
   - **Scopes:** `bot` e `applications.commands`.
   - **Bot Permissions:** *Manage Roles*, *Manage Channels*, *Kick Members*, *View Channels*, *Send Messages* e *Read Message History*.
   - Copie a URL gerada no fim da página, abra no navegador, escolha o servidor do clã e autorize (você precisa ter permissão de gerenciar o servidor).
4. No Discord, em **Configurações do servidor → Cargos**, arraste o cargo do bot para **cima** de todos os cargos que ele vai conceder ou remover (clã, administradores, recrutamento, divisões). Sem isso as tarefas falham com `ROLE_HIERARCHY`.
5. Ative o **Modo desenvolvedor**: Configurações do usuário → Avançado → Modo desenvolvedor. Agora aparece **Copiar ID** no menu de clique direito.
6. Clique direito no **ícone do servidor** → **Copiar ID do servidor** → cole em `bot\.env` em `GUILD_ID=` (só números, 17 a 20 dígitos).

### A3. Discord: preencher o `bot\discord-ids.json`

Para cada item: clique direito → **Copiar ID** (cargo: Configurações do servidor → Cargos; canal: na lista de canais). Cole o número entre aspas no lugar do `REPLACE_ME`. Crie antes o que ainda não existir.

| Chave | O que é | Obrigatório? |
| :-- | :-- | :-: |
| `roles.community` | cargo geral do servidor (o dos membros comuns) | sim |
| `roles.clan` | cargo do clã | sim |
| `roles.admins` | cargo de Administradores | sim |
| `roles.recruitment` | os **5** cargos de recrutamento (uma linha por cargo, cinco IDs) | sim |
| `channels.serverWelcome` | canal de boas-vindas do servidor | sim |
| `channels.clanWelcome` e `channels.clanWelcome2` | os dois canais de boas-vindas ao clã (um ID em cada) | sim |
| `channels.adminChat` | chat dos Administradores | sim |
| `channels.subadminChat` | chat dos subadmins | sim |
| `channels.staffNotice` | avisos de novo cadastro para a equipe | sim |
| `channels.techLog` | aceito pelo arquivo, mas nenhuma tarefa publica nele | não: pode ficar como está |
| `divisions` | **deixe vazio**: o bot cria categoria, canais e cargos de cada divisão nova e o site guarda os IDs | — |

Se algum ID obrigatório ficar como `REPLACE_ME`, o bot sobe em modo reduzido e as tarefas ligadas àquele ID falham com `CONFIG_MISSING` (aparece em *Gestão › Integrações*). Isso não derruba o site.

### A4. Cloudflare: o que você precisa levantar

- **Conta e login:** `npx wrangler login` (Passo 0). O token fica no seu usuário do Windows, não no projeto.
- **ID do banco:** sai no `npx wrangler d1 create team7ds-db` e vai em `wrangler.jsonc` (Passo 0). Esqueceu? `npx wrangler d1 list`.
- **Endereço do site:** `https://team7ds.pages.dev` (Passo 4 mostra o endereço real). É essa URL que vai em `API_URL` do bot e em `VAPID_SUBJECT`. Se o nome estiver ocupado, Passo 12 e depois repita o Passo 2 só nessas duas linhas.
- **Nada a configurar no painel da Cloudflare à mão:** projeto Pages, Worker de cron e crons nascem dos comandos `npm run pages:create` e `npm run deploy`.

### A5. Trocar um valor depois: onde atualizar

| Se mudar... | Atualize em todos estes lugares |
| :-- | :-- |
| `BOT_API_KEY` | `.dev.vars` → `Enviar-Segredos` (grava no Pages) → `bot\.env` → painel da FadeHost → reinicie o bot |
| `SHEETS_HMAC_SECRET` | `.dev.vars` → `Enviar-Segredos` (Pages e cron) → propriedade do Apps Script (Passo 11, item 3) |
| `SHEETS_WEBAPP_URL` | `.dev.vars` → `Enviar-Segredos` |
| `PEPPER` | **nunca** com contas existentes (ninguém mais entraria) |
| `DISCORD_TOKEN`, `GUILD_ID` | `bot\.env` → painel da FadeHost → reinicie o bot |
| `discord-ids.json` | edite o arquivo → gere o zip de novo (Passo 13) → envie à FadeHost |
