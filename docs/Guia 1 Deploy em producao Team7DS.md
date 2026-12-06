# Guia 1 — Deploy completo em produção do Team7DS

**Endereço final:** https://team7ds.pages.dev
**Arquitetura (opção A):** projeto **Cloudflare Pages `team7ds`** (site + API em `/api/*`) **+** Worker **`team7ds-cron`** (só as 3 tarefas agendadas) **+** banco **D1 `team7ds-db`** **+** planilha Google (espelho) **+** bot do Discord na **FadeHost**.

> Todos os comandos são para o **Windows PowerShell**, rodando **dentro da pasta do projeto** (onde está o `package.json`). Troque o caminho do primeiro comando pelo seu:
> ```powershell
> cd "C:\CAMINHO\DA\PASTA\team7ds"
> ```

## O que foi e o que NÃO foi testado (leia antes)

| Testado aqui (máquina local, sem Cloudflare real) | **Não** testado (só dá para saber fazendo) |
| :-- | :-- |
| Typecheck, lint, 425 testes automáticos (Worker 124 · Node 193 · site 108) e 58 testes e2e passam | `wrangler pages deploy` de verdade na sua conta |
| `npm run build` gera as duas pastas de deploy; `npm run deploy:sim` (22 conferências) passa; nenhum segredo vai para dentro delas | O nome `team7ds` estar livre no Pages (se não estiver, veja o **Passo 12**) |
| A pasta do cron foi aceita pelo wrangler em simulação (dry-run) | Os crons rodando na Cloudflare real (confira no **Passo 9**) |
| Os cabeçalhos de segurança passam no teste do build de produção local | O `X-Robots-Tag` nas rotas do app no Pages real (o `meta robots` do site cobre se falhar) |
| | Versão do Node e WebSocket na FadeHost (**Passo 11**) |

Por isso, cada etapa abaixo termina com **"Como saber que deu certo"**. Se algo não bater, **pare e me mande a mensagem de erro** (sem colar segredos).

---

## Ordem geral (resumo)

0. Preparar: Node, login, ID do banco
1. Ver se já existem contas no banco de produção (decide se dá para trocar o PEPPER)
2. Gerar segredos **novos**
3. Apagar o Worker antigo `team7ds` (workers.dev)
4. Criar o projeto Pages `team7ds`
5. Banco: aplicar as migrações
6. Publicar (`npm run deploy`)
7. Gravar os segredos
8. Conferir o site
9. Conferir os crons
10. Abrir o recrutamento e virar Fundador
11. Planilha Google (Apps Script)
12. Se o endereço do Pages não for exatamente `team7ds.pages.dev`
13. Bot do Discord (FadeHost)
14. Checklist final (15 minutos)
15. Backup, rotina e problemas
16. GitHub (depois, sem pressa)

---

## Passo 0 — Preparar

```powershell
node -v          # precisa ser 22.22 ou maior
npm ci           # instala exatamente o que está no package-lock.json
npx wrangler login
npx wrangler whoami
```

`wrangler whoami` deve mostrar o seu e-mail e a sua conta. Se aparecer mais de uma conta, o deploy pergunta em qual publicar: escolha a certa.

**ID do banco.** Abra `wrangler.jsonc` e confira a linha `"database_id"`. Se estiver `00000000-0000-0000-0000-000000000000`, troque pelo ID real:

```powershell
npx wrangler d1 list
```

Copie o ID da linha `team7ds-db` (o seu, criado antes, termina em `…e5993e9baf3d`) e cole em `wrangler.jsonc`. Não é segredo, pode ir para o GitHub.
O `npm run deploy` **se recusa** a rodar com o ID de zeros, então não tem como errar em silêncio.

**Como saber que deu certo:** `node -v` ≥ 22.22 e `wrangler d1 list` mostra `team7ds-db`.

---

## Passo 1 — Já existe alguma conta no banco de produção?

Isso decide o que você pode fazer com o `PEPPER` (o “tempero” das senhas). **Trocar o PEPPER com contas existentes impede todo mundo de entrar.**

```powershell
npx wrangler d1 execute DB --remote --command "SELECT COUNT(*) AS contas FROM players;"
```

- **`contas = 0`** → pode (e deve) trocar **todos** os segredos agora. Siga normalmente.
- **`contas > 0`** → **NÃO troque o PEPPER.** Gere só `BOT_API_KEY` e `SHEETS_HMAC_SECRET` novos e, no Passo 2, **não** inclua o PEPPER. Se o PEPPER antigo vazou de verdade e já há contas, me avise: o caminho é apagar as contas de teste ou pedir nova senha a todos, e isso é uma decisão sua.

---

## Passo 2 — Gerar segredos novos (e por que)

O seu `.dev.vars` já passou por conversa e por arquivos enviados. Trate os valores dele como **vazados**: **não** use os mesmos em produção.

O comando abaixo gera os segredos **só na memória desta janela do PowerShell**, grava num arquivo temporário e imprime **apenas os que você precisa copiar** para o Apps Script e para a FadeHost. Não feche a janela até terminar o guia.

```powershell
function Novo-Segredo { $b = New-Object byte[] 48; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b) }
$PEPPER = Novo-Segredo
$HMAC   = Novo-Segredo
$BOT    = Novo-Segredo
```

Guarde os três num **gerenciador de senhas** (Bitwarden, 1Password etc.) com os nomes `PEPPER`, `SHEETS_HMAC_SECRET`, `BOT_API_KEY`. **Sem o PEPPER guardado você perde as contas** se algum dia precisar refazer o ambiente.

Para ver um valor (só quando for colar no Apps Script ou na FadeHost), use `Set-Clipboard $HMAC` e cole com `Ctrl+V`, em vez de imprimir na tela.

---

## Passo 3 — Apagar o Worker antigo (workers.dev)

O primeiro teste foi publicado como Worker `team7ds` em `team7ds.team7ds1.workers.dev`, **com os 3 crons**. Se ele ficar vivo, os crons rodam em dobro e o limite de 5 por conta é desperdiçado.

Só apague **depois do Passo 1** (para ter certeza de que o banco de produção é o mesmo `team7ds-db`, que **não** é apagado junto: o banco é um recurso separado).

```powershell
npx wrangler delete --name team7ds
```

Confirme com `y`. **Como saber que deu certo:** abrir `https://team7ds.team7ds1.workers.dev` deixa de funcionar. O banco continua em `npx wrangler d1 list`.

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

O banco remoto já recebeu as migrações 0000 a 0003. Confirme (é seguro repetir):

```powershell
npm run db:migrate:remote
```

Deve dizer que não há migrações pendentes (ou aplicar só o que faltar). **Faça o backup antes de qualquer migração nova** (Passo 15).

---

## Passo 6 — Publicar

```powershell
npm run deploy
```

Esse comando faz, em ordem: typecheck → build → montagem das pastas `dist/pages` e `dist/cron` (com a **conferência de que nenhum segredo entrou**) → publica o Worker de cron → publica o site no Pages.

**Como saber que deu certo:** no fim aparece a URL do deploy do Pages. Se parar com um `✖`, leia a mensagem em português; as mais comuns:

| Mensagem | O que fazer |
| :-- | :-- |
| `database_id de marcação (zeros)` | Voltar ao Passo 0 e colar o ID real em `wrangler.jsonc` |
| `Conferência de segredos falhou` | Algo com valor de segredo entrou em `dist`. Não publique; me envie **só os nomes dos arquivos** listados |
| Erro de login/permissão | `npx wrangler login` de novo |
| Projeto `team7ds` não encontrado | Refazer o Passo 4 |

> O Pages **não** tem “Cron Triggers”; por isso o Worker `team7ds-cron` existe separado. Ele **não** tem endereço público.

---

## Passo 7 — Gravar os segredos

Cada parte só recebe os segredos de que precisa:

| Segredo | Pages (site + API) | Worker `team7ds-cron` |
| :-- | :-: | :-: |
| `PEPPER` | sim | — |
| `BOT_API_KEY` | sim | — |
| `SHEETS_HMAC_SECRET` | sim | sim |
| `SHEETS_WEBAPP_URL` | sim | sim |

`SHEETS_WEBAPP_URL` só existe depois do Passo 11. Por enquanto grave os outros. Usamos arquivos temporários (sem risco de quebra de linha escondida) e apagamos em seguida:

```powershell
# Pages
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

(Se você NÃO trocou o PEPPER por causa do Passo 1, apague a parte `PEPPER = $PEPPER;` do primeiro bloco.)

Conferir **apenas os nomes** (o Cloudflare nunca mostra valores):

```powershell
npx wrangler pages secret list --project-name team7ds
npx wrangler secret list --name team7ds-cron
```

> Mudar segredo no Pages só vale para **novos** deploys: rode `npm run deploy:site` de novo depois de gravar (ou `npm run deploy` inteiro).

```powershell
npm run deploy:site
```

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
4. Ative a **verificação em duas etapas** nas contas que mexem em tudo isso (Guia 2).

**Cuidado:** não use `SELECT *` em `players` nem cole resultados de consultas em chats; há dados pessoais.

---

## Passo 11 — Planilha Google (Apps Script)

A planilha é só **espelho**: o banco é a fonte oficial.

1. No Google Drive, abra **a planilha real do clã** (a que tem abas *Membros*, *Divisões* e *Histórico*).
2. **Extensões → Apps Script.** Apague o conteúdo, cole **todo** o `sheets/Code.gs` deste projeto e, em *Configurações do projeto*, marque “Mostrar arquivo de manifesto appsscript.json” e cole o conteúdo de `sheets/appsscript.json`.
3. **Configurações do projeto → Propriedades do script → Adicionar:** nome `SHEETS_HMAC_SECRET`, valor = o `$HMAC` (use `Set-Clipboard $HMAC` e cole). **Tem que ser exatamente o mesmo** gravado na Cloudflare.
4. **Implantar → Nova implantação → Tipo: Aplicativo da Web.** Executar como: **Eu**. Quem pode acessar: **Qualquer pessoa**. Autorize quando o Google pedir (aviso “app não verificado” é normal para scripts próprios: *Avançado → Acessar…*).
5. Copie a **URL do aplicativo da Web** (termina em `/exec`).
6. Grave a URL na Cloudflare e republique:

   ```powershell
   $URL = "COLE_AQUI_A_URL_QUE_TERMINA_EM_/exec"
   $f = Join-Path $env:TEMP "t7ds-url.json"
   @{ SHEETS_WEBAPP_URL = $URL } | ConvertTo-Json | Set-Content -Path $f -Encoding ascii
   npx wrangler pages secret bulk $f --project-name team7ds
   npx wrangler secret bulk $f --name team7ds-cron
   Remove-Item $f
   npm run deploy:site
   ```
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

O script lê o endereço atual de `src/content/site.ts` e troca em `index.html`, `robots.txt`, `sitemap.xml` e no exemplo do bot. Use o novo endereço em `API_URL` do bot e no Search Console. Se você **precisar** do nome exato `team7ds.pages.dev` e ele estiver ocupado, a alternativa é um domínio próprio (Guia 2, seção B8).

---

## Passo 13 — Bot do Discord (FadeHost)

**Antes (no Discord Developer Portal):** o bot precisa estar no servidor com permissões de gerenciar cargos e mensagens, e o cargo do bot precisa estar **acima** dos cargos que ele concede. Gere um **novo token** (*Bot → Reset Token*) se o antigo apareceu em algum lugar.

**Arquivo `discord-ids.json`** (no seu computador; **nunca** no GitHub): copie `bot/discord-ids.example.json` para `bot/discord-ids.json` e troque todos os `REPLACE_ME` por IDs reais (Discord → Configurações → Avançado → Modo desenvolvedor; clique direito → Copiar ID).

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
3. **Variáveis de ambiente** (painel, nunca no zip):
   - `DISCORD_TOKEN` = token do bot
   - `BOT_API_KEY` = o `$BOT` (**igual** ao gravado na Cloudflare)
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
- [ ] `pages secret list` mostra PEPPER, BOT_API_KEY, SHEETS_HMAC_SECRET, SHEETS_WEBAPP_URL; `secret list` do cron mostra HMAC e URL
- [ ] Worker `team7ds` antigo apagado; só `team7ds-cron` com 3 triggers
- [ ] Cadastro de teste → aparece em Gestão › Inscrições → aparece na planilha em até 5 min
- [ ] Bot online no Discord e `/vincular` funcionando
- [ ] Links de vaga reais preenchidos
- [ ] 2FA ligado na Cloudflare, Google, Discord, GitHub e FadeHost (Guia 2)
- [ ] Segredos guardados no gerenciador de senhas; `.dev.vars` antigo **apagado** ou com valores novos só de desenvolvimento
- [ ] Search Console e Bing cadastrados (Guia 2)
- [ ] Backup feito (abaixo)

## Passo 15 — Backup, rotina e problemas

**Backup do banco (antes de qualquer migração e ao menos uma vez por semana):**

```powershell
New-Item -ItemType Directory backups -Force | Out-Null
npx wrangler d1 export DB --remote --output "backups\team7ds-$(Get-Date -Format yyyy-MM-dd).sql"
```

A pasta `backups/` está no `.gitignore` (tem dados pessoais): **guarde em lugar privado**, nunca no GitHub. Para restaurar o D1 há também o **Time Travel** (painel da Cloudflare → D1 → Time Travel).

**Atualizar o site depois de mudar o código:**

```powershell
npm run test:all
npm run deploy
```

**Problemas comuns**

| Sintoma | Causa provável | Solução |
| :-- | :-- | :-- |
| Erro 500 ao cadastrar | `PEPPER` não gravado ou gravado com caractere extra | Regravar o segredo (Passo 7) e `npm run deploy:site` |
| Ninguém consegue entrar depois de mexer em segredo | O `PEPPER` mudou | Voltar ao valor antigo (gerenciador de senhas) |
| Planilha não atualiza | `SHEETS_HMAC_SECRET` diferente entre Cloudflare e Apps Script, URL antiga, ou cabeçalho da linha 2 alterado | Conferir os três (Passo 11); veja *Gestão › Integrações* |
| Bot não faz nada | `BOT_API_KEY` diferente, `API_URL` sem https, IDs errados | Conferir variáveis e o log |
| Crons duplicados | Worker antigo ainda vivo | Passo 3 |
| Mudei o `Code.gs` e nada mudou | Faltou nova versão da implantação | Passo 11 (nota final) |

---

## Passo 16 — GitHub (depois que tudo estiver no ar)

O deploy **não depende** do GitHub (é manual com `npm run deploy`). Quando for subir:

1. **Nunca** suba: `.dev.vars`, `bot/discord-ids.json`, `bot/.env`, `backups/`, `sheets/*.xlsx` (todos já estão no `.gitignore`; confira com `git status` **antes** do primeiro `git add`).
2. Antes do primeiro commit rode:
   ```powershell
   git init
   git add -A
   git status
   ```
   Leia a lista. Se aparecer qualquer um dos arquivos acima, **pare**.
3. Se o repositório for **público**, tire do `README.md` o link de convite do Discord (qualquer um poderia entrar sem passar pelo recrutamento) e revise `docs/` (podem citar nomes e IDs).
4. Use repositório **privado** enquanto puder; ative 2FA e as proteções do Guia 2.
5. O guia `Subir_o_Team7DS_no_GitHub_passo_a_passo.md` (do outro chat) está com contagem de arquivos antiga (o projeto mudou: tem `scripts/`, `public/robots.txt`, `public/sitemap.xml`, `public/og-image.jpg`, etc.). Use os **nomes** de arquivos dele como guia, mas confie na saída do `git status`, não nas contagens.
