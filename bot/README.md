# 🤖 Bot do Discord · 7DS E-SPORTS

Processo Node que roda 24 horas por dia, entra no servidor do clã e **executa no Discord o que o site manda**: cargos, mensagens, estrutura das divisões, limpeza do recrutamento e o comando `/vincular`.

> **Regra de ouro:** o bot **nunca decide regra de negócio**. Quem decide é o site (a API); o bot só lê tarefas, cumpre e avisa o resultado. Se o bot ficar fora do ar, nada se perde: as tarefas esperam na fila e são entregues quando ele voltar.

---

## 1. O que o bot faz

### 1.1 Cargos automáticos

O site calcula a lista de cargos que cada membro deve ter e o bot **deixa o Discord igual**: adiciona o que falta e remove só o que ele gerencia (clã, administradores, cargos de divisão e de liderança) que estiver fora da lista. Cargos que o servidor usa para outros fins **não são tocados**. Os cargos de recrutamento só saem quando o site manda (depois da decisão do recrutamento). Se a pessoa não está no servidor, a tarefa termina sem fazer nada.

- Os cargos são tratados por **chave estável** (`COMMUNITY`, `CLAN`, `ADMINS`, `DIVISION:<id>`, `SUBADMIN:<id>`), nunca pelo nome visual.
- Quem está **em recrutamento não mantém o cargo geral** do servidor: o bot o retira, tanto ao reconciliar quanto ao perceber que a pessoa ganhou um cargo de recrutamento.
- Antes de agir, confere se tem **Gerenciar Cargos** e se o cargo dele está **acima** dos cargos que vai mexer; se não, a tarefa falha com `ROLE_HIERARCHY` (nunca tenta "no escuro").
- Só age com a **identidade do Discord confirmada** (a pessoa vinculou a conta pelo `/vincular`). Sem isso, a tarefa falha com `IDENTITY_UNRESOLVED` e a equipe é avisada pelo site para conferir à mão.

### 1.2 Mensagens automáticas

Cada mensagem sai **depois de a pessoa realmente ganhar o cargo** (o bot só relata ganhos reais, comparando os cargos antes e depois). Menções são restritas à pessoa citada: **nunca** `@everyone`, `@here` ou cargos.

| Modelo                 | Quando                                                         | Onde (canal)             |
| :--------------------- | :------------------------------------------------------------- | :----------------------- |
| `SERVER_WELCOME`       | ganha o cargo geral do servidor (inclui quem já entra com ele) | `channels.serverWelcome` |
| `CLAN_WELCOME`         | ganha o cargo do clã                                           | `channels.clanWelcome`   |
| `CLAN_WELCOME_2`       | ganha o cargo do clã (segunda mensagem)                        | `channels.clanWelcome2`  |
| `DIVISION_WELCOME`     | ganha o cargo de membro de uma divisão                         | chat da divisão          |
| `ADMIN_ROLE_NOTICE`    | ganha o cargo de Administradores                               | `channels.adminChat`     |
| `SUBADMIN_ROLE_NOTICE` | ganha o cargo de subadmin de uma divisão                       | chat da divisão          |
| `SUBADMIN_CHAT_NOTICE` | ganha o cargo de subadmin de uma divisão                       | `channels.subadminChat`  |

Os textos ficam fixos em `src/core/messages.ts` (com o marcador `{usuario}`, trocado pela menção) e cada mensagem é uma **tarefa própria**: se uma falhar, a outra não se repete.

### 1.3 Aviso de novo cadastro

Quando alguém se cadastra no site, o bot publica em `channels.staffNotice` um aviso com **só** código, apelido, UID e plataforma de comunicação, mais a indicação de decidir no site. **Nunca** inclui nome, idade, WhatsApp ou Discord pessoal.

### 1.4 Estrutura das divisões

- **Divisão criada no site** (`DIVISION_CREATE`): o bot cria uma **categoria** com o nome da divisão, os canais **`chat-geral`** (texto) e **`chat-de-voz`** (voz) e os cargos **`<Divisão> · Membros`** e **`<Divisão> · Subadmins`** (sem permissões próprias, não mencionáveis).
  - A categoria e os canais ficam **visíveis só** para esses dois cargos e para o próprio bot (`@everyone` não vê); os canais herdam as mesmas regras.
  - Se `channels.subadminChat` estiver configurado, o cargo de subadmin da divisão ganha acesso de ver, escrever e ler o histórico nesse chat.
  - A tarefa é **idempotente**: se uma tentativa anterior parou no meio, a seguinte reaproveita o que já existe com o mesmo nome em vez de duplicar.
  - O bot devolve ao site os **IDs criados** (categoria, dois canais e dois cargos); o site os guarda e o bot os carrega ao iniciar.
- **Divisão apagada no site** (`DIVISION_DELETE`): o bot apaga os dois canais, a categoria e os dois cargos que ele criou (o que já não existe é ignorado). Desativar uma divisão **não** apaga nada no Discord.
- Divisões configuradas **à mão** no arquivo de IDs continuam valendo: o que está no arquivo prevalece sobre o que o site guardou.
- Exige as permissões **Gerenciar Cargos** e **Gerenciar Canais**.

### 1.5 Limpeza do recrutamento

Quem fez o teste **pelo Discord**, foi reprovado ou ficou ausente e **não era do servidor antes** é **expulso** (`KICK_RECRUITMENT_GUEST`), mas **só se**:

1. a identidade do Discord estiver confirmada;
2. a pessoa **não tiver nenhum cargo geral ou interno** (o bot **nunca expulsa quem já é do clã**);
3. o bot tiver permissão de **Expulsar Membros** e a pessoa for expulsável.

### 1.6 Comando `/vincular`

`/vincular codigo:XXXXXXXX` liga o Discord da pessoa à conta dela no site.

- O código tem **8 caracteres** (letras maiúsculas, exceto I e O, e números de 2 a 9), é gerado no Perfil do site, vale 10 minutos e é de uso único.
- O ID do Discord vem **sempre da interação assinada pelo Discord** (`interaction.user.id`), nunca de texto digitado.
- A resposta é **efêmera** (só a pessoa vê) e traduz cada situação: vinculado, código inválido ou expirado, Discord já vinculado, muitas tentativas, integração indisponível.
- O comando é registrado no servidor ao iniciar (precisa do escopo `applications.commands`).

### 1.7 Eventos do Discord que o bot relata ao site

| Evento do Discord                                | O que o bot faz                                                                                                                                                                                             |
| :----------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pessoa **ganha um cargo** (`GuildMemberUpdate`)  | relata `ROLE_GAINED` (só ganhos reais, com deduplicação de 60 s); se o cargo ganho for de recrutamento, relata `RECRUITMENT_STARTED` (informando se a pessoa já tinha o cargo geral) e retira o cargo geral |
| Pessoa **entra no servidor** (`GuildMemberAdd`)  | os cargos que já vieram com ela contam como ganhos (o convite público concede o cargo geral)                                                                                                                |
| Pessoa **sai do servidor** (`GuildMemberRemove`) | relata `MEMBER_LEFT`                                                                                                                                                                                        |

### 1.8 Estado e batimento

A cada 45 segundos o bot envia um **batimento** (estado `READY`, `DEGRADED` ou `STOPPING`, hora de início, servidor e o último código de erro). O site considera o bot **offline** após 90 segundos sem batimento e mostra o estado na tela de Integrações.

---

## 2. Arquitetura

```
 Discord (Gateway + REST)                      Site (API em /api/bot/*)
        ▲   │                                         ▲   │
        │   ▼                                         │   ▼
 ┌────────────────────┐   porta DiscordPort   ┌─────────────────────┐
 │ discord/adapter.ts │◄──────────────────────│  core/executor.ts   │
 │ (única parte que   │                       │  (cumpre tarefas,   │
 │  conhece discord.js)│                      │   idempotente)      │
 └────────────────────┘                       └──────────▲──────────┘
        ▲                                                │
        │ eventos                              ┌──────────┴──────────┐
 ┌──────┴─────────┐                            │   core/loop.ts      │
 │ core/gateway.ts│───────────────────────────►│ busca (lease) →     │
 │ (ganhos de     │   core/client.ts (HTTP)    │ executa → conclui/  │
 │  cargo, saída) │◄───────────────────────────│ falha + batimento   │
 └────────────────┘                            └─────────────────────┘
```

**Núcleo sem dependência do Discord.** Tudo o que importa (laço, executor, mapeamento de cargos, regras de segurança) fica em `src/core/` e conversa com o Discord por uma **porta** (`DiscordPort`, em `ports.ts`). O **adaptador** (`src/discord/adapter.ts`) é a única parte que conhece o `discord.js`. Por isso o núcleo é testado sem rede e sem servidor real.

### 2.1 Ciclo de uma tarefa (polling com lease)

1. **Busca:** `GET /bot/discord/jobs?limit=10&botId=…`. O site **arrenda** até 10 tarefas ao bot por 2 minutos e entrega, em cada uma, um `leaseToken` e os **dados do momento** (mínimos e autorizados; nunca contatos).
2. **Execução:** `executor.ts` cumpre a tarefa. Cada função é **idempotente**: repetir não duplica cargo, mensagem nem expulsão perigosa.
3. **Conclusão:** `POST /bot/discord/jobs/:id/complete` (na criação de divisão, com os IDs criados) ou `/fail` com um **código fixo** de erro, **sempre com o `leaseToken`**. Se o site não aceitar a conclusão, a tarefa é reentregue (e, por ser idempotente, não causa dano).
4. **Espera até a próxima busca:** 500 ms se havia tarefas; sem tarefas, 5 s dobrando a cada 6 buscas vazias até **15 s** (economiza a cota diária do site); com a API fora do ar, recuo exponencial até **60 s**; sempre com variação de ±20% para não bater na API em instantes fixos.

Tipos de tarefa: `RECONCILE_MEMBER`, `SEND_MESSAGE`, `ADMIN_ROLE_NOTICE`, `SUBADMIN_ROLE_NOTICE`, `REGISTRATION_NOTICE`, `KICK_RECRUITMENT_GUEST`, `DIVISION_CREATE` e `DIVISION_DELETE`.

### 2.2 Modo degradado

Se o arquivo de IDs estiver ausente, inválido ou ainda com valores de exemplo, o bot **sobe mesmo assim** em estado `DEGRADED` (o mesmo estado aparece quando a API do site falha em mais de duas buscas seguidas): o que não depende da configuração faltante continua funcionando e as tarefas afetadas falham com `CONFIG_MISSING` (nunca "adivinha" um ID). O estado e o problema aparecem no site.

### 2.3 Encerramento e login

- `SIGINT` e `SIGTERM` encerram de forma limpa: o laço para, um último batimento `STOPPING` é enviado e a conexão é fechada.
- Se o **login no Discord falhar**, o bot espera **5 minutos** antes de sair. Assim, uma hospedagem que reinicia o processo em laço não gasta o limite de 1.000 logins (IDENTIFY) por 24 horas do Discord (estourar esse limite reinicia o token). Com 5 minutos de espera são no máximo 288 por dia.

### 2.4 Estrutura de pastas

```
bot/
├─ package.json · package-lock.json · tsconfig.json
├─ .env.example                  variáveis de ambiente (modelo)
├─ discord-ids.example.json      IDs de cargos e canais (modelo)
└─ src/
   ├─ index.ts                   monta tudo: config, cliente Discord, comando, eventos, laço
   ├─ config.ts                  lê e valida as variáveis de ambiente
   ├─ core/                      núcleo (sem discord.js)
   │  ├─ loop.ts                 laço: busca, executa, conclui/falha, batimento, recuo
   │  ├─ executor.ts             cumpre cada tipo de tarefa
   │  ├─ gateway.ts              eventos do Discord → site (ganho de cargo, entrada, saída)
   │  ├─ client.ts               cliente HTTP da API do site (Bearer, tempo limite 10 s)
   │  ├─ ids.ts                  leitura do arquivo de IDs e mapa chave ⇄ ID de cargo
   │  ├─ messages.ts             textos das mensagens automáticas
   │  ├─ link-command.ts         lógica do /vincular
   │  ├─ ports.ts · types.ts     porta do Discord, tipos e códigos de erro
   └─ discord/
      └─ adapter.ts              adaptador de discord.js (única parte que usa a biblioteca)
```

---

## 3. Stack

| Item                                     | Uso                                                                                                                             |
| :--------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------ |
| **Node.js ≥ 22.22** (recomendado 24 LTS) | ambiente de execução; pacote ESM (`"type": "module"`)                                                                           |
| **TypeScript ~6.0**                      | modo estrito, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`; alvo ES2023, módulos `NodeNext` |
| **discord.js ^14.28**                    | conexão com o Discord (Gateway e REST); _intents_: `Guilds` e `GuildMembers`                                                    |
| **tsx ^4.23**                            | executa o TypeScript direto (`npm start`), sem etapa de build                                                                   |
| **Vitest ^5**                            | testes do núcleo                                                                                                                |
| **@types/node**                          | tipos do Node                                                                                                                   |

O bot é um **pacote separado** do site (próprio `package.json` e `package-lock.json`) e não tem banco de dados: todo o estado fica no site.

---

## 4. Configuração

### 4.1 Variáveis de ambiente

Em produção ficam **só no painel da hospedagem**, nunca no repositório. O bot **não lê arquivo `.env` sozinho**; no computador, defina-as no terminal antes de iniciar.

| Variável           | Obrigatória | O que é                                                                                              |
| :----------------- | :---------: | :--------------------------------------------------------------------------------------------------- |
| `DISCORD_TOKEN`    |     sim     | token do bot (Discord Developer Portal → Bot)                                                        |
| `BOT_API_KEY`      |     sim     | chave que autentica o bot na API do site (a mesma gravada no site)                                   |
| `GUILD_ID`         |     sim     | ID do servidor do clã (17 a 20 dígitos)                                                              |
| `API_URL`          |     sim     | endereço do site, por exemplo `https://team7ds.pages.dev`; só `https` (`http` apenas em `localhost`) |
| `DISCORD_IDS_PATH` |     não     | caminho do arquivo de IDs (padrão `./discord-ids.json`)                                              |

Se faltar variável ou houver valor inválido, o bot **recusa iniciar** e a mensagem cita só o **nome** da variável, nunca o valor.

### 4.2 Arquivo de IDs (`discord-ids.json`)

Copie `discord-ids.example.json` para `discord-ids.json` (ele é ignorado pelo Git e **nunca** deve ir para o repositório) e troque cada `REPLACE_ME` por um ID real: no Discord, _Configurações → Avançado → Modo desenvolvedor_, depois botão direito → **Copiar ID**.

| Chave                                            | O que é                                                                                                                        |
| :----------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------- |
| `roles.community`                                | cargo geral do servidor                                                                                                        |
| `roles.clan`                                     | cargo do clã                                                                                                                   |
| `roles.admins`                                   | cargo de Administradores                                                                                                       |
| `roles.recruitment`                              | os **5** cargos de recrutamento                                                                                                |
| `divisions`                                      | **deixe vazio**: as divisões são criadas pelo bot e guardadas no site (só preencha à mão uma divisão que já exista no Discord) |
| `channels.serverWelcome`                         | boas-vindas do servidor                                                                                                        |
| `channels.clanWelcome` · `channels.clanWelcome2` | as duas mensagens de boas-vindas ao clã (um canal cada)                                                                        |
| `channels.adminChat`                             | chat dos Administradores                                                                                                       |
| `channels.subadminChat`                          | chat dos subadmins (o cargo de subadmin de cada divisão criada ganha acesso)                                                   |
| `channels.staffNotice`                           | avisos de novo cadastro para a equipe                                                                                          |
| `channels.techLog`                               | aceito no arquivo, mas nenhuma tarefa publica nele                                                                             |

### 4.3 No Discord Developer Portal e no servidor

- **Intent privilegiado:** ligue **Server Members Intent** (_Bot → Privileged Gateway Intents_). Sem ele o login é recusado.
- **Convite do bot:** escopos `bot` e `applications.commands`.
- **Permissões** do bot: **Gerenciar Cargos**, **Gerenciar Canais**, **Expulsar Membros**, **Ver Canais**, **Enviar Mensagens** e **Ler o Histórico**.
- **Hierarquia:** o cargo do bot precisa estar **acima** de todos os cargos que ele concede, remove ou cria.

---

## 5. Como executar

```bash
cd bot
npm ci
# defina as variáveis (exemplo no PowerShell)
$env:DISCORD_TOKEN="..."; $env:BOT_API_KEY="..."; $env:GUILD_ID="..."; $env:API_URL="https://team7ds.pages.dev"
npm start            # tsx src/index.ts
npm run typecheck    # confere os tipos
npm test             # testes
```

Na hospedagem: envie o código da pasta `bot/` (sem `node_modules`, **com** o `discord-ids.json`), use o comando de início `npm start` (rodando `npm install` antes), cadastre as variáveis de ambiente no painel e confira no console que `node -v` mostra **22.22 ou mais** e que o log registra a conexão com o Discord. A hospedagem precisa permitir saída para `discord.com`, para `gateway.discord.gg` (conexão WebSocket, porta 443) e para o endereço do site.

---

## 6. Comunicação com o site

Todas as chamadas vão para `{API_URL}/api/…`, com o cabeçalho `Authorization: Bearer <BOT_API_KEY>` e **tempo limite de 10 s**. O cliente nunca registra a chave nem o corpo das respostas.

| Chamada                                  | Para quê                                                              |
| :--------------------------------------- | :-------------------------------------------------------------------- |
| `GET /bot/discord/divisions`             | ao iniciar: carrega os IDs das divisões criadas pelo bot              |
| `GET /bot/discord/jobs?limit=10&botId=…` | arrenda tarefas                                                       |
| `POST /bot/discord/jobs/:id/complete`    | conclui (com `leaseToken`; na criação de divisão, com os IDs criados) |
| `POST /bot/discord/jobs/:id/fail`        | falha com um código fixo (com `leaseToken`)                           |
| `POST /bot/discord/heartbeat`            | batimento (estado, início, servidor, último erro)                     |
| `POST /bot/discord/link/complete`        | conclui o `/vincular` (código e ID do Discord)                        |
| `POST /bot/discord/events`               | `ROLE_GAINED`, `RECRUITMENT_STARTED` e `MEMBER_LEFT`                  |

Se a API recusar a chave (`403`), o log avisa para conferir a `BOT_API_KEY` no bot e no site.

### Códigos de erro (a API nunca recebe texto livre)

| Código                                                | Significado                                             |
| :---------------------------------------------------- | :------------------------------------------------------ |
| `MISSING_PERMISSIONS`                                 | falta permissão no Discord (cargos, canais ou expulsar) |
| `ROLE_HIERARCHY`                                      | o cargo do bot não está acima dos cargos envolvidos     |
| `UNKNOWN_MEMBER` · `UNKNOWN_ROLE` · `UNKNOWN_CHANNEL` | membro, cargo ou canal não existe (mais)                |
| `RATE_LIMITED`                                        | limite de requisições do Discord                        |
| `NETWORK`                                             | falha de rede ou erro `5xx`                             |
| `CONFIG_MISSING`                                      | ID ausente ou de exemplo no arquivo de configuração     |
| `IDENTITY_UNRESOLVED`                                 | a pessoa ainda não vinculou o Discord                   |
| `DISCORD_API` · `UNKNOWN`                             | outro erro do Discord ou inesperado                     |

O site trata os erros permanentes (permissão, hierarquia, configuração, cargo ou canal inexistente) como definitivos e os demais como passíveis de nova tentativa, com espera crescente.

---

## 7. Segurança e privacidade

- **Intents mínimos** (`Guilds` e `GuildMembers`); o bot não lê o conteúdo de mensagens.
- **Sem decisão própria:** o bot só executa tarefas autenticadas da API.
- **Identidade do Discord** vem da interação assinada pelo Discord, nunca de texto digitado.
- **Menções restritas** à pessoa citada: nunca `@everyone`, `@here` ou cargos.
- **Dados mínimos:** o aviso de cadastro leva só código, apelido, UID e plataforma de comunicação.
- **Expulsão protegida:** nunca atinge quem tem cargo interno ou geral e só ocorre com a identidade confirmada.
- **Segredos** (`DISCORD_TOKEN`, `BOT_API_KEY`) só em variáveis de ambiente; **logs** citam apenas códigos e nomes de variáveis, nunca valores.
- **Arquivo de IDs** fora do repositório.

---

## 8. Testes

`npm test` roda o Vitest sobre o núcleo: executor (cargos, expulsão protegida, mensagens, estrutura de divisão), laço (recuo, batimento, falhas), eventos do Gateway, leitura do arquivo de IDs, cliente HTTP, `/vincular` e validação de configuração. O adaptador de `discord.js` é a única parte sem teste de unidade, porque depende de um servidor Discord real.
