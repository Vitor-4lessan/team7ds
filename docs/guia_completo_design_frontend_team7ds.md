# 7DS E-SPORTS — Guia Completo de Design do Front-end

> **Papel deste documento:** descrever **como o site se parece e se comporta visualmente, exatamente como está no código**: paleta, tipografia, espaços, bordas, sombras, estrutura de páginas, componentes, responsividade, acessibilidade e estados de interação. Todos os valores abaixo vêm de `src/styles/tokens.css`, `src/styles/globals.css` e `src/styles/fonts.css`. A organização do código React, as rotas e o consumo da API estão em `arquitetura_frontend_team7ds.md` (FRONT); a identidade e as regras do clã, no `README.md`; o que cada tela faz, em `especificacao_funcional_team7ds.md`.
>
> **Regra de ouro:** **um lugar por decisão.** Cor, fonte, espaço e movimento só existem como **token** em `tokens.css`; componentes usam `var(--token)` ou as classes `t7-*`. Nunca escrever cor ou medida "solta".

---

## 1. Princípios visuais

1. **Tático e preciso** ("Ordem no Caos"): tema escuro de HUD de jogo de tiro — cantos em colchete, mira, linhas de varredura, grade — sempre **sutil** e **desligável**.
2. **Vermelho é ação e marca.** Vermelho vivo para destaque e foco; vermelho "de preenchimento" para botões; vermelho escuro para sombras duras. Estado nunca depende só da cor: **sempre vem com texto**.
3. **Cantos retos.** Raio de **2 px** em tudo; sombras **duras** (deslocadas, sem desfoque) nos botões; brilho (`glow`) só em hover/foco.
4. **Dois temas completos** (Escuro e Claro) mais "Sistema"; os dois cumprem contraste WCAG AA.
5. **Mobile primeiro, sem rolagem lateral**, alvos de toque de **44 px**, fonte de campo de **16 px** (evita zoom no iOS).
6. **Movimento é opcional:** tudo que anima tem desligamento (`data-motion="reduced"`), e nada essencial depende de animação.

---

## 2. Arquivos de estilo

| Arquivo | Conteúdo |
| :-- | :-- |
| `fonts.css` | `@font-face` das três fontes (Fontsource, **só** `latin` e `latin-ext`, `font-display: swap`) |
| `tokens.css` | variáveis: cores dos dois temas, mapeamento shadcn, escala tipográfica, espaços, movimento, camadas |
| `globals.css` | `@import "tailwindcss"`, `@theme inline` (expõe os tokens ao Tailwind: `bg-surface`, `text-red`, `font-display`…), `@layer base` (reset, foco, seleção) e `@layer components` (classes `t7-*`, contêineres, efeitos, regras de movimento reduzido) |

Convenções: **Tailwind** para layout e utilitários (`flex`, `grid`, `gap-4`…); **classes `t7-*`** para os componentes com identidade (botão, campo, cartão, tabela…); `cn()` (`clsx` + `tailwind-merge`) mescla classes. **Sem `tailwind.config`**.

---

## 3. Tokens de design

### 3.1 Paleta

O tema é escolhido por `data-theme="dark" | "light"` no `<html>` (o escuro é o padrão em `:root`). Os textos `--text`, `--text-2` e `--text-3` sobre `--bg`, `--surface`, `--surface-2` e `--surface-3` têm contraste de **14:1 ou mais** (principal), **9:1 ou mais** (secundário) e **6,3:1 ou mais** (terciário) no escuro; no claro, **13,8:1**, **10:1** e **6,8:1**. A borda de controle (`--border-strong`) passa de **4:1** sobre `--surface-2` nos dois temas.

| Token | Escuro | Claro | Uso |
| :-- | :-- | :-- | :-- |
| `--bg` | `#060606` | `#f8f1f1` | fundo da página |
| `--bg-tint` | `#0e0709` | `#f5d9d9` | degradê/vinheta de fundo |
| `--surface` | `#0c0c0c` | `#ffffff` | cartões, cabeçalho, diálogos |
| `--surface-2` | `#121212` | `#f3e6e6` | campos, menus, itens ativos |
| `--surface-3` | `#181818` | `#ead3d3` | hover de linha/lista, esqueleto |
| `--border` | `#2c2c2c` | `#d9b9b9` | divisórias e bordas decorativas |
| `--border-strong` | `#767676` | `#7a4a4a` | **bordas de controles** (campo, escolha, interruptor) |
| `--text` | `#e6e6e6` | `#0b0b10` | texto principal |
| `--text-2` | `#b8b8b8` | `#2a2a33` | texto secundário |
| `--text-3` | `#9a9a9a` | `#43434f` | legendas, ajuda, kicker |
| `--red` | `#ff2c32` | `#b00010` | **destaque, links, foco, títulos H2** |
| `--red-fill` | `#d80810` | `#b00010` | **fundo** do botão primário (garante contraste com texto branco) |
| `--red-deep` | `#900000` | `#6a0008` | sombra dura de botão e "pressionado" |
| `--red-glow` | `rgba(255,44,50,.55)` | `rgba(176,0,16,.32)` | brilho em hover/foco |
| `--ember` | `#ff6a2b` | `#b84300` | acento quente raro |
| `--ok` | `#3ddc84` | `#0b6a35` | sucesso |
| `--info` | `#2dd4bf` | `#0a5f55` | informação, canto de foco do campo |
| `--warn` | `#ffb020` | `#7a4d00` | atenção |
| `--danger` | `#ff5c61` | `#a0000d` | erro e ações destrutivas |
| `--focus` | `#ffffff` | `#0b0b10` | anel de foco (contorno) |
| `--on-red` | `#ffffff` | `#ffffff` | texto sobre `--red-fill` |
| `--fx-scanlines` / `--fx-grain` / `--fx-grid` | `.035` / `.04` / `.07` | `0` / `0` / `.12` | intensidade dos efeitos de fundo |

Regras: **bordas de controle** usam `--border-strong` (razão ≥ 3:1 exigida pela WCAG); `--border` é só decoração. Cor de texto sobre fundo colorido segue o par `--on-red`/`--red-fill`. As **tonalidades de estado** (`tone-neutral`, `tone-info`, `tone-ok`, `tone-warn`, `tone-danger`, `tone-brand`) mapeiam para `--text-2`, `--info`, `--ok`, `--warn`, `--danger`, `--red` respectivamente (variável local `--tone`).

> A *meta* `theme-color` começa em `#060606` no `index.html` e `lib/theme.ts` a troca ao aplicar o tema (o `manifest.webmanifest` do aplicativo instalado usa `background_color` e `theme_color` `#060606`): `#060606` no escuro e `#f4f4f6` no claro (um cinza próximo de `--bg: #f8f1f1`, não idêntico).

**Mapeamento shadcn** (para os componentes `ui/`): `--primary = --red-fill`, `--destructive = --danger`, `--input = --border-strong`, `--ring = --focus`, `--radius = 2px`, `--card = --surface`, `--popover = --surface-2`.

### 3.2 Tipografia

| Papel | Fonte (variável) | Token | Pesos |
| :-- | :-- | :-- | :-- |
| Títulos, botões, navegação | **Oxanium Variable** | `--font-display` | 600–800 |
| Texto corrido, campos, tabelas | **Inter Variable** | `--font-sans` | 400–600 |
| Rótulos HUD, códigos, cabeçalho de tabela, kicker | **JetBrains Mono Variable** | `--font-mono` | 500–600 |

Todas com *fallback* de sistema (`system-ui`, `ui-monospace`) e **hospedadas no próprio site** (nenhuma requisição ao Google Fonts).

**Escala fluida** (`clamp`, razão ≈ 1,25):

| Token | Valor | Uso |
| :-- | :-- | :-- |
| `--fs-hero` | `clamp(3rem, 2rem + 6vw, 6.5rem)` | herói da Home |
| `--fs-h1` | `clamp(1.75rem, 1.4rem + 1.8vw, 2.75rem)` | título da página |
| `--fs-h2` | `clamp(1.375rem, 1.2rem + .9vw, 2rem)` | seção |
| `--fs-h3` | `clamp(1.125rem, 1.05rem + .4vw, 1.375rem)` | subtítulo |
| `--fs-body` | `1rem` (16 px), `line-height: 1.6` | texto |
| `--fs-sm` / `--fs-xs` | `.875rem` / `.75rem` | tabelas, ajuda, rótulos |

Classes: `.t7-h1` (700, caixa-alta, `letter-spacing: .04em`, `overflow-wrap: anywhere`), `.t7-h2` (700, caixa-alta, **vermelha**), `.t7-h3` (600), `.t7-kicker`/`.t7-hud` (mono, `.75rem`, `.08em`, caixa-alta, `--text-3`), `.t7-label` (`.75rem`, 600, caixa-alta, `--text-2`), `.t7-bar` (traço vermelho de 40×2 px com brilho sob o título), `.t7-mono`, `.t7-muted`. `h1–h4` usam a fonte de títulos; `::selection` usa `--red-fill`/`--on-red`.

### 3.3 Espaçamento e grade

**Grade de 8 px:** `--space-1…9` = 4, 8, 16, 24, 32, 48, 64, 96, 128 px. Margens laterais (`--gutter`): **16 px** (mobile) e **24 px** (≥ 768 px).

| Contêiner | Largura máxima | Uso |
| :-- | :-- | :-- |
| `.container-page` | 1200 px (+ gutter) | páginas públicas |
| `.container-app` | 1440 px (+ gutter) | áreas logada e de gestão |
| `.container-prose` | 68 ch | texto longo (Privacidade, Termos) |
| `.container-form` | 480 px | formulários (Cadastro, Login) |

### 3.4 Bordas, raio e sombras

| Elemento | Regra |
| :-- | :-- |
| Raio | **2 px** em tudo (`--radius`); círculo só para `.t7-dot` |
| Borda de cartão | `1px solid var(--border)`; acento: `color-mix(in srgb, var(--red) 55%, transparent)` |
| Borda de controle | `1px solid var(--border-strong)` |
| Sombra do botão primário | **dura**: `4px 4px 0 var(--red-deep)` (outline: `3px 3px 0`); **pressionado**: `1px 1px 0` + `translate(3px, 3px)` |
| Brilho em hover | `0 0 0 1px var(--btn-edge), 0 0 16px var(--red-glow)` |
| Foco (todos os controles) | `outline: 2px solid var(--focus); outline-offset: 2px;` + anel externo `box-shadow: 0 0 0 6px var(--red)` |
| Cabeçalho rolado | sombra suave inferior (`data-scrolled="true"`) |

### 3.5 Movimento

`--dur-fast: 120ms`, `--dur-base: 220ms`, `--dur-slow: 420ms`; `--ease-out: cubic-bezier(.2,.8,.2,1)`, `--ease-snap: cubic-bezier(.7,0,.2,1)`. Animações próprias (`@keyframes`): `t7-scan` (brilho cruzando o botão), `t7-shake` (campo inválido), `t7-shimmer` (esqueleto), `t7-breathe` (ponto de status; a classe `.t7-pulse` o usa), `t7-ping` (item novo), `t7-pop`, `t7-rise` e `t7-fade` (entradas), `t7-rise-up` (folha inferior), `t7-slide-in`/`t7-slide-out` (gaveta), `t7-drift` (marcas da Home), `t7-bob` (seta de convite à rolagem, 2,4 s), `t7-grain` (granulado) e `t7-glitch-a`/`t7-glitch-b` (título). As entradas de **página** (0,75 s) e de **Cadastrar ↔ Entrar** (0,55 s) são feitas em JavaScript (FRONT §11).

### 3.6 Camadas (z-index)

`--z-bg 0` · `--z-content 1` · `--z-hud 2` · `--z-header 20` · `--z-drawer 30` · `--z-fx 40` · `--z-dialog 50` · `--z-toast 60` · `--z-cursor 70`.

### 3.7 Barra de rolagem

Tematizada em vermelho, fina e arredondada, em todos os elementos (`*`): no **Firefox**, `scrollbar-width: thin` e `scrollbar-color: var(--red-fill) var(--surface)`; no **Chrome, Edge e Safari** (`@supports selector(::-webkit-scrollbar)`, que desliga a regra do Firefox ali para não anulá-la), trilho de **12 px** em `--surface` com divisória `--border`, polegar com degradê vertical `--red` → `--red-fill` → `--red-deep`, mínimo de 56 px, borda de 3 px `--surface` e raio total; **hover** → `--red`; **ativo** → `--red-fill`.

---

## 4. Efeitos de fundo e identidade HUD

| Efeito | Onde | Controle |
| :-- | :-- | :-- |
| **Grade** e **vinheta** (`bg-tint`) | fundo (`HudBackdrop`) | `--fx-grid` |
| **Linhas de varredura** e **granulado** | camada `ScreenOverlay` (só com mouse: `@media (hover: hover) and (pointer: fine)`) | `--fx-scanlines`, `--fx-grain` (zeram no tema claro e com `prefers-contrast: more`) |
| **Campo animado** (canvas, `lib/fx/flowField.ts`) | `BackgroundFx`, `lazy` após o primeiro conteúdo; traços finos (≈ 0,6–1 px) em 3 planos: com mouse reagem ao ponteiro (vórtice, arrasto, explosão no clique); sem mouse seguem correntes da esquerda para a direita; 44 / 76 / 110 traços conforme a janela e a capacidade (FRONT §11) | só quando o visitante escolhe "Reduzir animações": vira um quadro estático |
| **Cursor tático** | `TacticalCursor`, só com mouse: um ponto (segue sem atraso) e um anel (segue com atraso suave, cresce sobre o que é clicável e encolhe ao clicar); o cursor nativo também é temático (mira vermelha, anel nos clicáveis, em SVG `data:`) | "Reduzir animações" |
| **Glitch/Scramble** em títulos | `GlitchText`, `ScrambleText` | "Reduzir animações" |
| **Marcas e trilho** | `.t7-mark` (marcas vermelhas a 35 % que derivam devagar), `.t7-rail` (barra vermelha de 2 px no canto direito que cresce com a rolagem, `ScrollRail`), `.t7-cue` (seta que balança) | "Reduzir animações" |
| **Cantos em colchete** | `.t7-corners` (4 `<i>` de 10 px, 2 px de borda vermelha) dentro de cartões | em `.t7-lock` aparecem no hover/foco (`translate` de 6 px até `none`) |
| **Mira** | `.t7-crosshair` gira 90° no hover de `.t7-lock` | idem |
| **Brilho de varredura no botão** | `.t7-btn::after` | só com hover/foco e botão habilitado |

Nada disso carrega informação: tudo é decorativo e `aria-hidden`. **Só a escolha do visitante desliga os efeitos** (menu de tema → "Reduzir animações", gravada em `t7ds-motion` e aplicada como `data-motion="reduced"` no `<html>`): o pedido de movimento reduzido do sistema **não** conta, porque o site é pensado para abrir já animado.

---

## 5. Estrutura de páginas

**Moldura (`AppShell`):** cabeçalho fixo (`.t7-header`, altura mínima 56 px + `safe-area-inset-top`, fundo `surface` a 80 % com desfoque; vira `surface` sólido com `prefers-reduced-transparency`) → `main#conteudo` → rodapé (`Footer` + `DocLinks`: Privacidade · Termos de uso · Contato). Nas áreas de **gestão**, a partir de `lg` entra o **menu lateral** (`SideNav`, grupos *Gestão* e *Fundador*); em telas menores o menu vira **gaveta** (`.t7-drawer`, 320 px, `data-state`).

| Página | Estrutura de blocos (de cima para baixo) |
| :-- | :-- |
| **Início** (`/`) | herói (título gigante com glitch, lema, botão **ENTRE AGORA**/pílula do recrutamento) → *Como entrar* (4 passos `.t7-step`) → *Pilares* → *Regras* (10 `RuleCard`, em grade de **2 colunas** e **5 a partir de `lg`**) → rede social (TikTok). Cada bloco é uma `.t7-section` (altura mínima `100svh − 56px`, conteúdo centralizado, 64 px de respiro vertical; a das regras usa `.t7-section-fit`, 16 px, para caber inteira na tela). Os botões descem até a seção sem `scroll-snap` (`.t7-section-anchor` só dá `scroll-margin-top: 56px`) |
| **Cadastro** (`/recrutamento`) | `AuthCard` 480 px com formulário em seções (Jogo · Contato · Senha); botão primário largura total; link para Entrar |
| **Entrar** (`/login`) | `AuthCard` com UID + senha; aviso de sessão expirada (`?expired=1`) |
| **Meu processo** (`/painel`) | `PageHeader` → próximo passo (`Alert`) → 5 etiquetas de situação → `EvaluationPanel` → comunidades → `DiscordLink` → `Timeline` |
| **Perfil** | cartões `.t7-card` numerados pelo `kicker`: `// 01` **Identidade** e `// 02` **Situação no clã** (`DescriptionList` somente leitura), `// 03` **Contatos** (`DescriptionList` com Discord e WhatsApp; botão `outline` "Adicionar Discord/WhatsApp" que abre dois `FormField` e "Sua senha", com `Alert` de erro), `// 04` **vínculo do Discord** (só aparece com Discord informado) e `// 05` **Notificações no aparelho** (texto de apoio, `Badge` "Ativadas/Desativadas neste aparelho", botão primário **Ativar notificações** ou `outline` **Desativar**, `Alert tone="info"` quando o navegador não oferece push ou, no iPhone, quando falta instalar o site; o cartão não aparece se o servidor não tem push) |
| **Gestão › Resumo** | grade de `StatCard` (contadores) + cartão do recrutamento (abrir/pausar) |
| **Listas** (Inscrições, Membros, Divisões, Banimentos, Histórico) | `PageHeader` → filtros (`ChoiceGroup`/busca) → `DataTable` → "Carregar mais" |
| **Detalhe da inscrição** | `DescriptionList` + decisão (anotação + botões) + linha do tempo |
| **Avaliações** | duas colunas por plataforma: fila e 5 vagas (`StatusBadge` de vaga) |
| **Integrações** | cartões: Planilha (com o último motivo informado) e Bot/Discord |
| **Membros › Trocar Discord** | `ConfirmDialog` com conteúdo próprio: texto de apoio e dois `FormField` ("Nome de exibição do Discord" e "Usuário do Discord"); botão `outline` "Trocar Discord" |
| **Permissões / Configurações** | cartões numerados (`01`, `02`…) com `SwitchField`, `SaveBar` por seção |
| **Privacidade / Termos / Contato** | `LegalPage` (prosa 68 ch, índice por seções) / Contato: grade de cartões das redes do clã e, abaixo, um cartão do Fundador e desenvolvedor do site |
| **404** | `EmptyState` com link para o início |
| **Título e prévia de link** | título da aba `7DS E-SPORTS — <Página>` (a Home usa "Clã brasileiro de Blood Strike"); ícones do aplicativo instalável `icon-192.png`, `icon-512.png` e `apple-touch-icon.png`; imagem de prévia `public/og-image.jpg` (JPEG 1200 × 630, fundo escuro com grade fina, `[7DS] E-SPORTS` em vermelho com brilho, a linha "Seven Deadly Sins · Blood Strike · Clã Brasil" em caixa alta espaçada e o lema em itálico), a mesma identidade do `Wordmark`; ícone `favicon.ico` com `type="image/x-icon"`; detalhes em FRONT §14 |
| **Erro inesperado** | `ErrorPage`: mira vermelha de 96 px, `h1` com foco, texto em `role="alert"` e dois botões (**Recarregar a página** `primary`, **Ir para o início** `outline`); título "Algo deu errado" ou "O site foi atualizado" |

**Padrão de cabeçalho de página:** `kicker` mono em caixa-alta (ex.: `GESTÃO`) → `h1` `.t7-h1` → descrição `--text-2` → `.t7-bar`.

---

## 6. Componentes

### 6.1 Botões (`.t7-btn`)

As variantes são classes `.t7-btn-primary`, `-outline`, `-ghost`, `-destructive`, `-link`, `-sm` e `-icon`, aplicadas sobre `.t7-btn` (o componente `Button` e `buttonVariants()` escolhem a classe). Base: altura mínima **44 px**, padding `0 24px`, fonte de títulos 14 px 700 caixa-alta `.08em`, raio 2 px, `overflow: hidden`.

| Variante (`Button variant=`) | Aparência |
| :-- | :-- |
| `primary` | fundo `--red-fill`, texto `--on-red`, sombra dura `4px 4px 0 --red-deep` |
| `outline` | borda e texto `--red`, sombra dura `3px 3px 0 --red-deep` |
| `ghost` | borda `--border-strong`, texto `--text-2`; hover: borda `--red`, texto `--text` |
| `destructive` | borda e texto `--danger` (aresta do brilho: `--danger`) |
| `link` | sem borda, texto `--red` sublinhado (`text-underline-offset: 3px`) |
| Tamanhos | `sm` (40 px, `0 16px`), `icon` (44×44) |

**Estados** (todos em CSS, sem JavaScript): **hover** → anel de 1 px + brilho + varredura (`t7-scan`); **foco visível** → contorno `--focus` de 2 px + anel externo de 6 px `--red`; **active** → `translate(3px,3px)` e sombra de 1 px; **disabled / `aria-disabled`** → `opacity .45`, `cursor: not-allowed`, sem hover; **loading** → `aria-busy="true"`, texto `loadingText` ("Salvando…") e sem varredura.

### 6.2 Campos de formulário

`FormField` = rótulo (`.t7-label`) + controle + ajuda (`.t7-help`, `--text-3`) + erro (`.t7-error`, `--danger`, `aria-describedby`). O `.t7-field` envolve o controle e desenha **dois detalhes de foco**: cantos ciano (`--info`) e uma linha vermelha de 2 px que cresce da esquerda (`scaleX(0→1)`).

`.t7-input`: altura mínima **48 px**, fundo `--surface-2`, borda `--border-strong`, **fonte 16 px**, cursor de texto vermelho. Estados: **hover** (borda `--text-2`) · **foco** (detalhes do `.t7-field` + anel global) · **erro** (`aria-invalid="true"` → borda `--danger`; ao falhar o envio, o formulário recebe `data-shake="true"` e o campo balança por `t7-shake`) · **desabilitado** (esmaecido). `PasswordField` acrescenta botão de 44 px para mostrar/ocultar (`.t7-field-icons`, `.has-icon(s)` aumentam o `padding-right`). O campo isca usa `.t7-honeypot` (1×1 px fora da tela, `aria-hidden`).

### 6.3 Escolhas, interruptores e caixas

- **`.t7-choice`** (rádio em forma de botão, ≥ 44 px): `data-state="checked"` → texto `--text`, fundo `--red-fill` a 14 %, borda e **barra inferior** `--red` (o estado também é indicado por forma, não só cor).
- **`.t7-switch`** (44×24): marcado → fundo `--red-fill`, borda `--red`, botão `--on-red`; desligado → `--surface-2` com borda `--border-strong`.
- **`.t7-check`** (24×24): marcado → fundo `--red-fill`, ícone `--on-red`.

### 6.4 Selos, pílulas e alertas (tons de estado)

`StatusBadge` combina **eixo + código** e usa `lib/labels.ts` (texto em português + tom). Desconhecido → "Estado desconhecido" (`tone-neutral`).

| Eixo | Código → texto (tom) |
| :-- | :-- |
| Cadastro | `PENDING` Pendente (`warn`) · `APPROVED` Cadastro aprovado (`ok`) · `REJECTED` Reprovado (`danger`) |
| Avaliação | `CHOOSE_PLATFORM` Escolher plataforma (`info`) · `QUEUED` Aguardando vaga (`warn`) · `ASSIGNED` Em avaliação (`brand`) · `APPROVED` Aprovado (`ok`) · `REJECTED` Reprovado (`danger`) · `ABSENT` Ausente (`neutral`) |
| Membro | `NOT_MEMBER` Não é membro (`neutral`) · `ACTIVE` Ativo (`ok`) · `INACTIVE` Inativo (`neutral`) · `BANNED` Banido (`danger`) |
| Integração | `NOT_APPLICABLE` Não se aplica (`neutral`) · `PENDING` Pendente (`warn`) · `CONFIRMED` Confirmada (`ok`) |
| Vaga | `AVAILABLE` Disponível (`ok`) · `OCCUPIED` Ocupada (`brand`) · `WAITING_RELEASE` Aguardando liberação (`warn`) · `DISABLED` Desativada (`neutral`) |
| Planilha | `SYNCED` Sincronizado (`ok`) · `PENDING` Pendente (`warn`) · `FAILED` Com falha (`danger`) · `NOT_CONFIGURED` Não configurada (`neutral`) |
| Boas-vindas | `SENT` Enviada (`ok`) · `FAILED` Falhou (`danger`) · `OFF` Desativada (`neutral`) · `NONE` Ainda sem envio (`neutral`) |
| Cargo | `PLAYER` Jogador (`neutral`) · `ADMIN` Administrador (`info`) · `FOUNDER` Fundador (`brand`) |

- **`.t7-badge`**: 24 px de altura, texto e borda na cor do tom (borda a 65 %), fundo do tom a 10 %.
- **`.t7-pill`** (`RecruitmentPill`): 44 px, mesma lógica, fonte de títulos caixa-alta, com `.t7-dot` (8 px) que **pulsa** (`t7-breathe`) quando aberto.
- **`.t7-alert`** (`Alert tone=`): fundo do tom a 8 % sobre `--surface`, borda do tom a 60 %, **borda esquerda de 4 px**, ícone do tom; `role="alert"` para erro e `role="status"` para informação.
- **Toasts** (`Sonner`): canto da tela, `--z-toast`; sucesso só **depois** da resposta da API.

### 6.5 Cartões

`.t7-card`: fundo `--surface`, borda `--border`, padding **24 px** (16 px abaixo de 480 px). Variações: `-compact` (8×10 px, 14×16 px ≥ 480 px), `-accent` (borda vermelha a 55 %). `.t7-lock` + `.t7-corners.is-lock` dão o efeito de **travar mira** no hover/foco: borda vermelha a 60 %, anel de 1 px, cantos entram em 6 px. Cartões que são links usam `no-underline hover:border-red`.

### 6.6 Tabelas

`.t7-table-scroll` (rola dentro de si, `tabindex="0"`, `role="region"` com nome) → `.t7-table`: cabeçalho em **mono 12 px caixa-alta** `--text-3`, células com **56 px** de altura, linha com borda `--border`, **hover** → `--surface-3`. O link da linha ocupa toda a linha (`.t7-rowlink::after`). **Abaixo de 900 px** a `DataTable` vira **cartões** empilhados (`t7-card-compact`).

### 6.7 Linha do tempo e passos

`.t7-timeline`: borda esquerda vermelha de 2 px; cada item com marcador quadrado de 10 px (`--red`, borda `--bg`). Item **novo** (`data-unseen="true"`) ganha borda vermelha, fundo vermelho a 8 % e marcador que **pulsa** (`t7-ping`) + selo textual "NOVO". `.t7-step` (Como entrar): borda esquerda de 3 px `--red`, padding `4px 0 4px 20px`.

### 6.8 Navegação

- **Cabeçalho:** `.t7-nav-link` (40 px, fonte de títulos 14 px, caixa-alta): prefixo `+` mono decorativo (com texto alternativo vazio), **hover** → texto `--text`; **página atual** (`aria-current="page"`) → texto e `+` `--red` e sublinhado de 2 px vermelho. `Wordmark` é texto, **sem imagem** (`[7DS] E-SPORTS`): letras em `--font-display` 800 com **miolo vermelho**, contorno de 1,5 px na cor do texto (legível nos dois temas) e brilho `--red-glow`; colchetes duplos desenhados só com bordas; tamanhos `.t7-wm-hero` (`--fs-hero`; abaixo de 640 px, `clamp(2.25rem, 11vw, 3.25rem)`), `.t7-wm-header` (22 px) e `.t7-wm-footer` (18 px, em linha).
- **Menu lateral:** `.t7-side-title` (mono, caixa-alta, divisória) e `.t7-side-link` (44 px): **hover** → fundo `--surface-3`; **atual** → fundo `--surface-2` + **barra esquerda** `inset 3px 0 0 --red`. Selos de contagem nos itens com avisos.
- **Gaveta móvel** (Radix `Sheet`): 320 px (`min(320px, 100vw)`), respeita `safe-area-inset-*`.
- **`ThemeSwitch`** (menu): Claro · Escuro · Sistema, mais "Reduzir animações".

### 6.9 Menus, diálogos e gavetas

- **`.t7-menu`** (Radix `DropdownMenu`): mín. 220 px, fundo `--surface-2`, borda `--border-strong`; **`.t7-menu-item`** 44 px, `data-highlighted` → fundo `--surface-3` **e** contorno de foco de 2 px; `data-disabled` → `--text-3`.
- **`.t7-dialog`** (`ConfirmDialog`, `AlertDialog`): `min(480px, 100vw − 32px)`, padding 24 px, borda vermelha a 50 %, `max-height: calc(100dvh − 32px)`, entrada `t7-rise-up`; em < 480 px sobe como **folha inferior** (`.t7-drawer-bottom`, borda superior vermelha, `max-height: 80dvh`). `.t7-overlay` = preto a 72 %. Foco preso e `Esc` vêm do Radix; ao fechar, o foco volta a quem abriu o diálogo (ou ao elemento indicado por `returnFocusTo`, quando o gatilho desmontou).

### 6.10 Carregamento, vazio e erro

`.t7-skeleton` (fundo `--surface-2` com varredura `t7-shimmer`; desligada em movimento reduzido), `LoadingState`, `EmptyState`, `ErrorState` (com "Tentar de novo"), `ForbiddenState` ("Acesso restrito") e, para falhas de renderização, a `ErrorPage` (§5). `.t7-progress` (6 px, preenchimento `--red`) para barras.

---

## 7. Responsividade

| Largura | Mudança |
| :-- | :-- |
| `< 480 px` | cartões com padding 16 px; diálogo vira folha inferior |
| `< 640 px` | ajustes de grade/espaços do herói e dos cartões de estatística |
| `≥ 480 px` | `t7-card-compact` maior |
| `≥ 768 px` (`md`) | gutter 24 px; cabeçalho passa de gaveta para menu horizontal (nas áreas de gestão, em `lg`) |
| `≥ 900 px` | `DataTable` volta a ser tabela |
| `≥ 1024 px` (`lg`) | menu lateral da gestão |
| paisagem baixa (`orientation: landscape` e `max-height: 500px`) | cabeçalho e rodapé compactos; `.t7-section` e `.t7-hero` perdem a altura mínima de tela cheia |
| sem mouse (`hover: none`) | sem cursor tático, granulado e embaralhar de letras; o fundo segue o padrão de correntes |

Regras gerais: `min-height: 100dvh` (não `100vh`); `body { overflow-x: clip }` e **nunca** `overflow` no `<html>` (quebraria a trava de rolagem dos menus Radix); `scroll-padding-top: 72px` (âncoras não ficam sob o cabeçalho fixo); `-webkit-text-size-adjust: 100%`; **zonas seguras** de iPhone com `env(safe-area-inset-*)` no cabeçalho, na gaveta e na folha inferior; imagens e tabelas **nunca** estouram a largura; telas de efeito (cursor tático, granulado) só em dispositivos com **mouse** (`hover: hover` e `pointer: fine`).

Alvos de toque: **44 px** em botões, campos (48 px), escolhas, itens de menu e links de rodapé (`min-h-10`, `md:min-h-8`).

---

## 8. Acessibilidade

- **Contraste:** pares auditados em AA nos dois temas e nas páginas institucionais; bordas de controle `--border-strong`; `prefers-contrast: more` zera granulado/linhas/grade e reforça a borda dos cartões.
- **Foco visível sempre:** `:where(a, button, input, select, textarea, summary, [role=radio|switch|checkbox|menuitem|menuitemradio], [tabindex]):focus-visible` → contorno de 2 px `--focus` + anel de 6 px `--red`. Alvos de foco programático (`main`, `h1`, `h2`, `[data-focus-target]`) **não** mostram anel.
- **Teclado completo:** Radix cuida de rádio, interruptor, menu e diálogo; `Esc` fecha e devolve o foco; ordem de tabulação segue a leitura.
- **Cor nunca sozinha:** todo estado tem texto; item novo tem selo "NOVO"; escolha marcada tem barra inferior.
- **Semântica e leitores de tela:** `lang="pt-BR"`, um `h1` por página (recebe o foco a cada rota), regiões nomeadas, `aria-live` para anúncio de página e "Atualizado", `aria-invalid`/`aria-describedby` nos campos, `aria-busy` em botões carregando, textos `sr-only` ("abre em nova aba"), ícones decorativos `aria-hidden`.
- **Movimento:** "Reduzir animações" → `data-motion="reduced"`: zera transições, varreduras, esqueleto, glitch, pulsos e efeitos de fundo. As animações vêm **ligadas** por padrão por decisão do dono.
- **Modo de alto contraste do sistema:** `@media (forced-colors: active)` mantém contorno de foco visível com cores do sistema; `prefers-reduced-transparency` troca o cabeçalho translúcido por sólido.
- **Zoom:** fonte de campo 16 px; layout fluido até 320 px.

---

## 9. Estados de interação (matriz)

| Componente | Hover | Foco | Ativo/pressionado | Desabilitado | Erro | Carregando |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| Botão | anel 1 px + brilho + varredura | contorno `--focus` + anel `--red` | `translate(3px,3px)`, sombra 1 px | `opacity .45`, `not-allowed` | `destructive` (cor `--danger`) | `aria-busy`, `loadingText` |
| Campo | borda `--text-2` | cantos `--info` + linha vermelha + anel | — | esmaecido | borda `--danger`, `.t7-error`, balanço | — |
| Escolha | borda `--text-2` | anel global | — | esmaecida | — | — |
| Interruptor/caixa | — | anel global | — | esmaecido | — | — |
| Link de navegação | texto `--text` | anel global | — | — | — | — |
| Item de menu lateral | fundo `--surface-3` | anel global | — | — | — | — |
| Item de menu suspenso | fundo `--surface-3` | `data-highlighted` + contorno | — | `--text-3` | — | — |
| Cartão-link / `.t7-lock` | borda vermelha + cantos entram | idem (`:focus-within`) | — | — | — | — |
| Linha de tabela | fundo `--surface-3` | link da linha com anel | — | — | — | esqueleto |
| Toast / alerta | — | — | — | — | tom `danger`, `role="alert"` | — |

---

## 10. Checklist para criar ou alterar uma tela

1. Usa **só tokens** e classes existentes? (nada de cor/medida solta)
2. Funciona **nos dois temas** e com "Reduzir animações"?
3. Todos os estados (vazio, carregando, erro, sem permissão) têm componente?
4. Cada estado tem **texto** além de cor? Alvos ≥ 44 px?
5. Sem rolagem lateral de 320 px a 1440 px?
6. `h1` único, `usePageTitle`, foco a cada rota (já no `AppShell`)?
7. Status vindo do servidor passa por `StatusBadge`/`labels.ts` (nunca o código cru)?
8. Conferiu contraste, foco visível e alvos de toque nos dois temas?
