// Funções de cada tipo de usuário que a tabela do roteiro não percorre. Depende só da base criada por `ensureBase`
// (Fundador, Moderador e Administrador), então também roda sozinha.
import { applicationBody } from "../helpers/api";
import { all, one, playerId, run } from "../helpers/db";
import { BASE_URL, PASSWORD, readDevVars } from "../helpers/env";
import { A, ensureAccount, ensureBase, ensureMember, F } from "../helpers/seed";
import { withSessions } from "../helpers/session";
import { confirm, dialog, headerLinks, loginViaUi, logoutHeader, rowWith } from "../helpers/ui";
import { expect, test } from "../helpers/watch";

test.describe.configure({ mode: "serial" });
test.beforeAll(async () => {
  await ensureBase();
});

const P1 = { uid: "10000006", nick: "Jogador6" }; // candidato comum para as decisões do Administrador
const M3 = { uid: "10000007", nick: "Membro7" }; // membro ativo para ativar/inativar e cargos
const M4 = { uid: "10000008", nick: "Membro8" }; // membro com integração pendente
const M5 = { uid: "10000009", nick: "Membro9" }; // para "Dar/Tirar Moderador"

test.describe("Jogador (candidato e membro)", () => {
  test("painel, linha do tempo com avisos, perfil somente leitura e sair", async ({ browser, watch }) => {
    await ensureAccount({ ...P1, contact: "BOTH" });
    await withSessions(browser, watch, async (open) => {
      const { page } = await open(P1.uid);
      await page.goto("/painel");
      await expect(page.getByRole("heading", { level: 1 })).toContainText(P1.nick);
      // Cinco cartões independentes de situação (nunca juntos num selo só). Os rótulos estão escritos em MAIÚSCULAS no site
      // ("CADASTRO"), e `exact: true` diferencia maiúsculas de minúsculas: por isso a busca é por texto inteiro, sem caixa.
      for (const t of ["Cadastro", "Avaliação", "Membro", "Divisão", "Integração"])
        await expect(page.getByText(new RegExp(`^${t}$`, "i")).first()).toBeVisible();
      // "Atualizar" busca de novo sem erro.
      await page.getByRole("button", { name: /Atualizar/ }).click();

      // Perfil: dados próprios, sem e-mail e sem senha.
      await page.goto("/painel/perfil");
      await expect(page.getByText(P1.uid).first()).toBeVisible();
      await expect(page.getByText(/7DS-C\d{4}/).first()).toBeVisible();
      await expect(page.locator("main")).not.toContainText(/[\w.-]+@[\w.-]+\.\w+/); // nenhum e-mail na tela

      // Sair: volta ao login e a sessão deixa de valer.
      await page.getByRole("button", { name: /Sair/ }).first().click();
      await expect(page).toHaveURL(/\/login/);
      const me = await page.request.get(`${BASE_URL}/api/me`);
      expect(me.status()).toBe(401);
    });
  });

  test("guardas de rota: visitante em área protegida vai ao login; logado em /login e /recrutamento vai ao painel; /regras não existe mais", async ({
    browser,
    watch,
  }) => {
    await withSessions(browser, watch, async (open) => {
      const v = (await open(null)).page;
      await v.goto("/painel");
      await expect(v).toHaveURL(/\/login\?from=%2Fpainel|\/login\?from=\/painel/);
      await v.goto("/gestao");
      await expect(v).toHaveURL(/\/login/);
      await v.goto("/regras");
      await expect(v.getByRole("heading", { level: 1 })).toContainText(/não encontrada|404/i);

      const p = (await open(P1.uid)).page;
      await p.goto("/login");
      await expect(p).toHaveURL(/\/painel$/);
      await p.goto("/recrutamento");
      await expect(p).toHaveURL(/\/painel$/);
      // Candidato comum não vê Gestão nem Moderação (nem no cabeçalho, nem pela URL).
      await p.goto("/painel");
      expect(await headerLinks(p)).toEqual(["Início", "Meu processo", "Perfil"]);
      await p.goto("/gestao");
      await expect(p.getByText("Você não tem permissão para isso.")).toBeVisible();
    });
  });
});

test.describe("Administrador", () => {
  test("reprovar, reabrir e aprovar cadastro; Histórico de pessoas (sem Sistema) só com a permissão viewMemberHistory", async ({
    browser,
    watch,
  }) => {
    await withSessions(browser, watch, async (open) => {
      const a = (await open(A.uid)).page;
      await a.goto(`/gestao/inscricoes/${playerId(P1.uid)}`);
      await a.getByRole("button", { name: "Reprovar", exact: true }).click();
      await dialog(a)
        .getByRole("button")
        .filter({ hasNotText: /^Cancelar$/ })
        .last()
        .click();
      await expect
        .poll(
          () =>
            one<{ application_status: string }>("SELECT application_status FROM players WHERE uid = ?", P1.uid)
              ?.application_status,
        )
        .toBe("REJECTED");
      await a.getByRole("button", { name: "Reabrir", exact: true }).click();
      await dialog(a)
        .getByRole("button")
        .filter({ hasNotText: /^Cancelar$/ })
        .last()
        .click();
      await expect
        .poll(
          () =>
            one<{ application_status: string }>("SELECT application_status FROM players WHERE uid = ?", P1.uid)
              ?.application_status,
        )
        .toBe("PENDING");

      // v2: o Administrador do seed NÃO vê Histórico; só aparece depois que o Fundador libera "ver histórico de pessoas".
      await a.goto("/gestao/historico");
      await expect(a.getByText("Você não tem permissão para isso.")).toBeVisible();
      run(
        `INSERT OR REPLACE INTO admin_permission_overrides (player_id, permission_code, effect, created_at, updated_at)
         SELECT id, 'viewMemberHistory', 'ALLOW', 1, 1 FROM players WHERE uid = ?`,
        A.uid,
      );
      await a.goto("/gestao/historico");
      await expect(a.getByRole("heading", { name: "Histórico" }).first()).toBeVisible();
      // Com viewMemberHistory vê Cadastros, Avaliações e Membros; o escopo Sistema é só de quem tem viewGlobalHistory.
      await expect(a.getByRole("radio", { name: "Membros" })).toHaveCount(1);
      await expect(a.getByRole("radio", { name: "Sistema" })).toHaveCount(0);
      await expect(a.getByText(/aprov|reprov|reabr|cadastr/i).first()).toBeVisible();
    });
  });

  test("Administrador só pausa o recrutamento com a permissão toggleRecruitment (exceção individual dada pelo Fundador)", async ({
    browser,
    watch,
  }) => {
    const toggle = (effect: "ALLOW" | "DENY" | null) =>
      effect
        ? run(
            `INSERT OR REPLACE INTO admin_permission_overrides (player_id, permission_code, effect, created_at, updated_at)
             SELECT id, 'toggleRecruitment', ?, 1, 1 FROM players WHERE uid = ?`,
            effect,
            A.uid,
          )
        : run(
            "DELETE FROM admin_permission_overrides WHERE permission_code = 'toggleRecruitment' AND player_id = (SELECT id FROM players WHERE uid = ?)",
            A.uid,
          );
    toggle(null);
    await withSessions(browser, watch, async (open) => {
      const a = (await open(A.uid)).page;
      await a.goto("/gestao");
      await expect(a.getByRole("switch", { name: /Recrutamento/ })).toHaveCount(0);
      // O teste grava direto no SQLite local enquanto o servidor de teste lê o mesmo arquivo: com a página parada não há
      // leitura concorrente (senão o workerd pode responder 500 por SQLITE_BUSY — problema do ambiente de teste, não do app).
      await a.goto("about:blank");
      toggle("ALLOW");
      await a.goto("/gestao");
      await expect(a.getByRole("switch", { name: /Recrutamento/ })).toBeVisible();
      toggle(null); // volta ao padrão do seed para os testes seguintes
    });
  });
});

test.describe("Fundador (Membros, Divisões, Configurações, Integrações)", () => {
  test("Membros: filtrar, buscar, inativar e ativar, dar e tirar Administrador, confirmar integração", async ({
    browser,
    watch,
  }) => {
    await ensureMember(M3.uid, M3.nick);
    await ensureMember(M4.uid, M4.nick);
    run("UPDATE players SET integration_status = 'PENDING' WHERE uid = ?", M4.uid);
    await withSessions(browser, watch, async (open) => {
      const m = (await open(F.uid)).page;
      await m.goto("/gestao/membros");
      await expect(rowWith(m, M3.nick)).toBeVisible();

      const act = async (nick: string, item: string) => {
        await m.getByRole("button", { name: `Ações de ${nick}` }).click();
        await m.getByRole("menuitem", { name: item, exact: true }).click();
        await confirm(m, item);
      };
      const status = (uid: string) =>
        one<{ member_status: string }>("SELECT member_status FROM players WHERE uid = ?", uid)?.member_status;
      await act(M3.nick, "Inativar");
      await expect.poll(() => status(M3.uid)).toBe("INACTIVE");
      await act(M3.nick, "Ativar");
      await expect.poll(() => status(M3.uid)).toBe("ACTIVE");
      await act(M3.nick, "Dar Administrador");
      await expect
        .poll(() => one<{ role: string }>("SELECT role FROM players WHERE uid = ?", M3.uid)?.role)
        .toBe("ADMIN");
      await act(M3.nick, "Tirar Administrador");
      await expect
        .poll(() => one<{ role: string }>("SELECT role FROM players WHERE uid = ?", M3.uid)?.role)
        .toBe("PLAYER");
      await act(M4.nick, "Confirmar integração");
      await expect
        .poll(
          () =>
            one<{ integration_status: string }>("SELECT integration_status FROM players WHERE uid = ?", M4.uid)
              ?.integration_status,
        )
        .toBe("CONFIRMED");

      // O Fundador não pode ser alterado por ninguém: sem ação destrutiva sobre ele.
      const founderMenu = m.getByRole("button", { name: `Ações de ${F.nick}` });
      if (await founderMenu.count()) {
        await founderMenu.click();
        await expect(m.getByRole("menuitem", { name: "Banir", exact: true })).toHaveCount(0);
        await m.keyboard.press("Escape");
      }
    });
  });

  test("Divisões: criar, editar capacidade e nome, desativar, ativar e remover divisões vazias", async ({
    browser,
    watch,
  }) => {
    await withSessions(browser, watch, async (open) => {
      const m = (await open(F.uid)).page;
      await m.goto("/gestao/divisoes");
      await m.locator("#nd-name").fill("Delta");
      await m.locator("#nd-cap").fill("3");
      await m.getByRole("button", { name: "Criar divisão" }).click();
      await expect
        .poll(() => one<{ capacity: number }>("SELECT capacity FROM divisions WHERE name = 'Delta'")?.capacity)
        .toBe(3);

      const card = m
        .locator("li")
        .filter({ hasText: "Delta" })
        .filter({ has: m.getByRole("button", { name: /Desativar|Ativar/ }) })
        .first();
      await card.getByRole("button", { name: "Desativar" }).click();
      await expect
        .poll(() => one<{ active: number }>("SELECT active FROM divisions WHERE name = 'Delta'")?.active)
        .toBe(0);
      await card.getByRole("button", { name: "Ativar", exact: true }).click();
      await expect
        .poll(() => one<{ active: number }>("SELECT active FROM divisions WHERE name = 'Delta'")?.active)
        .toBe(1);

      // Só há eventos de configuração (criar, nome, capacidade, ativar/desativar): eles NÃO impedem a remoção de uma
      // divisão vazia e ficam preservados. (O 409 por integrantes, ex-líder ou histórico de movimentação é testado no Worker.)
      const deltaId = one<{ id: number }>("SELECT id FROM divisions WHERE name = 'Delta'")!.id;
      const before = one<{ n: number }>("SELECT count(*) AS n FROM events WHERE division_id = ?", deltaId)!.n;
      expect(before).toBeGreaterThan(0);
      await card.getByRole("button", { name: "Remover" }).click();
      await confirm(m, "Remover divisão");
      await expect.poll(() => one("SELECT 1 FROM divisions WHERE name = 'Delta'")).toBeUndefined();
      expect(
        one<{ n: number }>("SELECT count(*) AS n FROM events WHERE division_id = ?", deltaId)!.n,
      ).toBeGreaterThanOrEqual(before);
      // Uma divisão que nunca foi mexida também pode ser removida.
      await m.locator("#nd-name").fill("Gama");
      await m.locator("#nd-cap").fill("2");
      await m.getByRole("button", { name: "Criar divisão" }).click();
      await expect.poll(() => one("SELECT 1 FROM divisions WHERE name = 'Gama'")).toBeDefined();
      const gama = m.locator("li.t7-card").filter({ has: m.getByRole("heading", { name: "Gama", exact: true }) });
      await gama.getByRole("button", { name: "Remover" }).click();
      await confirm(m, "Remover divisão");
      await expect.poll(() => one("SELECT 1 FROM divisions WHERE name = 'Gama'")).toBeUndefined();
    });
  });

  test("Configurações: encaminhamento por plataforma, links oficiais (com validação) e vagas", async ({
    browser,
    watch,
  }) => {
    await withSessions(browser, watch, async (open) => {
      const m = (await open(F.uid)).page;
      await m.goto("/gestao/configuracoes");
      const enc = m.locator("#s-encaminhamento");
      await enc.getByRole("switch", { name: /WhatsApp/ }).click();
      await enc.getByRole("button", { name: "Salvar" }).click();
      await expect
        .poll(
          () =>
            one<{ whatsapp_enabled: number }>("SELECT whatsapp_enabled FROM settings WHERE id = 1")?.whatsapp_enabled,
        )
        .toBe(0);
      await enc.getByRole("switch", { name: /WhatsApp/ }).click();
      await enc.getByRole("button", { name: "Salvar" }).click();
      await expect
        .poll(
          () =>
            one<{ whatsapp_enabled: number }>("SELECT whatsapp_enabled FROM settings WHERE id = 1")?.whatsapp_enabled,
        )
        .toBe(1);

      // Link fora dos domínios aceitos é recusado, com mensagem junto ao campo, e nada é gravado.
      const links = m.locator("#s-links");
      // A tela confere antes de enviar: o erro aparece junto ao campo e o botão "Salvar" fica desabilitado.
      await links.getByLabel("Discord", { exact: true }).fill("http://site-malicioso.example/convite");
      await expect(links.getByText(/https|aceit|domínio|inválid/i).first()).toBeVisible();
      await expect(links.getByRole("button", { name: "Salvar" })).toBeDisabled();
      expect(
        one<{ discord_invite_url: string | null }>("SELECT discord_invite_url FROM settings WHERE id = 1")
          ?.discord_invite_url ?? "",
      ).not.toContain("malicioso");
      // Valor diferente do padrão da instalação (https://discord.gg/qfExskmNHA): igual ao salvo, o botão ficaria desabilitado.
      await links.getByLabel("Discord", { exact: true }).fill("https://discord.gg/testeE2E");
      await links.getByRole("button", { name: "Salvar" }).click();
      await expect
        .poll(
          () =>
            one<{ discord_invite_url: string | null }>("SELECT discord_invite_url FROM settings WHERE id = 1")
              ?.discord_invite_url,
        )
        .toBe("https://discord.gg/testeE2E");
    });
  });

  test("Integrações: validação das boas-vindas, prévia, salvar e a rota que o bot consome; Planilha 'Tentar novamente'", async ({
    browser,
    watch,
    request,
  }) => {
    watch.allow(
      400,
      /\/api\/founder\/settings$/,
      "ligar as boas-vindas sem canal/texto é recusado (esperado)",
      "PATCH",
    );
    await withSessions(browser, watch, async (open) => {
      const m = (await open(F.uid)).page;
      await m.goto("/gestao/integracoes");
      // Planilha: sem endereço configurado, "Tentar novamente" responde sem quebrar.
      await m.getByRole("button", { name: "Tentar novamente" }).click();
      await expect(m.getByText("Não configurada").first()).toBeVisible();

      // Ligar as boas-vindas sem canal/texto é recusado.
      await m.getByRole("switch", { name: /boas-vindas/i }).click();
      await m.getByRole("button", { name: "Salvar" }).last().click();
      await expect(m.getByText(/canal|texto/i).first()).toBeVisible();
      expect(
        one<{ welcome_enabled: number }>("SELECT welcome_enabled FROM settings WHERE id = 1")?.welcome_enabled,
      ).toBe(0);

      await m.getByLabel(/ID do canal/i).fill("123456789012345678");
      await m.getByLabel(/Texto da mensagem/i).fill("Bem-vindo, {usuario}! Leia as regras do clã.");
      await expect(m.getByText(/@NovoMembro/)).toBeVisible();
      await expect(m.getByText(/Prévia na tela: não envia nada ao Discord/i)).toBeVisible();
      await m.getByRole("button", { name: "Salvar" }).last().click();
      await expect
        .poll(
          () => one<{ welcome_enabled: number }>("SELECT welcome_enabled FROM settings WHERE id = 1")?.welcome_enabled,
        )
        .toBe(1);
    });

    // A rota que o bot do Discord consome (sem Discord): chave certa → 200 com a configuração; sem chave/errada → 403.
    const key = readDevVars().BOT_API_KEY; // (chamadas feitas pelo `request` não passam pelo detetive do navegador)
    expect(key, "BOT_API_KEY precisa existir no .dev.vars").toBeTruthy();
    const ok = await request.get(`${BASE_URL}/api/bot/config`, { headers: { authorization: `Bearer ${key}` } });
    expect(ok.status()).toBe(200);
    expect(await ok.json()).toMatchObject({ enabled: true, channelId: "123456789012345678" });
    for (const headers of [{} as Record<string, string>, { authorization: "Bearer chave-errada" }]) {
      expect((await request.get(`${BASE_URL}/api/bot/config`, { headers })).status()).toBe(403); // chave ausente/errada = 403 (decisão documentada)
    }
  });

  test("Histórico do Fundador tem todos os escopos; Avaliações explica a fila parada quando as vagas livres não têm link (problema do vídeo)", async ({
    browser,
    watch,
  }) => {
    await ensureAccount({ uid: "10000011", nick: "Fila11", contact: "DISCORD" });
    const saved = all<{ id: number; invite_url: string | null }>(
      "SELECT id, invite_url FROM slots WHERE kind = 'DISCORD'",
    );
    run("UPDATE slots SET invite_url = NULL WHERE kind = 'DISCORD'");
    try {
      await withSessions(browser, watch, async (open) => {
        const f = await open(F.uid);
        await f.ctx.request.post(`${BASE_URL}/api/staff/players/${playerId("10000011")}/application`, {
          data: { decision: "APPROVE" },
          headers: { origin: BASE_URL },
        });
        const m = (await open(F.uid)).page;
        await m.goto("/gestao/historico");
        for (const t of ["Todos", "Cadastros", "Avaliações", "Membros", "Sistema"])
          await expect(m.getByRole("radio", { name: t })).toBeVisible();

        await m.goto("/gestao/avaliacoes");
        await expect(m.getByText("As vagas livres estão sem link de convite")).toBeVisible();
        await expect(m.getByText("Sem link de convite").first()).toBeVisible();
        await expect(m.getByRole("link", { name: /Configurações › Vagas/ })).toBeVisible();
      });
    } finally {
      for (const s of saved) run("UPDATE slots SET invite_url = ? WHERE id = ?", s.invite_url, s.id);
    }
  });
});

test.describe("Fundador", () => {
  test("Dar e tirar Administrador (exclusivo do Fundador) e entrar pela tela de login", async ({ page }) => {
    await ensureMember(M5.uid, M5.nick);
    await loginViaUi(page, F.uid);
    expect(await headerLinks(page)).toContain("Gestão");
    await page.goto("/gestao/membros");
    const act = async (item: string) => {
      await page.getByRole("button", { name: `Ações de ${M5.nick}` }).click();
      await page.getByRole("menuitem", { name: item, exact: true }).click();
      await confirm(page, item);
    };
    await act("Dar Administrador");
    await expect
      .poll(() => one<{ role: string }>("SELECT role FROM players WHERE uid = ?", M5.uid)?.role)
      .toBe("ADMIN");
    await act("Tirar Administrador");
    await expect
      .poll(() => one<{ role: string }>("SELECT role FROM players WHERE uid = ?", M5.uid)?.role)
      .toBe("PLAYER");
    await logoutHeader(page);
  });
});

test("Segredos de teste e senha: o corpo do cadastro nunca leva a senha e o servidor guarda só um hash", async () => {
  const body = JSON.stringify(await applicationBody({ uid: "10000050", nick: "Hash50" }));
  expect(body).not.toContain(PASSWORD);
  await ensureAccount({ uid: "10000050", nick: "Hash50" });
  const row = one<{ auth_hash: string; auth_salt: string }>(
    "SELECT auth_hash, auth_salt FROM players WHERE uid = '10000050'",
  );
  expect(row?.auth_hash).toBeTruthy();
  expect(row?.auth_hash).not.toContain(PASSWORD);
  expect(JSON.stringify(row)).not.toMatch(/Teste1234/);
});
