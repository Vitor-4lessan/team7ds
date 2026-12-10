# Guia 3 — Boas práticas de segurança e de aparecer nas pesquisas (Team7DS)

Este guia tem duas partes: **A. Segurança** (proteger contas, segredos, dados dos jogadores) e **B. Aparecer nas buscas** (Google, Bing, redes sociais). A parte A é mais importante: o site guarda **dados pessoais** de jogadores (nome, idade, contatos).

Comandos no **Windows PowerShell**, dentro da pasta do projeto.

---

# PARTE A — SEGURANÇA

## A1. O que o projeto já faz por você (não precisa mexer)

- Senha derivada **no navegador** e guardada só como hash no servidor, com um “tempero” secreto (`PEPPER`); `/api/me` nunca devolve dado de acesso.
- Cookie de sessão `HttpOnly`/`SameSite`, sessão curta para a equipe (12 h ocioso / 7 dias no máximo), limite de tentativas de login e de cadastro, verificação de origem (CSRF) e limite de tamanho do corpo.
- Permissões por papel (Fundador, Administrador, Subadmin) conferidas **no servidor**; Administrador nasce sem nenhuma permissão; campos pessoais ocultos até o Fundador liberar.
- Cabeçalhos de segurança em `public/_headers` (CSP restritiva, `nosniff`, HSTS, `frame-ancestors 'none'`, Referrer-Policy, Permissions-Policy). A CSP só permite scripts do próprio site: se um dia aparecer um script externo (analytics, chat), ele será bloqueado até você alterar `_headers` de propósito.
- A planilha só aceita lotes **assinados** (HMAC) com validade de 5 minutos e lista fechada de campos; texto que começa com `=`, `+`, `-`, `@` é gravado como texto (sem injeção de fórmula).
- O script de deploy **recusa** publicar se achar `.dev.vars`, `.env`, source map ou qualquer valor do seu `.dev.vars` dentro dos arquivos que vão para a Cloudflare.
- Testes automáticos cobrem permissões, XSS, injeção de SQL, origem, tamanho de corpo e cabeçalhos.

**Limites honestos:** isso protege o **código**. Não protege contra senha fraca de administrador, conta sem 2FA, segredo vazado, ou alguém da equipe repassando dados. A lista abaixo cobre esses pontos.

## A2. Segredos (o mais urgente)

| Segredo | Onde vive | Se vazar |
| :-- | :-- | :-- |
| `PEPPER` | Cloudflare (Pages) + gerenciador de senhas | Troque **só se não houver contas** (trocar depois impede todo mundo de entrar) |
| `SHEETS_HMAC_SECRET` | Cloudflare (Pages e cron) + Propriedades do script no Apps Script | Gere novo, grave nos **3** lugares, republique |
| `BOT_API_KEY` | Cloudflare (Pages) + variáveis da FadeHost | Gere novo, grave nos **2** lugares, republique, reinicie o bot |
| `SHEETS_WEBAPP_URL` | Cloudflare (Pages e cron) | Implante nova versão no Apps Script com URL nova |
| `DISCORD_TOKEN` | Só na FadeHost | *Discord Developer Portal → Bot → Reset Token* e atualize na FadeHost |
| Token do Cloudflare/`wrangler login` | Seu computador | Revogue em *Cloudflare → My Profile → API Tokens / Sessões* |

Regras de ouro:

1. **Nunca** cole segredo em chat, e-mail, print, issue do GitHub, nem em conversa com IA. O seu `.dev.vars` já foi enviado em arquivos e colado em conversa: trate esses valores como **comprometidos** e use valores **novos** em produção (o Guia 2, Passo 2, faz isso).
2. Segredos de produção ficam no painel da Cloudflare/FadeHost/Apps Script e num **gerenciador de senhas**. O `.dev.vars` serve só para o seu computador, com valores **diferentes** dos de produção.
3. Para ver se algum segredo foi parar no GitHub, use o rastreamento de segredos (A4) e, se aconteceu, **troque o segredo** (apagar o commit não adianta: o histórico guarda).
4. Rotação: troque `BOT_API_KEY`, `SHEETS_HMAC_SECRET` e o token do bot **a cada 6 a 12 meses**, e sempre que alguém da equipe técnica sair.
5. Princípio do menor privilégio: use o **login do wrangler** (OAuth) no seu PC; se criar token de API para automação, dê só “Cloudflare Pages: Edit”, “Workers Scripts: Edit” e “D1: Edit”, na sua conta, com data de validade.

## A3. Contas que mandam em tudo (ative 2FA em todas)

Quem entra em uma destas contas controla o site, o banco ou o bot:

- **Cloudflare** (site, banco, segredos) → *My Profile → Authentication → Two-Factor*; prefira app autenticador ou chave de segurança, **não** SMS. Guarde os **códigos de recuperação** off-line.
- **Google** da planilha e do Apps Script (a planilha tem dados pessoais) → verificação em duas etapas; compartilhe a planilha só com quem precisa, como **Leitor** quando bastar.
- **GitHub** → 2FA obrigatório; chaves de acesso (passkeys) são ainda melhores.
- **Discord** do Fundador, dos Administradores e do dono da aplicação do bot → 2FA (no servidor, em *Configurações → Moderação*, dá para exigir 2FA de quem tem cargos com poder de moderação).
- **FadeHost** → 2FA se oferecido; senha única e longa.
- **E-mail** que recebe recuperação de todas essas contas → é a chave-mestra: 2FA e senha exclusiva.

Senhas: gerenciador de senhas, **uma por serviço**, 16+ caracteres. Nunca reaproveitar a senha do jogo.

## A4. GitHub

1. Repositório **privado** enquanto possível. Se for público: **tire o link de convite do Discord do `README.md`** (qualquer pessoa entraria sem passar pelo recrutamento) e revise `docs/` por nomes, IDs e e-mails.
2. Antes do primeiro `git add`, confira que o `.gitignore` cobre `.dev.vars`, `bot/.env`, `bot/discord-ids.json`, `backups/`, `sheets/*.xlsx` — e rode `git status` lendo a lista.
3. *Settings → Code security*: ative **Secret scanning** e **Push protection**, **Dependabot alerts** e **Dependabot security updates**.
4. *Settings → Branches → proteger `main`*: exigir pull request, exigir que os testes passem, bloquear push forçado.
5. Quem não precisa escrever no código não recebe permissão de escrita.
6. Dependências: de vez em quando rode `npm audit` e leia o resultado. **Situação em 05/12/2026:** `npm audit --omit=dev` (o que roda em produção) = **0 vulnerabilidades**; o `npm audit` completo aponta 17 em ferramentas de desenvolvimento (wrangler/miniflare, eslint, drizzle-kit), que rodam só no seu computador. Atenção: o “conserto” forçado sugerido para `drizzle-kit` é um **rebaixamento** para a versão 0.18.1 — mais um motivo para nunca usar `--force`. **Nunca** use `npm audit fix --force` (ele troca versões principais e pode quebrar o projeto sem aviso); atualize pacote a pacote e rode `npm run test:all` antes de publicar.

## A5. Cloudflare

- **Bot Fight Mode** (grátis) e **Security Level** em *Security → Settings* ajudam contra automação; no `pages.dev` nem todas as regras de WAF estão disponíveis (são do domínio próprio) — não conte com elas como única proteção. As proteções reais (limite de tentativas, origem, CSP) já estão no código.
- **Alertas:** em *Notifications*, ative aviso de deploy com falha e de uso próximo do limite do plano gratuito.
- **Logs:** o código só registra o **tipo** do erro (nunca mensagens com dados). Use `npx wrangler tail team7ds-cron` para o cron e, para o site, *Pages → team7ds → Functions → Real-time Logs*.
- **Quem tem acesso à conta Cloudflare:** convide pessoas só se for imprescindível, com o papel mínimo; revise a lista de membros a cada trimestre.
- **Domínio próprio (opcional, recomendado a médio prazo):** permite WAF/regras de limite, e-mail de contato com o seu domínio e URL que não muda se você trocar de hospedagem. Veja B8.

## A6. Dados dos jogadores (LGPD) e boas práticas da equipe

- O site coleta o mínimo e diz isso nas páginas **/privacidade** e **/termos** (já inclusas). Mantenha-as **verdadeiras**: se mudar o que coleta ou com quem compartilha, atualize `src/content/legal.ts` (e a data `LEGAL_UPDATED`) e publique.
- **Quem vê o quê:** deixe o Administrador sem campos pessoais (`Gestão → Configurações → Campos visíveis`) a menos que realmente precise. Libere só os grupos necessários.
- **Pedido de exclusão ou correção:** atenda por contato. Para apagar uma conta use `scripts/delete-player.sql` (leia o cabeçalho do arquivo e **faça backup antes**).
- **Equipe:** combine por escrito que dados de jogadores (nome, idade, WhatsApp) **não** saem do painel/planilha, não vão para prints em grupos e não são exportados sem motivo. Tire o acesso (cargo Administrador, Google, Discord de staff) **no mesmo dia** em que alguém sair.
- **Menores de idade:** o clã recebe jogadores jovens. Colete só o necessário e não divulgue idade/nome de ninguém publicamente.
- **Planilha:** é espelho. Não digite dados nela esperando que voltem ao site; limite quem edita; ative o histórico de versões do Google.
- **Backups:** `backups/*.sql` tem dados pessoais. Guarde em pasta privada/criptografada, apague os antigos (mantenha 4 a 8 semanais) e nunca envie ao GitHub.
- **Incidente:** se suspeitar de vazamento, na ordem: (1) trocar segredos e sessões (apagar a tabela de sessões desloga todos: peça a ajuda neste projeto), (2) trocar senhas/2FA das contas de A3, (3) avisar os jogadores afetados de forma simples, (4) registrar o que houve.

## A7. Rotina de segurança (resumo)

| Quando | O quê |
| :-- | :-- |
| Toda semana | Backup do D1; olhar *Gestão → Integrações* (planilha/Discord saudáveis) |
| Todo mês | `npm audit` (sem `--force`); ver alertas do Dependabot; revisar lista de Administradores/Subadmins |
| A cada trimestre | Revisar quem tem acesso à Cloudflare, Google, GitHub, FadeHost |
| A cada 6–12 meses | Rotacionar `BOT_API_KEY`, `SHEETS_HMAC_SECRET`, token do bot |
| Sempre que alguém sair | Tirar cargos e acessos no mesmo dia |

---

# PARTE B — APARECER NAS PESQUISAS

## B1. Expectativa realista (leia primeiro)

- **Ninguém garante** posição no Google. O que dá para fazer é: deixar o site **fácil de encontrar e entender** pelo buscador e **dar motivos** para outros sites apontarem para ele.
- O site está em `team7ds.pages.dev`, um **subdomínio compartilhado**. Funciona e pode ser indexado, mas **o endereço não é seu** e tem pouca autoridade inicial. Pesquisar o **nome exato** (“7DS E-SPORTS Blood Strike”) é o que tende a funcionar primeiro; palavras genéricas (“clã Blood Strike”) são muito disputadas e podem levar meses ou nunca aparecer na primeira página.
- Indexação leva de **dias a semanas**. Quem ainda não usa o site não é culpa de SEO: o recrutamento passa muito mais por **TikTok e Discord** do que por busca.

## B2. O que o projeto já tem (esta entrega)

| Item | Onde | O que faz |
| :-- | :-- | :-- |
| Título e descrição por página | `src/content/site.ts` + `src/lib/seo.ts` | Cada página pública tem descrição própria (50–160 caracteres) e título único (`7DS E-SPORTS — <página>`) |
| Endereço canônico | `src/lib/seo.ts` e `index.html` | Diz ao Google qual é a URL oficial de cada página (sem `?` nem barra final) |
| `robots.txt` | `public/robots.txt` | Libera o site, bloqueia só `/api/` e aponta o sitemap |
| `sitemap.xml` | `public/sitemap.xml` | Lista as 5 páginas públicas: `/`, `/recrutamento`, `/privacidade`, `/termos`, `/contato` |
| Áreas privadas fora das buscas | `public/_headers` + meta robots | `/login`, `/painel/*`, `/gestao/*` e páginas inexistentes ficam `noindex` (deliberadamente **não** bloqueadas no robots.txt: se fossem bloqueadas, o Google não leria o `noindex`) |
| Imagem de compartilhamento | `public/og-image.jpg` (1200×630) | Aparece em prévias do WhatsApp, Discord, Facebook, X (o `favicon.ico` **não** funciona para isso) |
| Dados estruturados | `index.html` (JSON-LD `Organization`) | Ajuda o Google a ligar o nome do clã ao TikTok |
| Ícone do site | `index.html` | Corrigido para `image/x-icon` (estava como SVG) |

**Pontos de atenção:** o site é um aplicativo React (SPA). O **Google executa JavaScript** e lê os títulos/descrições por página; já os **robôs de prévia** (WhatsApp, Discord, X) **não** executam e leem só o `index.html` — por isso a prévia de qualquer link do site mostra o título/descrição da home. Isso é esperado. Trocar isso exigiria renderização no servidor ou páginas pré-geradas (mudança grande; só vale se a busca virar prioridade).

## B3. Passo a passo depois do deploy

### 1) Google Search Console (grátis, o mais importante)
1. Acesse https://search.google.com/search-console e entre com a conta Google do clã.
2. **Adicionar propriedade → “Prefixo do URL”** → `https://team7ds.pages.dev/` (não existe “domínio” para `pages.dev`).
3. Verificação: escolha **“Tag HTML”**; o Google dá uma linha `<meta name="google-site-verification" content="…">`. Cole-a no `<head>` do `index.html`, **antes** de `</head>`, rode `npm run deploy:site` e clique em **Verificar**.
4. **Sitemaps → adicionar** `sitemap.xml` → **Enviar**. Status esperado: “Êxito”, 5 páginas descobertas.
5. **Inspeção de URL** → cole `https://team7ds.pages.dev/` → **Testar URL ativa** → **Solicitar indexação**. Repita para `/recrutamento` e `/contato`.
6. Depois de alguns dias, veja **Páginas** (indexadas × excluídas) e **Desempenho** (o que pessoas pesquisaram).
   - Se `/login`, `/painel` ou `/gestao` aparecerem como “Excluída por noindex”: **está correto**.

### 2) Bing Webmaster Tools (grátis, 5 minutos)
https://www.bing.com/webmasters → **Importar do Google Search Console** (mais rápido) ou verificar por meta tag. Envie o mesmo `sitemap.xml`. O Bing alimenta também DuckDuckGo e outras buscas.

### 3) Testar como aparece
- **Inspeção de URL → Ver página testada** no Search Console mostra o que o Google renderizou (título, texto, `noindex` onde esperado).
- Cole `https://team7ds.pages.dev/` no WhatsApp/Discord e veja a prévia (se mostrar a imagem antiga, é cache; o Discord e o Facebook têm “depurador” próprio para limpar).
- Teste de resultados avançados (dados estruturados): https://search.google.com/test/rich-results com a home.

## B4. Conteúdo: o que realmente faz diferença

- Escreva para **pessoas** que procuram um clã: quem somos, requisitos, plataformas, horários, como é o teste, como entrar. A home já traz as regras e o “Como entrar”; mantenha o texto **atual** (data de atualização, vagas abertas).
- Use as **palavras que o jogador pesquisa**, sem encher de repetição: “clã de Blood Strike”, “recrutamento”, “jogar em equipe”, “casual” e “competitivo” (já estão nos títulos/descrições).
- Uma página nova só ajuda se tiver **conteúdo útil e único** (ex.: “Como funciona o teste de avaliação”, “Regras do clã”). Se criar, adicione-a em `INDEXABLE` (`src/content/site.ts`) **e** em `public/sitemap.xml` — o teste `worker/test-node/seo.test.ts` falha se os dois divergirem.
- Evite texto copiado de outros sites (o Google ignora duplicados).
- Imagens do próprio clã (prints, logo) com **texto alternativo** descritivo (também é acessibilidade; o projeto já exige contraste e foco visível).

## B5. Links que apontam para o site (o que mais pesa para um site novo)

Coloque o endereço **exato** `https://team7ds.pages.dev/` em:

1. **Bio do TikTok** (@team7ds.bs), no campo de link.
2. **Servidor do Discord** (canal de boas-vindas/regras, descrição do servidor). Os convites públicos devem conceder o cargo de membro do servidor.
3. **Grupos/comunidades de WhatsApp** do clã.
4. Descrição de vídeos/posts de recrutamento.
5. O **site provisório antigo** (`team7ds.rf.gd`): **não apague**; deixe no ar com um aviso e um link para o novo. (Redirecionamento definitivo/“Mudança de endereço” do Google **não** funciona em subdomínios gratuitos; só um link visível.)
6. Perfis de jogadores/parceiros que topem divulgar.

Evite comprar “pacote de links” ou trocar links em massa: o Google pune e não ajuda.

## B6. Velocidade e acessibilidade (o Google considera)

- O build já usa carregamento sob demanda (rotas `lazy`), fontes locais (sem Google Fonts), cache longo em `/assets/*` e a CSP sem terceiros.
- Meça em https://pagespeed.web.dev com a home. Meta: nota boa em **LCP**, **CLS** e **INP**. Se o fundo animado pesar no celular, o botão “Reduzir animações” já existe; para a nota, o ponto mais provável de custo é a animação de fundo — me mande o relatório se ficar abaixo do desejado.
- Mantenha `lang="pt-BR"`, um `h1` por página, links com texto claro (“Política de Privacidade”, não “clique aqui”) — o projeto já segue isso.

## B7. O que NÃO fazer

- Não coloque as páginas privadas no sitemap nem “libere” `/gestao` para indexação.
- Não bloqueie `/login` ou `/gestao` no `robots.txt` achando que isso “esconde” (só o `noindex` esconde; `robots.txt` é público e ainda anuncia o caminho).
- Não coloque dados de jogadores em páginas públicas (nem lista de membros com nome/idade).
- Não use texto escondido, palavras-chave repetidas nem compra de links.
- Não mude a URL do site com frequência: cada mudança reinicia a indexação.

## B8. Domínio próprio (opcional, a médio prazo)

Vantagens: endereço seu e permanente (por exemplo `7dsesports.com.br`), e-mail de contato com o seu domínio, regras de segurança (WAF) e mais confiança. Custo: um `.com.br` costuma custar dezenas de reais por ano (consulte o registro.br; não verifiquei o preço atual).

Fluxo: registrar o domínio → *Cloudflare → Workers & Pages → team7ds → Custom domains → adicionar* → trocar o endereço no código com `node scripts/set-site-url.mjs https://seudominio.com.br` (ele lê o endereço atual de `src/content/site.ts` e troca em todos os arquivos) → `npm run test:all` e `npm run deploy:site` → atualizar `API_URL` do bot → cadastrar o domínio novo no Search Console e reenviar o sitemap. Mantenha o `pages.dev` no ar; se a Cloudflare permitir, redirecione-o para o domínio novo (não testei).

## B9. Rotina de SEO

| Quando | O quê |
| :-- | :-- |
| Logo após o deploy | B3 completo (Search Console, Bing, inspeção das 3 páginas principais) |
| A cada 2 semanas (no início) | Ver *Páginas* e *Desempenho* no Search Console |
| Sempre que mudar regras/vagas | Atualizar o texto da home e a data em `sitemap.xml` (`lastmod`) |
| Sempre que criar página pública | `INDEXABLE` + `sitemap.xml` + `npm run test:all` |
| Todo mês | PageSpeed da home; conferir se `/login` e `/gestao` continuam fora dos resultados |
