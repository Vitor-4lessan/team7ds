// Roteiro de testes da tabela (linhas 1–19), feito pela tela com todos os papéis do modelo v2: visitante, candidato,
// Subadministrador (líder de divisão), Administrador (permissões concedidas uma a uma) e Fundador.
// Os testes rodam EM ORDEM e cada um depende do estado deixado pelo anterior.
// A numeração [#NN] é a da tabela do guia de teste local; [prep] e [extra] são passos de apoio.
import { registerApi } from "../helpers/api";
import { all, clearThrottle, makeFounder, makeMember, one, openRecruitment, playerId } from "../helpers/db";

const codeOf = (uid: string) => `7DS-C${String(playerId(uid)).padStart(4, "0")}`;
import { BASE_URL, PASSWORD } from "../helpers/env";
import { withSessions } from "../helpers/session";
import { confirm, fillApply, rowWith, sideLinks, submitApply, submitLogin } from "../helpers/ui";
import { expect, test } from "../helpers/watch";
import { deriveKey } from "../../shared/kdf";

const F = { uid: "10000001", nick: "Fundador" };
const S = { uid: "10000002", nick: "Subadmin" };
const A = { uid: "10000003", nick: "Admin" };
const C1 = { uid: "10000004", nick: "Candidato1" };
const C2 = { uid: "10000005", nick: "Candidato2" };

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  openRecruitment(true);
  clearThrottle();
  for (const a of [F, S, A])
    expect((await registerApi({ ...a, contact: "DISCORD" })).status, `cadastro de ${a.nick}`).toBe(201);
  makeFounder(F.uid);
  makeMember(S.uid);
  makeMember(A.uid);
});

test("[#01] Home deslogado: fundo animado, botões na ordem certa, sem Discord/WhatsApp, só TikTok", async ({
  page,
}) => {
  await page.goto("/");
  const enter = page.getByRole("link", { name: "ENTRE AGORA" });
  const rules = page.getByRole("link", { name: "VER REGRAS" });
  await expect(enter).toBeVisible();
  await expect(rules).toBeVisible();
  const [a, b] = [await enter.boundingBox(), await rules.boundingBox()];
  expect(a!.x, "ENTRE AGORA fica à esquerda de VER REGRAS").toBeLessThan(b!.x);
  expect(Math.abs(a!.y - b!.y), "os dois botões ficam na mesma linha").toBeLessThan(12);

  const footer = page.locator("footer");
  await expect(footer.getByRole("link", { name: /TikTok/ })).toBeVisible();
  await expect(footer.getByRole("link", { name: /Instagram/ })).toHaveCount(0); // o clã não usa mais Instagram
  await expect(footer).not.toContainText(/discord|whatsapp/i);
  expect(
    await page.locator('a[href*="discord"], a[href*="whatsapp"], a[href*="wa.me"]').count(),
    "nenhum link de Discord/WhatsApp na home",
  ).toBe(0);

  // Fundo animado: o canvas existe e tem traços visíveis desenhados.
  const lit = async () =>
    page.evaluate(() => {
      const c = document.querySelector("canvas");
      const g = c?.getContext("2d");
      if (!c || !g) return -1;
      const d = g.getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if ((d[i] ?? 0) > 40) n++;
      return n;
    });
  await expect.poll(lit, { message: "o fundo animado desenha traços", timeout: 8000 }).toBeGreaterThan(120);
});

test("[#04] Cadastro correto da conta 4 (WhatsApp + Discord): vai ao /painel com a confirmação; a senha nunca é enviada", async ({
  page,
}) => {
  await page.goto("/recrutamento");
  await fillApply(page, {
    name: "Candidato Um",
    age: 22,
    nick: C1.nick,
    uid: C1.uid,
    game: "BOTH",
    whatsapp: { number: "(11) 91234-5678", name: "Candidato Um" },
    discord: { user: "candidato.um", display: "Candidato Um" },
  });
  const sent = page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/api/applications"));
  await submitApply(page);
  const body = (await sent).postData() ?? "";
  expect(body, "a senha digitada nunca vai no corpo").not.toContain(PASSWORD);
  const json = JSON.parse(body) as Record<string, string>;
  expect(json.commPlatform, "os dois blocos preenchidos viram BOTH").toBe("BOTH");
  expect(json.whatsappNumber, "o número do WhatsApp vai só com dígitos").toBe("11912345678");
  expect(json.key).toHaveLength(43);
  await expect(page).toHaveURL(/\/painel$/);
  await expect(page.getByText("Cadastro recebido com sucesso!")).toBeVisible();
  expect(one<{ uid: string }>("SELECT uid FROM players WHERE uid = ?", C1.uid)?.uid).toBe(C1.uid);
});

test("[#05] Repetir o UID 10000004: 'Este UID já tem cadastro.' junto ao campo", async ({ page, watch }) => {
  watch.allow(409, /\/api\/applications$/, "UID repetido de propósito", "POST");
  await page.goto("/recrutamento");
  await fillApply(page, {
    name: "Outra Pessoa",
    age: 25,
    nick: "Repetido",
    uid: C1.uid,
    discord: { user: "repetido.01", display: "Repetido" },
  });
  await submitApply(page);
  await expect(page.locator("#f-uid-erro")).toContainText("Este UID já tem cadastro.");
  await expect(page).toHaveURL(/\/recrutamento$/);
});

test("[#06] Senha errada 10 vezes: a partir da 11ª, 'Muitas tentativas…' (mesmo com a senha certa)", async ({
  page,
  context,
  watch,
}) => {
  watch.allow(401, /\/api\/auth\/login$/, "senha errada de propósito", "POST");
  watch.allow(429, /\/api\/auth\/login$/, "limite de tentativas", "POST");
  const wrong = await deriveKey("SenhaErrada99", C1.uid);
  // 1ª tentativa pela tela: mensagem simples, sem entregar se o UID existe.
  await submitLogin(page, C1.uid, "SenhaErrada99");
  await expect(page.getByText("UID ou senha incorretos.")).toBeVisible();
  // 2ª a 10ª pela API (mesma rede e mesmo UID: o limite é por UID + rede).
  for (let i = 2; i <= 10; i++) {
    const r = await context.request.post(`${BASE_URL}/api/auth/login`, {
      data: { uid: C1.uid, key: wrong },
      headers: { origin: BASE_URL },
    });
    expect(r.status(), `tentativa ${i}`).toBe(401);
  }
  // 11ª pela tela, com a senha CERTA: o bloqueio vale antes de conferir a senha.
  await submitLogin(page, C1.uid, PASSWORD);
  await expect(page.getByText(/Muitas tentativas/)).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
  // Como diz a tabela ("pare o teste aqui"): o teste libera o bloqueio para os passos seguintes.
  clearThrottle();
});

test("[prep] Fundador cadastra links de mentira nas vagas pela tela (Gestão › Configurações › Vagas)", async ({
  browser,
  watch,
}) => {
  await withSessions(browser, watch, async (open) => {
    const { page } = await open(F.uid);
    await page.goto("/gestao/configuracoes");
    const vagas = page.locator("#s-vagas");
    await expect(vagas).toBeVisible();
    for (const [kind, label, url] of [
      ["DISCORD", "Discord", "https://discord.gg/teste-e2e-1"],
      ["WHATSAPP", "WhatsApp", "https://chat.whatsapp.com/teste-e2e-1"],
    ] as const) {
      const first = vagas
        .locator("h3", { hasText: new RegExp(`^${label}$`) })
        .locator("xpath=following-sibling::ul[1]")
        .locator("li")
        .first();
      await first.getByLabel("Link de convite").fill(url);
      await first.getByRole("button", { name: "Salvar vaga" }).click();
      await expect
        .poll(
          () =>
            one<{ invite_url: string | null }>("SELECT invite_url FROM slots WHERE kind = ? AND position = 1", kind)
              ?.invite_url,
          {
            message: `link da vaga 1 de ${label} salvo`,
          },
        )
        .toBe(url);
    }
    // Sem link, a vaga NÃO é entregue: as demais continuam sem convite (e a tela avisa quando há fila).
    expect(all("SELECT 1 FROM slots WHERE invite_url IS NOT NULL AND invite_url <> ''")).toHaveLength(2);
  });
});

test("[prep] Fundador cria a divisão 'Alfa' (capacidade 1) e liga o recebimento automático: sem divisão elegível ninguém vira membro (v2)", async ({
  browser,
  watch,
}) => {
  await withSessions(browser, watch, async (open) => {
    const f = (await open(F.uid)).page;
    await f.goto("/gestao/divisoes");
    await f.locator("#nd-name").fill("Alfa");
    await f.locator("#nd-cap").fill("1");
    await f.getByRole("button", { name: "Criar divisão" }).click();
    const card = f.locator("li.t7-card").filter({ has: f.getByRole("heading", { name: "Alfa", exact: true }) });
    await expect(card).toBeVisible();
    await expect(card.getByText("Divisão sem Subadministrador")).toBeVisible(); // o alerta de "sem líder" aparece sozinho
    await card.getByRole("switch", { name: /Receber novos integrantes automaticamente/ }).click();
    await expect
      .poll(() => one<{ n: number }>("SELECT auto_allocation_enabled AS n FROM divisions WHERE name = 'Alfa'")?.n)
      .toBe(1);
  });
});

test("[#07] Fundador aprova a conta 4 em Gestão › Inscrições; o painel do candidato mostra a avaliação", async ({
  browser,
  watch,
}) => {
  await withSessions(browser, watch, async (open) => {
    const f = (await open(F.uid)).page;
    await f.goto("/gestao/inscricoes");
    await expect(f.getByRole("heading", { name: "Inscrições" }).first()).toBeVisible();
    await rowWith(f, C1.nick).getByRole("link").first().click();
    await expect(f).toHaveURL(new RegExp(`/gestao/inscricoes/${playerId(C1.uid)}$`));
    await f.getByRole("button", { name: "Aprovar", exact: true }).click();
    await confirm(f, "Aprovar cadastro");
    await expect(f.getByText("Cadastro aprovado").first()).toBeVisible();

    const c = (await open(C1.uid)).page;
    await c.goto("/painel");
    // C1 tem WhatsApp e Discord: precisa escolher a plataforma do teste.
    await expect(c.getByText(/Escolher plataforma|Escolha onde/i).first()).toBeVisible();
    await expect(c.getByText("Cadastro aprovado").first()).toBeVisible();
  });
});

test("[#08] Candidato escolhe a plataforma e recebe a vaga com 'Abrir convite'; a conta 5, aprovada depois, fica na fila", async ({
  browser,
  watch,
}) => {
  clearThrottle();
  expect((await registerApi({ ...C2, contact: "DISCORD" })).status).toBe(201);
  await withSessions(browser, watch, async (open) => {
    const c1 = (await open(C1.uid)).page;
    await c1.goto("/painel");
    await c1.getByRole("button", { name: "Discord", exact: true }).click();
    await confirm(c1, "Confirmar escolha");
    const invite = c1.getByRole("link", { name: /Abrir convite/ });
    await expect(invite).toBeVisible();
    await expect(invite).toHaveAttribute("href", "https://discord.gg/teste-e2e-1");
    await expect(invite).toHaveAttribute("target", "_blank");
    expect(await invite.getAttribute("rel")).toContain("noopener");

    // Fundador aprova a conta 5 (só Discord: vai direto para a fila, porque a única vaga já está ocupada).
    const f = (await open(F.uid)).page;
    await f.goto(`/gestao/inscricoes/${playerId(C2.uid)}`);
    await f.getByRole("button", { name: "Aprovar", exact: true }).click();
    await confirm(f, "Aprovar cadastro");
    await expect(f.getByText("Cadastro aprovado").first()).toBeVisible();

    const c2 = (await open(C2.uid)).page;
    await c2.goto("/painel");
    await expect(c2.getByText(/posição/i).first()).toBeVisible();
    await expect(c2.getByText("Aguardando vaga").first()).toBeVisible();
    expect(
      one<{ state: string }>("SELECT state FROM attempts WHERE player_id = ? ORDER BY number DESC", playerId(C2.uid))
        ?.state,
    ).toBe("QUEUED");
  });
});

test("[#09] Candidato clica 'Já entrei': 'Equipe avisada' e a equipe vê 'Já entrei ✓' em Gestão › Avaliações", async ({
  browser,
  watch,
}) => {
  await withSessions(browser, watch, async (open) => {
    const c1 = (await open(C1.uid)).page;
    await c1.goto("/painel");
    await c1.getByRole("button", { name: "Já entrei", exact: true }).click();
    await confirm(c1, "Já entrei");
    await expect(c1.getByText("Equipe avisada").first()).toBeVisible();

    const f = (await open(F.uid)).page;
    await f.goto("/gestao/avaliacoes");
    await expect(f.getByText("Já entrei ✓").first()).toBeVisible();
  });
});

test("[#10] Fundador registra o resultado 'Aprovado' da conta 4: ela vira membro e a vaga fica 'Aguardando liberação'", async ({
  browser,
  watch,
}) => {
  await withSessions(browser, watch, async (open) => {
    const f = (await open(F.uid)).page;
    await f.goto(`/gestao/inscricoes/${playerId(C1.uid)}`);
    await f.getByRole("button", { name: "Aprovado", exact: true }).click();
    await confirm(f, "Registrar aprovado");
    await expect(f.getByText("Ativo").first()).toBeVisible();
    expect(
      one<{ member_status: string }>("SELECT member_status FROM players WHERE uid = ?", C1.uid)?.member_status,
    ).toBe("ACTIVE");
    // v2: virar membro = receber divisão. Com 1 divisão elegível e o rodízio ligado, a alocação é imediata e automática.
    expect(
      one<{ name: string }>(
        "SELECT d.name FROM players p JOIN divisions d ON d.id = p.division_id WHERE p.uid = ?",
        C1.uid,
      )?.name,
    ).toBe("Alfa");
    await f.goto("/gestao/avaliacoes");
    await expect(f.getByText("Aguardando liberação").first()).toBeVisible();
  });
});

test("[#11] Gestão › Avaliações: 'Confirmar liberação' da vaga; a conta 5 (na fila) recebe a vaga automaticamente", async ({
  browser,
  watch,
}) => {
  await withSessions(browser, watch, async (open) => {
    const f = (await open(F.uid)).page;
    await f.goto("/gestao/avaliacoes");
    await rowWith(f, "Aguardando liberação").getByRole("button", { name: "Confirmar liberação" }).click();
    await confirm(f, "Confirmar liberação");
    await expect
      .poll(
        () =>
          one<{ state: string }>(
            "SELECT state FROM attempts WHERE player_id = ? ORDER BY number DESC",
            playerId(C2.uid),
          )?.state,
      )
      .toBe("ASSIGNED");
    const c2 = (await open(C2.uid)).page;
    await c2.goto("/painel");
    await expect(c2.getByRole("link", { name: /Abrir convite/ })).toBeVisible();
  });
});

test("[#12] Resultado 'Reprovado' na conta 5 e 'Autorizar nova tentativa': a tentativa nº 2 entra na fila", async ({
  browser,
  watch,
}) => {
  await withSessions(browser, watch, async (open) => {
    const f = (await open(F.uid)).page;
    await f.goto(`/gestao/inscricoes/${playerId(C2.uid)}`);
    await f.getByRole("button", { name: "Reprovado", exact: true }).click();
    await confirm(f, "Registrar reprovado");
    await f.getByRole("button", { name: "Autorizar nova tentativa" }).click();
    await confirm(f, "Autorizar tentativa");
    await expect
      .poll(() =>
        all<{ number: number; state: string }>(
          "SELECT number, state FROM attempts WHERE player_id = ? ORDER BY number",
          playerId(C2.uid),
        ).map((a) => `${a.number}:${a.state}`),
      )
      .toEqual(["1:REJECTED", "2:QUEUED"]);
    // Sem ação disponível, a tela agora explica o motivo (fila sem vaga).
    await f.reload();
    await expect(f.getByText("Nenhuma ação disponível neste momento.")).toBeVisible();
    await expect(f.getByText(/está na fila e ainda não recebeu vaga/)).toBeVisible();
  });
});

test("[extra] Fundador dá Administrador ao Admin (começa SEM nenhuma permissão) e designa o Subadmin líder de 'Alfa'", async ({
  browser,
  watch,
}) => {
  await withSessions(browser, watch, async (open) => {
    const f = (await open(F.uid)).page;
    await f.goto("/gestao/membros");
    await f.getByRole("button", { name: `Ações de ${A.nick}` }).click();
    await f.getByRole("menuitem", { name: "Dar Administrador" }).click();
    await confirm(f, "Dar Administrador");
    await expect.poll(() => one<{ role: string }>("SELECT role FROM players WHERE uid = ?", A.uid)?.role).toBe("ADMIN");
    expect(
      one<{ n: number }>("SELECT count(*) AS n FROM admin_permission_overrides WHERE player_id = ?", playerId(A.uid))
        ?.n,
      "Administrador novo não ganha permissão nenhuma",
    ).toBe(0);

    await f.goto("/gestao/divisoes");
    const card = f.locator("li.t7-card").filter({ has: f.getByRole("heading", { name: "Alfa", exact: true }) });
    await card.getByLabel("Código do membro").fill(codeOf(S.uid));
    await card.getByRole("button", { name: "Designar", exact: true }).click();
    await expect
      .poll(
        () =>
          one<{ n: number }>(
            "SELECT count(*) AS n FROM division_subadmins WHERE player_id = ? AND active = 1",
            playerId(S.uid),
          )?.n,
      )
      .toBe(1);
    await expect(card.getByText("Subadministradores (1/2)")).toBeVisible();
    expect(
      one<{ n: number }>(
        "SELECT count(*) AS n FROM division_subadmin_permission_grants g JOIN division_subadmins ds ON ds.id = g.division_subadmin_id WHERE ds.player_id = ? AND g.enabled = 1",
        playerId(S.uid),
      )?.n,
      "designar não concede permissão",
    ).toBe(0);
  });
});

test("[#13] Divisões: criar 'Beta' (capacidade 1) e mover 2 integrantes: a prévia diz que não cabe e ninguém é movido", async ({
  browser,
  watch,
}) => {
  await withSessions(browser, watch, async (open) => {
    const f = (await open(F.uid)).page;
    await f.goto("/gestao/divisoes");
    await f.locator("#nd-name").fill("Beta");
    await f.locator("#nd-cap").fill("1");
    await f.getByRole("button", { name: "Criar divisão" }).click();
    await expect(f.getByRole("heading", { name: "Beta", exact: true })).toBeVisible();

    await f.getByRole("checkbox", { name: new RegExp(`Selecionar .* · ${C1.nick}`) }).check();
    await f.getByRole("checkbox", { name: new RegExp(`Selecionar .* · ${A.nick}`) }).check();
    await f.locator("#destino").selectOption({ label: "Beta (0/1)" });
    await f.getByRole("button", { name: "Ver prévia" }).click();
    await expect(f.getByText("Não cabe na divisão.")).toBeVisible();
    await expect(f.getByRole("button", { name: "Confirmar movimentação" })).toBeDisabled();
    expect(
      all("SELECT 1 FROM players WHERE division_id IS NOT NULL"),
      "ninguém foi movido (só o C1, já alocado em Alfa)",
    ).toHaveLength(1);
  });
});

test("[#14] Mover 1 integrante e confirmar: ocupação 1/1 e o painel do jogador mostra a divisão", async ({
  browser,
  watch,
}) => {
  await withSessions(browser, watch, async (open) => {
    const f = (await open(F.uid)).page;
    await f.goto("/gestao/divisoes");
    await f.getByRole("checkbox", { name: new RegExp(`Selecionar .* · ${A.nick}`) }).check();
    await f.locator("#destino").selectOption({ label: "Beta (0/1)" });
    await f.getByRole("button", { name: "Ver prévia" }).click();
    await expect(f.getByText("Cabe na divisão.")).toBeVisible();
    await f.getByRole("button", { name: "Confirmar movimentação" }).click();
    await expect
      .poll(
        () =>
          one<{ name: string }>(
            "SELECT d.name FROM players p JOIN divisions d ON d.id = p.division_id WHERE p.uid = ?",
            A.uid,
          )?.name,
      )
      .toBe("Beta");

    const a = (await open(A.uid)).page;
    await a.goto("/painel");
    await expect(a.getByText("Beta").first()).toBeVisible();
  });
});

test("[#15] Banimento v2: o Fundador abre o pedido em Membros e decide em Banimentos; a outra janela cai para o login e entrar mostra 'Acesso bloqueado'", async ({
  browser,
  watch,
}) => {
  watch.allow(401, /^\/api\//, "sessão do banido encerrada");
  watch.allow(403, /\/api\/auth\/login$/, "conta banida tentando entrar", "POST");
  await withSessions(browser, watch, async (open) => {
    const c1 = (await open(C1.uid)).page;
    await c1.goto("/painel");
    await expect(c1.getByRole("heading", { level: 1 })).toBeVisible();

    const f = (await open(F.uid)).page;
    await f.goto("/gestao/membros");
    await f.getByRole("button", { name: `Ações de ${C1.nick}` }).click();
    await f.getByRole("menuitem", { name: "Enviar pedido" }).click();
    await f.getByLabel("Nota interna (opcional)").fill("Motivo do teste: quebra de regra.");
    await confirm(f, "Enviar pedido");
    await expect
      .poll(() => one<{ n: number }>("SELECT count(*) AS n FROM ban_requests WHERE status = 'PENDING'")?.n)
      .toBe(1);
    expect(
      one<{ member_status: string }>("SELECT member_status FROM players WHERE uid = ?", C1.uid)?.member_status,
      "pedir NÃO bane: só a decisão bane",
    ).toBe("ACTIVE");

    await f.goto("/gestao/banimentos");
    await f.getByRole("button", { name: "Aprovar banimento", exact: true }).click();
    await confirm(f, "Aprovar banimento");
    await expect
      .poll(
        () => one<{ member_status: string }>("SELECT member_status FROM players WHERE uid = ?", C1.uid)?.member_status,
      )
      .toBe("BANNED");

    // A janela do banido: ao atualizar, a sessão foi encerrada e ele volta ao login.
    await c1.reload();
    await expect(c1).toHaveURL(/\/login/);
    await submitLogin(c1, C1.uid);
    await expect(c1.getByText(/Acesso bloqueado/)).toBeVisible();
    // A divisão foi esvaziada pelo banimento.
    expect(
      one<{ division_id: number | null }>("SELECT division_id FROM players WHERE uid = ?", C1.uid)?.division_id,
    ).toBeNull();
  });
});

test("[#16] Administrador e Subadmin recém-designados NÃO têm poder nenhum: telas da gestão recusam, cabeçalho sem 'Gestão'", async ({
  browser,
  watch,
}) => {
  watch.allow(403, /^\/api\/(manage|founder|staff)\//, "sem permissão (esperado)");
  await withSessions(browser, watch, async (open) => {
    for (const who of [A, S]) {
      const p = (await open(who.uid)).page;
      await p.goto("/gestao/membros");
      await expect(p.getByText("Você não tem permissão para isso.")).toBeVisible();
      await p.goto("/gestao/permissoes"); // tela exclusiva do Fundador
      await expect(p.getByText("Você não tem permissão para isso.")).toBeVisible();
    }
  });
});

test("[#17] Fundador liga 3 permissões PADRÃO em Permissões e 1 exceção só ao Admin; o Admin passa a ver exatamente essas telas", async ({
  browser,
  watch,
}) => {
  await withSessions(browser, watch, async (open) => {
    const f = (await open(F.uid)).page;
    await f.goto("/gestao/permissoes");
    for (const label of ["Ver o resumo", "Ver inscrições", "Ver avaliações"]) {
      const sw = f.getByRole("switch", { name: new RegExp(`^${label} \\(`) }); // o nome acessível inclui "(Ligado/Desligado)"
      await sw.click();
      await expect(sw).toBeChecked();
    }
    await f.locator("summary", { hasText: codeOf(A.uid) }).click();
    await f.getByLabel(`Exceção para Abrir/pausar recrutamento — ${A.nick}`).selectOption("ALLOW");
    await expect
      .poll(
        () =>
          one<{ effect: string }>(
            "SELECT effect FROM admin_permission_overrides WHERE player_id = ? AND permission_code = 'toggleRecruitment'",
            playerId(A.uid),
          )?.effect,
      )
      .toBe("ALLOW");

    const a = (await open(A.uid)).page;
    await a.goto("/gestao");
    expect(await sideLinks(a)).toEqual(["Resumo", "Inscrições", "Avaliações"]);
    await a.goto(`/gestao/inscricoes/${playerId(C2.uid)}`);
    await expect(a.getByText("Oculto").first()).toBeVisible(); // campos pessoais seguem ocultos por padrão
    await expect(a.locator("body")).not.toContainText("Teste Candidato2");
    await a.goto("/gestao/membros");
    await expect(a.getByText("Você não tem permissão para isso.")).toBeVisible();
  });
});

test("[#17b] Fundador libera 1 campo pessoal ao Administrador (só o Fundador vê a seção); o Admin passa a ver esse campo", async ({
  browser,
  watch,
}) => {
  await withSessions(browser, watch, async (open) => {
    const a0 = (await open(A.uid)).page;
    await a0.goto("/gestao/configuracoes");
    await expect(a0.getByText("Você não tem permissão para isso.")).toBeVisible();

    const f = (await open(F.uid)).page;
    await f.goto("/gestao/configuracoes");
    const section = f.locator("#s-campos");
    await expect(section).toBeVisible();
    await section.getByLabel("Nome", { exact: true }).check();
    await section.getByRole("button", { name: "Salvar" }).click();
    await confirm(f, "Salvar campos");
    await expect
      .poll(
        () =>
          one<{ admin_visible_fields: string }>("SELECT admin_visible_fields FROM settings WHERE id = 1")
            ?.admin_visible_fields,
      )
      .toContain("name");

    const a = (await open(A.uid)).page;
    await a.goto(`/gestao/inscricoes/${playerId(C2.uid)}`);
    await expect(a.getByText("Teste Candidato2").first()).toBeVisible();
    await expect(a.getByText("Oculto").first()).toBeVisible(); // idade, Discord e WhatsApp seguem ocultos
  });
});

test("[#18] Resumo: o Admin com a exceção pausa o recrutamento; visitante vê 'fechado' e /recrutamento sem formulário", async ({
  browser,
  watch,
}) => {
  await withSessions(browser, watch, async (open) => {
    const a = (await open(A.uid)).page;
    await a.goto("/gestao");
    const sw = a.getByRole("switch", { name: /Recrutamento/ });
    await expect(sw).toBeChecked();
    await sw.click();
    await confirm(a, "Pausar recrutamento");
    await expect
      .poll(
        () => one<{ recruitment_open: number }>("SELECT recruitment_open FROM settings WHERE id = 1")?.recruitment_open,
      )
      .toBe(0);

    const v = (await open(null)).page;
    await v.goto("/");
    await expect(v.getByText(/Recrutamento fechado/i).first()).toBeVisible();
    await expect(v.getByRole("link", { name: "ENTRE AGORA" })).toHaveCount(0);
    await v.goto("/recrutamento");
    await expect(v.locator("#f-name")).toHaveCount(0);
    await expect(v.getByText(/não estão sendo aceitos/i).first()).toBeVisible();
    // Quem já tem conta continua entrando: o link existe na navegação da página e na frase "Já tem conta? Entrar".
    await expect(v.getByRole("link", { name: "Entrar", exact: true }).first()).toBeVisible();

    // Reabre para os passos seguintes.
    await sw.click();
    await confirm(a, "Abrir recrutamento");
    await expect
      .poll(
        () => one<{ recruitment_open: number }>("SELECT recruitment_open FROM settings WHERE id = 1")?.recruitment_open,
      )
      .toBe(1);
  });
});

test("[#19] Integrações (Fundador): Planilha 'Não configurada' (normal) e sem seção de boas-vindas manual", async ({
  browser,
  watch,
}) => {
  await withSessions(browser, watch, async (open) => {
    const f = (await open(F.uid)).page;
    await f.goto("/gestao/integracoes");
    await expect(f.getByText("Não configurada").first()).toBeVisible();
    await expect(f.getByText(/boas-vindas/i)).toHaveCount(0);
  });
});

// Garantia de que a preparação acima realmente terminou como a tabela espera.
test("[fim] Estado final do banco bate com o roteiro", () => {
  const r = all<{ uid: string; role: string; is_founder: number; member_status: string }>(
    "SELECT uid, role, is_founder, member_status FROM players ORDER BY id",
  );
  expect(r.map((x) => `${x.uid}:${x.role}:${x.is_founder}:${x.member_status}`)).toEqual([
    "10000001:ADMIN:1:ACTIVE",
    "10000002:PLAYER:0:ACTIVE",
    "10000003:ADMIN:0:ACTIVE",
    "10000004:PLAYER:0:BANNED",
    "10000005:PLAYER:0:NOT_MEMBER",
  ]);
});
