import { expect, type Locator, type Page } from "@playwright/test";
import { PASSWORD } from "./env";

export const GAME = { PC: "Computador (PC)", MOBILE: "Mobile", BOTH: "Ambos" } as const;

export interface ApplyData {
  name: string;
  age: number | string;
  nick: string;
  uid: string;
  game?: keyof typeof GAME;
  whatsapp?: { number: string; name: string };
  discord?: { user: string; display: string };
  password?: string;
  confirm?: string;
}

/** Preenche o formulário de /recrutamento (não envia). */
export async function fillApply(page: Page, d: ApplyData): Promise<void> {
  await page.locator("#f-name").fill(d.name);
  await page.locator("#f-age").fill(String(d.age));
  await page.locator("#f-nick").fill(d.nick);
  await page.locator("#f-uid").fill(d.uid);
  await page.getByRole("radio", { name: GAME[d.game ?? "PC"] }).click();
  if (d.whatsapp) {
    await page.locator("#f-whatsappNumber").fill(d.whatsapp.number);
    await page.locator("#f-whatsappName").fill(d.whatsapp.name);
  }
  if (d.discord) {
    await page.locator("#f-discordUsername").fill(d.discord.user);
    await page.locator("#f-discordDisplay").fill(d.discord.display);
  }
  await page.locator("#f-password").fill(d.password ?? PASSWORD);
  await page.locator("#f-passwordConfirm").fill(d.confirm ?? d.password ?? PASSWORD);
}

export const submitApply = (page: Page) => page.getByRole("button", { name: "ENVIAR RECRUTAMENTO" }).click();

/** Cadastro completo pela tela; termina no /painel. */
export async function applyViaUi(page: Page, d: ApplyData): Promise<void> {
  await page.goto("/recrutamento");
  await fillApply(page, d);
  await submitApply(page);
  await expect(page).toHaveURL(/\/painel$/);
}

/** Entra pela tela de login; sem esperar o resultado (deixa o teste checar sucesso ou erro). */
export async function submitLogin(page: Page, uid: string, password = PASSWORD): Promise<void> {
  await page.goto("/login");
  await page.locator("#l-uid").fill(uid);
  await page.locator("#l-password").fill(password);
  await page.getByRole("button", { name: "ENTRAR", exact: true }).click();
}

export async function loginViaUi(page: Page, uid: string, password = PASSWORD): Promise<void> {
  await submitLogin(page, uid, password);
  await expect(page).toHaveURL(/\/painel$/);
}

/** Botão "Sair" do cabeçalho (desktop). */
export async function logoutHeader(page: Page): Promise<void> {
  await page.locator("header").getByRole("button", { name: "Sair", exact: true }).click();
  await expect(page).toHaveURL(/\/login/);
}

/** Diálogo de confirmação aberto (Radix AlertDialog). */
export const dialog = (page: Page): Locator => page.getByRole("alertdialog");

/** Clica no botão de confirmar do diálogo e espera ele fechar. */
export async function confirm(page: Page, label: string): Promise<void> {
  const d = dialog(page);
  await expect(d).toBeVisible();
  await d.getByRole("button", { name: label, exact: true }).click();
  await expect(d).toBeHidden();
}

/**
 * Rótulo de cada link como a pessoa (e o leitor de tela) o entende. NÃO use `innerText`/`textContent` aqui: o CSS põe os
 * itens do menu em MAIÚSCULAS (o innerText devolveria "INÍCIO") e o rótulo aparece duas vezes no HTML (um trecho só para
 * leitores de tela e outro, embaralhado, só visual), então o texto bruto vira "InícioInício".
 * O selo de avisos de "Meu processo" ("2 novos") não faz parte do rótulo.
 */
async function labelsOf(links: Locator): Promise<string[]> {
  await links.first().waitFor(); // o menu só existe depois que GET /api/me responde (antes há um esqueleto cinza)
  return links.evaluateAll((els) =>
    els.map((el) => {
      const real = el.querySelector(":scope > .sr-only")?.textContent ?? el.textContent ?? "";
      return real
        .replace(/\s+/g, " ")
        .trim()
        .replace(/\s+\d+(\s+novos?)?$/, "");
    }),
  );
}

/** Menus do cabeçalho principal (só os links, na ordem). */
export async function headerLinks(page: Page): Promise<string[]> {
  return labelsOf(page.locator("header").getByRole("navigation", { name: "Principal" }).getByRole("link"));
}

/** Textos dos links do menu lateral (áreas da equipe, desktop). */
export async function sideLinks(page: Page): Promise<string[]> {
  return labelsOf(page.getByRole("navigation", { name: "Área da equipe" }).getByRole("link"));
}

/** Linha (ou cartão) de uma tabela que contém o texto. */
export const rowWith = (page: Page, text: string | RegExp): Locator =>
  page.locator("tr, li[role='listitem'], article, li").filter({ hasText: text }).first();

/** Posição (px) do topo de uma seção em relação ao topo da janela. */
export const topOf = (page: Page, id: string): Promise<number> =>
  page.evaluate((i) => document.getElementById(i)?.getBoundingClientRect().top ?? NaN, id);
