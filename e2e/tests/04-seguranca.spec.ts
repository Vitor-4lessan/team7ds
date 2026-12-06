// Segurança no nível da API e da tela: origem, tamanho e tipo do corpo, cabeçalhos, cookie, matriz de permissões
// (nenhum papel faz o que não pode), injeção de SQL, XSS, caracteres invisíveis e limites de tentativas.
import type { Browser } from "@playwright/test";
import { applicationBody, loginApi } from "../helpers/api";
import { clearThrottle } from "../helpers/db";
import { BASE_URL } from "../helpers/env";
import { A, ensureBase, ensureMember, F, M } from "../helpers/seed";
import { withSessions } from "../helpers/session";
import { expect, test } from "../helpers/watch";

test.describe.configure({ mode: "serial" });
test.beforeAll(async () => {
  await ensureBase();
  await ensureMember("10000020", "Jogador20");
  clearThrottle();
});

const json = { "content-type": "application/json", origin: BASE_URL };

async function as(browser: Browser, uid: string | null) {
  const ctx = await browser.newContext({ baseURL: BASE_URL });
  if (uid) await loginApi(ctx, uid);
  return ctx;
}

test("Origem: POST de outro site (ou sem origem) é recusado antes de qualquer lógica", async ({ request }) => {
  const body = JSON.stringify({ uid: "10000001", key: "A".repeat(43) });
  const evil = await request.post(`${BASE_URL}/api/auth/login`, {
    data: body,
    headers: { "content-type": "application/json", origin: "https://site-malicioso.example" },
  });
  expect(evil.status()).toBe(403);
  const none = await request.post(`${BASE_URL}/api/auth/login`, {
    data: body,
    headers: { "content-type": "application/json" },
  });
  expect(none.status()).toBe(403);
});

test("Corpo: tipo errado, JSON inválido e corpo gigante são recusados com erro claro (nunca 500)", async ({
  request,
}) => {
  const wrongType = await request.post(`${BASE_URL}/api/auth/login`, {
    data: "uid=1",
    headers: { "content-type": "text/plain", origin: BASE_URL },
  });
  expect([400, 415]).toContain(wrongType.status());
  const broken = await request.post(`${BASE_URL}/api/auth/login`, { data: "{isso não é json", headers: json });
  expect(broken.status()).toBe(400);
  const huge = await request.post(`${BASE_URL}/api/auth/login`, {
    data: JSON.stringify({ uid: "1", key: "x".repeat(20000) }),
    headers: json,
  });
  expect(huge.status()).toBe(413);
});

test("Cabeçalhos da API e cookie de sessão (HttpOnly, SameSite) e, no build de produção, a CSP", async ({
  browser,
  request,
}) => {
  const r = await request.get(`${BASE_URL}/api/public/status`);
  expect(r.headers()["x-content-type-options"]).toBe("nosniff");
  expect(r.headers()["cache-control"]).toMatch(/no-store/);

  const ctx = await browser.newContext({ baseURL: BASE_URL });
  const login = await ctx.request.post(`${BASE_URL}/api/auth/login`, {
    data: { uid: F.uid, key: (await applicationBody({ uid: F.uid, nick: F.nick })).key },
    headers: json,
  });
  expect(login.status()).toBe(200);
  const cookie = login.headers()["set-cookie"] ?? "";
  expect(cookie).toMatch(/HttpOnly/i);
  expect(cookie).toMatch(/SameSite=Lax/i);
  expect(cookie).toMatch(/Path=\//i);
  expect(await ctx.cookies(), "o JavaScript da página nunca enxerga o cookie de sessão").toEqual(
    expect.arrayContaining([expect.objectContaining({ httpOnly: true })]),
  );
  await ctx.close();

  if (process.env.E2E_MODE === "preview") {
    const home = await request.get(`${BASE_URL}/`);
    const csp = home.headers()["content-security-policy"] ?? "";
    expect(csp, "CSP do build de produção").toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp, "base e formulários só do próprio site").toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).not.toMatch(/unsafe-eval/);
    expect(home.headers()["cross-origin-opener-policy"], "isola a janela de outras origens").toBe("same-origin");
    expect(home.headers()["x-content-type-options"]).toBe("nosniff");
    expect(home.headers()["referrer-policy"]).toBe("same-origin");
  }
});

test("Matriz de permissões: cada papel só alcança o que pode (visitante, jogador, Administrador, Admin completo, Fundador)", async ({
  browser,
}) => {
  // v2: Fundador > Administrador (permissões individuais) > jogador > visitante. "Administrador" = só o que o Fundador liberou
  // (Resumo, Inscrições, Avaliações...); "Admin completo" = todas as permissões de Administrador ligadas, mas NUNCA as do Fundador.
  const roles: Array<[string, string | null]> = [
    ["visitante", null],
    ["jogador", "10000020"],
    ["administrador", A.uid],
    ["admin completo", M.uid],
    ["fundador", F.uid],
  ];
  // [método, caminho, corpo, esperado por papel na ordem acima; 0 = não executa (muda dados)]
  const matrix: Array<[string, string, unknown, number[]]> = [
    ["GET", "/api/me/events", undefined, [401, 200, 200, 200, 200]],
    ["GET", "/api/staff/summary", undefined, [401, 403, 200, 200, 200]],
    ["GET", "/api/staff/players", undefined, [401, 403, 200, 200, 200]],
    ["GET", "/api/manage/members", undefined, [401, 403, 403, 200, 200]],
    ["GET", "/api/founder/settings", undefined, [401, 403, 403, 403, 200]],
    ["GET", "/api/founder/permissions", undefined, [401, 403, 403, 403, 200]],
    [
      "PUT",
      "/api/founder/permissions/defaults",
      { permission: "viewDashboard", enabled: true },
      [401, 403, 403, 403, 0],
    ],
    ["PUT", "/api/founder/admin-fields", { fields: [] }, [401, 403, 403, 403, 0]],
  ];
  for (const [i, [name, uid]] of roles.entries()) {
    const ctx = await as(browser, uid);
    for (const [method, path, body, expected] of matrix) {
      if (expected[i] === 0) continue;
      const res = await ctx.request.fetch(`${BASE_URL}${path}`, { method, data: body, headers: json });
      expect(res.status(), `${name}: ${method} ${path}`).toBe(expected[i]);
    }
    await ctx.close();
  }
});

test("Injeção de SQL e curingas na busca da Moderação não vazam nem quebram (nunca 500)", async ({ browser }) => {
  const ctx = await as(browser, M.uid);
  const all = await (await ctx.request.get(`${BASE_URL}/api/manage/members`)).json();
  for (const q of ["' OR '1'='1", "'; DROP TABLE players; --", "%", "_", "\\", "a%' UNION SELECT * FROM players --"]) {
    const res = await ctx.request.get(`${BASE_URL}/api/manage/members?q=${encodeURIComponent(q)}`);
    expect(res.status(), `q=${q}`).toBe(200);
    const body = await res.json();
    expect(body.items.length, `q=${q} não devolve tudo`).toBeLessThan(all.items.length);
  }
  // A tabela segue de pé depois das tentativas.
  expect((await ctx.request.get(`${BASE_URL}/api/manage/members`)).status()).toBe(200);
  await ctx.close();
});

test("Cadastro: caracteres que invertem o texto, campo isca e limite por rede", async ({ request }) => {
  clearThrottle();
  const base = await applicationBody({ uid: "10000030", nick: "Bidi30" });
  const bidi = await request.post(`${BASE_URL}/api/applications`, {
    data: { ...base, nick: "ab\u202Ecd" },
    headers: json,
  });
  expect(bidi.status()).toBe(400);
  const bot = await request.post(`${BASE_URL}/api/applications`, {
    data: { ...base, website: "http://spam.example" },
    headers: json,
  });
  expect(bot.status(), "o campo isca preenchido é recusado sem pista").toBe(400);

  // Limite: 10 cadastros por hora por rede; a 11ª tentativa recebe 429 com Retry-After.
  clearThrottle();
  let limited = 0;
  for (let i = 0; i < 12; i++) {
    const uid = String(10000100 + i);
    const r = await request.post(`${BASE_URL}/api/applications`, {
      data: await applicationBody({ uid, nick: `Lim${i}` }),
      headers: json,
    });
    if (r.status() === 429) {
      limited++;
      expect(Number(r.headers()["retry-after"] ?? 0)).toBeGreaterThan(0);
    } else expect(r.status()).toBe(201);
  }
  expect(limited, "da 11ª em diante recebe 429").toBe(2);
  clearThrottle();
});

test("XSS: um nick com HTML aparece como texto na Moderação (nunca vira elemento)", async ({ browser, watch }) => {
  clearThrottle();
  await ensureMember("10000040", "<b>x</b>ab");
  await withSessions(browser, watch, async (open) => {
    const m = (await open(M.uid)).page;
    await m.goto("/gestao/membros");
    await expect(m.getByText("<b>x</b>ab").first()).toBeVisible();
    expect(await m.locator("main b").count(), "nenhum <b> real na página").toBe(0);
    expect(await m.evaluate(() => (window as unknown as { __xss?: number }).__xss ?? 0)).toBe(0);
  });
});

test("Senhas: derivadas no navegador; o servidor guarda só um hash e nunca devolve dados de acesso em /api/me", async ({
  browser,
}) => {
  const ctx = await as(browser, F.uid);
  const me = await (await ctx.request.get(`${BASE_URL}/api/me`)).json();
  const text = JSON.stringify(me);
  expect(text).not.toMatch(/auth_hash|auth_salt|authHash|authSalt|password|"key"|pepper/i);
  await ctx.close();
});
