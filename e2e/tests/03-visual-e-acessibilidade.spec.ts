// Linhas 20–23 da tabela (tema, teclado, tela estreita, efeitos reduzidos) e os problemas do vídeo de 11/11/2026,
// transformados em testes de regressão: logotipo vermelho, cabeçalho enxuto, botões que descem e encaixam, fundo e
// cursor visíveis e reagindo ao mouse, recrutamento sem "Como funciona", rodapé compacto e contraste nos dois temas.
import { auditContrast } from "../helpers/contrast";
import { BASE_URL } from "../helpers/env";
import { A, ensureBase, F } from "../helpers/seed";
import { withSessions } from "../helpers/session";
import { headerLinks, topOf } from "../helpers/ui";
import { expect, test } from "../helpers/watch";
import type { Page } from "@playwright/test";

test.beforeAll(async () => {
  await ensureBase();
});

const rgb = (c: string): [number, number, number] => {
  const m = c.match(/rgba?\(([^)]+)\)/);
  const p = (m?.[1] ?? "0,0,0")
    .split(/[,\s/]+/)
    .filter(Boolean)
    .map(Number);
  return [p[0] ?? 0, p[1] ?? 0, p[2] ?? 0];
};
const lum = ([r, g, b]: [number, number, number]) => {
  const f = (v: number) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : Math.pow((v / 255 + 0.055) / 1.055, 2.4));
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const ratio = (a: [number, number, number], b: [number, number, number]) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};
const setTheme = (page: Page, theme: "light" | "dark" | "system") =>
  page.addInitScript((t) => localStorage.setItem("t7ds-theme", t), theme);

/** Soma de opacidade do canvas numa região (mede o brilho/traços perto do mouse). */
const canvasAlpha = (page: Page, cx: number, cy: number, r: number) =>
  page.evaluate(
    ([x, y, rad]) => {
      const c = document.querySelector("canvas");
      const g = c?.getContext("2d");
      if (!c || !g) return -1;
      const k = c.width / window.innerWidth;
      const d = g.getImageData(
        Math.max(0, (x! - rad!) * k),
        Math.max(0, (y! - rad!) * k),
        rad! * 2 * k,
        rad! * 2 * k,
      ).data;
      let s = 0;
      for (let i = 3; i < d.length; i += 4) s += d[i] ?? 0;
      return s;
    },
    [cx, cy, r],
  );

for (const theme of ["dark", "light"] as const) {
  test(`[vídeo] Logotipo com o miolo VERMELHO no tema ${theme} (home e cabeçalho)`, async ({ page }) => {
    await setTheme(page, theme);
    await page.goto("/");
    // As cópias do efeito glitch (.t7-glitch-copy) são decorativas, invisíveis e de outra cor de propósito (vermelho/azul):
    // só o logotipo de verdade conta (herói, cabeçalho e rodapé).
    const colors = await page
      .locator(".t7-wm-letters")
      .evaluateAll((els) => els.filter((e) => !e.closest(".t7-glitch-copy")).map((e) => getComputedStyle(e).color));
    expect(colors.length).toBeGreaterThanOrEqual(2); // herói e cabeçalho
    for (const [i, color] of colors.entries()) {
      const [r, g, b] = rgb(color);
      expect(r, `miolo do logotipo ${i} é vermelho (${color})`).toBeGreaterThan(150);
      expect(g).toBeLessThan(90);
      expect(b).toBeLessThan(90);
    }
  });
}

test("[vídeo] Cabeçalho do visitante: só Início e Recrutamento; a rota /regras não existe mais", async ({ page }) => {
  await page.goto("/");
  expect(await headerLinks(page)).toEqual(["Início", "Recrutamento"]);
  await page.goto("/regras");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/não encontrada|404/i);
  await page.goto("/recrutamento");
  // O "Entrar" fica no seletor Cadastrar/Entrar do cartão (duas rotas, não abas).
  await expect(page.getByRole("link", { name: "Entrar", exact: true })).toBeVisible();
});

test("[vídeo] Botões da home: Ver regras → Como entrar → Redes sociais descem devagar até a seção e encaixam, sem mudar o endereço", async ({
  page,
}) => {
  await page.goto("/");
  // Sem scroll-snap: ele puxava a página no fim da rolagem suave (salto de ~100 px).
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).scrollSnapType)).toBe("none");
  const start = await page.evaluate(() => scrollY);
  const goal = await page.evaluate(
    () => (document.getElementById("regras")?.getBoundingClientRect().top ?? 0) + scrollY - 56,
  );
  // Registra cada posição da rolagem: não depende de medir num instante fixo (falhava em máquina lenta).
  await page.evaluate(() => {
    const w = window as unknown as { positions: number[] };
    w.positions = [];
    addEventListener("scroll", () => w.positions.push(scrollY));
  });
  await page.getByRole("link", { name: "VER REGRAS" }).click();
  await expect.poll(() => topOf(page, "regras"), { timeout: 4000 }).toBeLessThanOrEqual(60);
  const positions = await page.evaluate(() => (window as unknown as { positions: number[] }).positions);
  const between = positions.filter((y) => y > start && y < goal - 5);
  expect(between.length, "a descida é gradual (não salta)").toBeGreaterThan(2);
  expect(await topOf(page, "regras")).toBeGreaterThanOrEqual(50);
  expect(new URL(page.url()).pathname + new URL(page.url()).hash, "o endereço não muda").toBe("/");
  // O foco vai ao título da seção (teclado e leitor de tela continuam de onde a pessoa chegou).
  await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe("regras-titulo");

  await page.getByRole("link", { name: "COMO ENTRAR" }).click();
  // Seções perto do fim da página não conseguem subir até o cabeçalho: vale "encaixou no topo" OU "chegou ao fim da página".
  const atBottom = () => page.evaluate(() => scrollY + innerHeight >= document.documentElement.scrollHeight - 2);
  await expect
    .poll(async () => (await topOf(page, "como-entrar")) <= 60 || (await atBottom()), { timeout: 4000 })
    .toBe(true);
  await page.getByRole("link", { name: "REDES SOCIAIS" }).click();
  await expect
    .poll(
      async () =>
        (await topOf(page, "redes")) <= 60 ||
        (await page.evaluate(() => scrollY + innerHeight >= document.documentElement.scrollHeight - 2)),
      { timeout: 4000 },
    )
    .toBe(true);

  // "QUERO ENTRAR →" continua levando ao recrutamento (rota).
  await page.getByRole("link", { name: "QUERO ENTRAR →" }).click();
  await expect(page).toHaveURL(/\/recrutamento$/);
});

test("[vídeo] As 10 regras e o texto integral ficam na própria home", async ({ page }) => {
  await page.goto("/");
  const rules = page.locator("#regras article");
  await expect(rules).toHaveCount(10);
  await expect(page.locator("#regras")).toContainText(
    "Membros ausentes por muito tempo sem aviso prévio poderão ser removidos.",
  );
  await expect(page.locator("#regras")).not.toContainText(/15 dias/); // a regra oficial não tem prazo
});

test("[vídeo] Fundo animado visível e reagindo ao mouse (vórtice e brilho); cursor temático", async ({ page }) => {
  await page.goto("/");
  const cx = 720;
  const cy = 450;
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const c = document.querySelector("canvas");
          const g = c?.getContext("2d");
          if (!c || !g) return -1;
          const d = g.getImageData(0, 0, c.width, c.height).data;
          let n = 0;
          for (let i = 3; i < d.length; i += 4) if ((d[i] ?? 0) > 40) n++;
          return n;
        }),
      { message: "traços desenhados no canvas", timeout: 8000 },
    )
    .toBeGreaterThan(120);
  await page.mouse.move(100, 100);
  await page.waitForTimeout(600);
  const before = await canvasAlpha(page, cx, cy, 160);
  for (let i = 0; i < 70; i++) {
    const a = (i / 70) * Math.PI * 2;
    await page.mouse.move(cx + Math.cos(a) * 60, cy + Math.sin(a) * 40);
    await page.waitForTimeout(16);
  }
  const after = await canvasAlpha(page, cx, cy, 160);
  expect(after, "perto do mouse o brilho e os traços aumentam").toBeGreaterThan(before * 1.15);

  // Está animado de verdade: dois quadros espaçados são diferentes.
  const hash = () => page.evaluate(() => document.querySelector("canvas")?.toDataURL().slice(-400));
  const h1 = await hash();
  await page.waitForTimeout(500);
  expect(await hash()).not.toBe(h1);

  // Cursor: nativo temático (mira vermelha em SVG) + anel que acompanha o mouse e cresce sobre o que é clicável.
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).cursor)).toContain("url(");
  expect(await page.getByRole("link", { name: "ENTRE AGORA" }).evaluate((e) => getComputedStyle(e).cursor)).toContain(
    "url(",
  );
  const ring = page.locator(".t7-cursor-ring");
  await expect(ring).toBeAttached();
  const btn = await page.getByRole("link", { name: "ENTRE AGORA" }).boundingBox();
  await page.mouse.move(btn!.x + btn!.width / 2, btn!.y + btn!.height / 2, { steps: 8 });
  await expect(ring).toHaveAttribute("data-state", "hover");
  const box = await ring.boundingBox();
  expect(Math.abs(box!.x + box!.width / 2 - (btn!.x + btn!.width / 2)), "o anel acompanha o mouse").toBeLessThan(60);
});

test("[vídeo] Recrutamento: sem 'Como funciona', cartão centralizado e rodapé compacto", async ({ page }) => {
  await page.goto("/recrutamento");
  await expect(page.getByRole("heading", { name: /Como funciona/i })).toHaveCount(0);
  const card = await page.locator("form").first().boundingBox();
  expect(Math.abs(card!.x + card!.width / 2 - 720), "formulário centralizado").toBeLessThan(60);
  const footer = await page.locator("footer").boundingBox();
  expect(footer!.height, "rodapé baixo (≤ 120 px no desktop)").toBeLessThanOrEqual(120);
  // Escolher a plataforma de jogo não pode gerar o aviso "uncontrolled to controlled" (o detetive pegaria).
  await page.getByRole("radio", { name: "Mobile" }).click();
  await page.getByRole("radio", { name: "Ambos" }).click();
});

test("[vídeo] Tema claro: contraste forte e mais vermelho", async ({ page }) => {
  await setTheme(page, "light");
  await page.goto("/");
  const body = rgb(await page.evaluate(() => getComputedStyle(document.body).color));
  const bg = rgb(await page.evaluate(() => getComputedStyle(document.body).backgroundColor));
  expect(ratio(body, bg), "texto principal ≥ 7:1 (AAA)").toBeGreaterThanOrEqual(7);
  const [r, g, b] = rgb(
    await page
      .locator("header")
      .first()
      .evaluate((e) => getComputedStyle(e).borderBottomColor),
  );
  expect(r, "cabeçalho com linha vermelha no claro").toBeGreaterThan(140);
  expect(g).toBeLessThan(60);
  expect(b).toBeLessThan(70);
});

test("[#20] Tema Claro, Escuro e Sistema: troca pelo menu, persiste e não pisca", async ({ page, request }) => {
  await page.goto("/");
  const html = await (await request.get("/")).text();
  const head = html.slice(0, html.indexOf("</head>"));
  expect(head, "script do tema é bloqueante e vem no <head> (evita o 'piscar')").toMatch(
    /<script[^>]*src="\/theme-init\.js"[^>]*>/,
  );
  expect(head).not.toMatch(/<script[^>]*(defer|async|type="module")[^>]*theme-init/);

  const open = () => page.getByRole("button", { name: /Tema: .*Alterar tema/ }).click();
  await open();
  await page.getByRole("menuitemradio", { name: "Claro" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  expect(await page.evaluate(() => localStorage.getItem("t7ds-theme"))).toBe("light");
  await open();
  await page.getByRole("menuitemradio", { name: "Escuro" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await open();
  await page.getByRole("menuitemradio", { name: "Sistema" }).click();
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  // A única coisa guardada no navegador é a preferência de tema.
  const keys = await page.evaluate(() => Object.keys(localStorage));
  expect(keys).toEqual(["t7ds-theme"]);
});

test("[#20] Contraste (WCAG 2.2) de todas as telas, nos dois temas: nenhum texto abaixo de 4,5:1 (3:1 se grande)", async ({
  browser,
  watch,
}) => {
  test.slow();
  const pages = [
    "/",
    "/recrutamento",
    "/login",
    "/privacidade",
    "/termos",
    "/contato",
    "/painel",
    "/painel/perfil",
    "/gestao",
    "/gestao/inscricoes",
    "/gestao/avaliacoes",
    "/gestao/historico",
    "/gestao/membros",
    "/gestao/divisoes",
    "/gestao/configuracoes",
    "/gestao/integracoes",
  ];
  const report: Array<{ tema: string; pagina: string; problemas: unknown }> = [];
  for (const theme of ["dark", "light"] as const) {
    await withSessions(browser, watch, async (open) => {
      const visitor = (await open(null)).page;
      const staff = (await open(F.uid)).page;
      for (const p of [visitor, staff]) await setTheme(p, theme);
      for (const path of pages) {
        const page = ["/", "/recrutamento", "/login", "/privacidade", "/termos", "/contato"].includes(path)
          ? visitor
          : staff;
        await page.goto(path);
        await page.waitForLoadState("networkidle");
        await page.waitForTimeout(500);
        const issues = await auditContrast(page);
        if (issues.length) report.push({ tema: theme, pagina: path, problemas: issues });
      }
    });
  }
  if (report.length)
    await test
      .info()
      .attach("contraste.json", { body: JSON.stringify(report, null, 2), contentType: "application/json" });
  expect(report, "textos com contraste insuficiente (veja o anexo contraste.json)").toEqual([]);
});

test("[#21] Só teclado: foco sempre visível na home e no cadastro; Esc fecha o diálogo e devolve o foco", async ({
  browser,
  watch,
}) => {
  const ringVisible = (page: Page) =>
    page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return false;
      const s = getComputedStyle(el);
      const outline = s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0;
      const shadow = s.boxShadow !== "none" && /\d/.test(s.boxShadow);
      return outline || shadow;
    });
  await withSessions(browser, watch, async (open) => {
    const v = (await open(null)).page;
    await v.goto("/");
    for (let i = 0; i < 8; i++) {
      await v.keyboard.press("Tab");
      expect(await ringVisible(v), `anel de foco visível no Tab ${i + 1}`).toBe(true);
    }
    await v.goto("/recrutamento");
    await expect(v.locator("#f-name")).toBeVisible(); // o formulário só aparece depois que o status do recrutamento chega
    const order: string[] = [];
    for (let i = 0; i < 14; i++) {
      await v.keyboard.press("Tab");
      order.push(
        await v.evaluate(
          () =>
            (document.activeElement as HTMLElement | null)?.id ||
            document.activeElement?.getAttribute("role") ||
            document.activeElement?.tagName ||
            "",
        ),
      );
    }
    const ids = order.filter((x) => x.startsWith("f-"));
    expect(ids.slice(0, 4), "ordem lógica dos campos").toEqual(["f-name", "f-age", "f-nick", "f-uid"]);

    // Diálogo: Esc fecha e o foco volta para o menu de ações.
    // v2: só o Fundador altera a situação de outro Administrador, então é ele quem abre o menu sobre o Admin.
    const m = (await open(F.uid)).page;
    await m.goto("/gestao/membros");
    await m.getByRole("button", { name: `Ações de ${A.nick}` }).click();
    await m
      .getByRole("menuitem", { name: /Inativar|Ativar/ })
      .first()
      .click();
    await expect(m.getByRole("alertdialog")).toBeVisible();
    await m.keyboard.press("Escape");
    await expect(m.getByRole("alertdialog")).toBeHidden();
    await expect
      .poll(() => m.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? ""), {
        message: "o foco volta ao menu de ações",
      })
      .toMatch(/^Ações de /);
  });
});

const PUBLIC = ["/", "/recrutamento", "/login"];
const STAFF = [
  "/painel",
  "/painel/perfil",
  "/gestao",
  "/gestao/inscricoes",
  "/gestao/avaliacoes",
  "/gestao/historico",
  "/gestao/membros",
  "/gestao/divisoes",
  "/gestao/configuracoes",
  "/gestao/integracoes",
];

test("[#22] Sem rolagem lateral em 320 a 2560 px; no celular o menu vira gaveta e as tabelas viram cartões", async ({
  browser,
  watch,
}) => {
  test.slow();
  const widths = [320, 360, 375, 768, 1024, 1280, 1920, 2560];
  const problems: string[] = [];
  await withSessions(browser, watch, async (open) => {
    const v = (await open(null)).page;
    const s = (await open(F.uid)).page;
    // Este teste mede LAYOUT, não animação. Com "Reduzir animações" ligado (escolha do visitante, guardada em t7ds-motion) o
    // fundo fica parado: sem isso, dois navegadores com o fundo animado em 2560 px deixam a máquina lenta e as páginas
    // passam de 30 s para carregar. (O pedido do SISTEMA por menos movimento não vale mais: D27.)
    for (const p of [v, s]) await p.addInitScript(() => localStorage.setItem("t7ds-motion", "reduced"));
    for (const w of widths) {
      for (const [page, paths] of [
        [v, PUBLIC],
        [s, STAFF],
      ] as const) {
        await page.setViewportSize({ width: w, height: 900 });
        for (const path of paths) {
          if (page === s && ![320, 360, 768, 1280, 2560].includes(w)) continue;
          await page.goto(path);
          await page.waitForLoadState("networkidle");
          const { over, culprits } = await page.evaluate(() => {
            const W = window.innerWidth;
            const over = document.documentElement.scrollWidth - W;
            // quem passa da borda direita (ajuda a achar a causa sem abrir o navegador)
            const culprits: string[] = [];
            if (over > 1)
              for (const e of document.querySelectorAll("body *")) {
                const r = e.getBoundingClientRect();
                if (r.width > 0 && r.right > W + 1 && culprits.length < 3)
                  culprits.push(
                    `${e.tagName.toLowerCase()}.${String(e.className).slice(0, 50)}(direita=${Math.round(r.right)})`,
                  );
              }
            return { over, culprits };
          });
          if (over > 1) problems.push(`${w}px ${path}: ${over}px de rolagem lateral — ${culprits.join(" | ")}`);
        }
      }
    }
    // Celular: gaveta com os itens do cabeçalho + grupos da equipe + Sair; nada de Moderação no cabeçalho.
    await s.setViewportSize({ width: 390, height: 844 });
    await s.goto("/gestao");
    await s.getByRole("button", { name: "Menu" }).click();
    const drawer = s.getByRole("dialog");
    for (const t of [
      "Início",
      "Meu processo",
      "Perfil",
      "Resumo",
      "Inscrições",
      "Avaliações",
      "Histórico",
      "Membros",
      "Divisões",
      "Configurações",
      "Integrações",
    ])
      await expect(drawer.getByRole("link", { name: t, exact: true }), `gaveta tem "${t}"`).toBeVisible();
    await expect(drawer.getByRole("button", { name: /Sair/ })).toBeVisible();
    await s.keyboard.press("Escape");
    // Tabelas viram cartões abaixo de 768 px.
    await s.goto("/gestao/membros");
    await s.waitForLoadState("networkidle");
    expect(await s.locator("table:visible").count(), "sem <table> visível no celular").toBe(0);
  });
  expect(problems, "páginas com rolagem lateral").toEqual([]);
});

test("[#23] Animações já vêm LIGADAS, mesmo com o sistema pedindo menos movimento (D27): fundo se mexe, cursor tático e rolagem suave", async ({
  browser,
  watch,
}) => {
  // `browser.newContext()` NÃO herda o baseURL/idioma da configuração: sem eles, page.goto("/") não tem endereço.
  const ctx = await browser.newContext({
    baseURL: BASE_URL,
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    reducedMotion: "reduce", // como no Windows com "Efeitos de animação" desligado
    viewport: { width: 1440, height: 900 },
  });
  watch.attachContext(ctx);
  const page = await ctx.newPage();
  try {
    await page.goto("/");
    await page.mouse.move(400, 300);
    await page.mouse.move(700, 450, { steps: 10 });
    await expect(page.locator(".t7-cursor").first()).toBeAttached();
    await expect(page.locator("canvas")).toBeAttached();
    await page.waitForTimeout(500);
    const hash = () => page.evaluate(() => document.querySelector("canvas")?.toDataURL().slice(-400));
    const h1 = await hash();
    expect(h1, "o fundo desenhou").toBeTruthy();
    await page.waitForTimeout(800);
    expect(await hash(), "o fundo se mexe sem o visitante precisar ligar nada").not.toBe(h1);
    await page.getByRole("link", { name: "VER REGRAS" }).click();
    await page.waitForTimeout(150);
    expect(await topOf(page, "regras"), "a rolagem é gradual, não salta").toBeGreaterThan(80);
  } finally {
    await ctx.close();
  }
});

test("[#23b] 'Reduzir animações' no menu de tema: fundo parado, sem cursor tático, rolagem direta; a escolha persiste e dá para ligar de novo", async ({
  browser,
  watch,
}) => {
  const ctx = await browser.newContext({
    baseURL: BASE_URL,
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    viewport: { width: 1440, height: 900 },
  });
  watch.attachContext(ctx);
  const page = await ctx.newPage();
  try {
    await page.goto("/");
    await page.getByRole("button", { name: /Alterar tema/ }).click();
    await page.getByRole("menuitem", { name: /Animações: ligadas/ }).click();
    await expect(page.locator("html")).toHaveAttribute("data-motion", "reduced");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-motion", "reduced"); // persiste
    await page.mouse.move(400, 300);
    await page.mouse.move(700, 450, { steps: 10 });
    await expect(page.locator(".t7-cursor")).toHaveCount(0);
    await expect(page.locator("canvas")).toBeAttached();
    await page.waitForTimeout(500);
    const hash = () => page.evaluate(() => document.querySelector("canvas")?.toDataURL().slice(-400));
    const h1 = await hash();
    expect(h1, "o fundo desenhou o quadro único").toBeTruthy();
    await page.waitForTimeout(800);
    expect(await hash(), "o fundo fica parado (um quadro só)").toBe(h1);
    await page.getByRole("link", { name: "VER REGRAS" }).click();
    await page.waitForTimeout(150);
    expect(await topOf(page, "regras"), "a rolagem salta direto, sem animação").toBeLessThanOrEqual(60);
    // Volta a ligar.
    await page.getByRole("button", { name: /Alterar tema/ }).click();
    await page.getByRole("menuitem", { name: /Animações: reduzidas/ }).click();
    await expect(page.locator("html")).toHaveAttribute("data-motion", "full");
  } finally {
    await ctx.close();
  }
});

test("[vídeo] 'Ver regras': as 10 regras e o botão 'Como entrar' cabem inteiros na tela (desktop e iPhone 16)", async ({
  page,
}) => {
  for (const [w, h] of [
    [1440, 900],
    [1280, 720],
    [393, 852],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    await page.goto("/");
    await page.getByRole("link", { name: "VER REGRAS" }).click();
    await expect.poll(() => topOf(page, "regras"), { timeout: 4000 }).toBeLessThanOrEqual(60);
    const fit = await page.evaluate(() => {
      const heading = document.getElementById("regras-titulo")?.getBoundingClientRect();
      const last = document.querySelectorAll("#regras article");
      const lastBox = last[last.length - 1]?.getBoundingClientRect();
      const btn = [...document.querySelectorAll("#regras a")].find((a) => /COMO ENTRAR/.test(a.textContent ?? ""));
      const btnBox = btn?.getBoundingClientRect();
      return {
        headingTop: heading?.top ?? -1,
        lastBottom: lastBox?.bottom ?? 9999,
        btnBottom: btnBox?.bottom ?? 9999,
        height: innerHeight,
      };
    });
    expect(fit.headingTop, `${w}x${h}: o título aparece`).toBeGreaterThanOrEqual(56);
    expect(fit.lastBottom, `${w}x${h}: a última regra aparece inteira`).toBeLessThanOrEqual(fit.height);
    expect(fit.btnBottom, `${w}x${h}: o botão aparece, sem rolar`).toBeLessThanOrEqual(fit.height);
  }
});
