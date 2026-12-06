# Teste automático (debug) — `npm run e2e`

Roda a tabela de testes do `docs/guia_teste_local_team7ds.md` **sozinha**, no navegador, com todos os papéis.

```powershell
npm install        # uma vez: traz o @playwright/test (use install, não ci)
npm run e2e        # build de produção + CSP ligada (recomendado)
E2E_DEV=1 npm run e2e          # servidor de desenvolvimento (sobe mais rápido)
npm run e2e -- --headed        # mostra o navegador
npm run e2e -- --grep "#07"    # só um passo (os passos dependem dos anteriores)
npm run e2e:relatorio          # abre o relatório navegável
```

## O que ele faz

1. Cria `.dev.vars` **só se não existir** (nunca sobrescreve o seu).
2. Apaga e recria o banco de teste em `.wrangler/e2e-state` (o seu banco de desenvolvimento **não** é tocado), aplica as migrações.
3. Gera o build e sobe o site em `http://127.0.0.1:5199`.
4. Roda os testes e escreve `e2e-results/RELATORIO.md` e `results.json`. O log do servidor vai para um arquivo (não para um pipe, que travava o servidor no meio da bateria).

> Para pedir ajuda com falhas, envie só `RELATORIO.md` e `results.json`: a pasta `e2e-results/artefatos` (capturas e vídeos) pode passar de 200 MB.

## Arquivos

| Arquivo                                    | Conteúdo                                                                                                                                       |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/00-validacao-do-cadastro.spec.ts`   | Validações do formulário de cadastro (sem ordem: uma falha não pula os outros)                                                                 |
| `tests/01-roteiro.spec.ts`                 | Linhas 1–19 da tabela, em ordem: visitante, candidato, Fundador, Moderador, Administrador                                                      |
| `tests/02-extras.spec.ts`                  | Funções de cada papel que a tabela não cobre (reprovar/reabrir, inativar/ativar, divisões, configurações, integrações, perfil, histórico, bot) |
| `tests/03-visual-e-acessibilidade.spec.ts` | Linhas 20–23 (tema, teclado, tela estreita, movimento reduzido), contraste WCAG nos dois temas e os problemas do vídeo de 11/11 como regressão |
| `tests/04-seguranca.spec.ts`               | Origem, corpo, cabeçalhos, cookie, matriz de permissões, injeção de SQL, XSS, limites                                                          |
| `helpers/watch.ts`                         | O "detetive": reprova erro/aviso de console, exceção, CSP, requisição falha e HTTP 4xx/5xx não provocado                                       |
| `helpers/contrast.ts`                      | Auditoria de contraste de todo texto visível                                                                                                   |
| `helpers/db.ts`                            | Atalhos no banco de teste (abrir recrutamento, virar Fundador, links de vaga) via `node:sqlite`                                                |
| `run.mjs`, `report.mjs`                    | Orquestração e relatório em português                                                                                                          |

## Observações

- A **única** resposta 4xx tratada como normal é o `401` de `GET /api/me` do visitante (o Chrome a mostra como linha vermelha no console; o site não consegue escondê-la). Os testes que provocam outros 4xx de propósito os liberam com `watch.allow(...)`.
- O limite de 10 cadastros por hora por rede é limpo entre os passos (`clearThrottle`) e testado à parte.
- `npm run typecheck:e2e` confere os tipos do teste.

## Estado após a migração dos papéis (LEIA ANTES DE RODAR)

Os helpers (`helpers/seed.ts`, `helpers/db.ts`) já usam o modelo novo: **M = Administrador com todas as permissões**
(exceções gravadas no banco de teste), **A = Administrador limitado**, Fundador com `role = 'ADMIN'` e `is_founder = 1`.
Foram migrados mecanicamente: caminhos `/moderacao/*` → `/gestao/*`, `/api/mod/*` → `/api/manage|founder/*`, papéis esperados no banco,
e corrigidos dois bugs conhecidos de expectativa (chave do bot ausente/errada = **403**; boas-vindas desligada mostra **"Desativada"**).

**Este conjunto NÃO foi executado depois da migração** (o ambiente de desenvolvimento não tinha rede nem `npm ci`). Os roteiros
`01-roteiro` (#11 em diante, "Dar Moderador", menus por cargo), `03-visual-e-acessibilidade` e `04-seguranca` (matriz de papéis) ainda
descrevem a interface antiga em alguns passos e precisam ser **reajustados contra a interface nova** na primeira execução
(`npm run e2e`). Roteiros novos a escrever: notificações, permissões (Fundador), pedido de banimento, fila de espera de divisão e
vínculo do Discord. O que está coberto hoje por testes automáticos que rodaram: `worker/test-node/*` (SQLite real) e `bot/src/core/*`.
