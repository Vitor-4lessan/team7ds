import type { Browser, BrowserContext, Page } from "@playwright/test";
import { test } from "@playwright/test";
import { loginApi } from "./api";
import { BASE_URL } from "./env";
import type { Watch } from "./watch";

export interface Session {
  ctx: BrowserContext;
  page: Page;
}

/** Abre um navegador isolado, já logado como a conta (pela API, para ser rápido), vigiado pelo detetive. */
export async function openAs(
  browser: Browser,
  watch: Watch,
  uid: string | null,
  viewport = { width: 1440, height: 900 },
): Promise<Session> {
  const ctx = await browser.newContext({
    baseURL: BASE_URL,
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    viewport,
  });
  watch.attachContext(ctx);
  if (uid) await loginApi(ctx, uid);
  const page = await ctx.newPage();
  return { ctx, page };
}

/**
 * Roda o teste com quantos navegadores precisar (`open(uid)`), fecha todos no fim e, se algo falhar, anexa uma
 * foto da tela de cada navegador ao relatório (os navegadores criados à mão não ganham foto automática).
 */
export async function withSessions<T>(
  browser: Browser,
  watch: Watch,
  fn: (open: (uid: string | null, viewport?: { width: number; height: number }) => Promise<Session>) => Promise<T>,
): Promise<T> {
  const opened: Session[] = [];
  const open = async (uid: string | null, viewport?: { width: number; height: number }) => {
    const s = await openAs(browser, watch, uid, viewport);
    opened.push(s);
    return s;
  };
  try {
    return await fn(open);
  } catch (e) {
    const info = test.info();
    for (const [i, s] of opened.entries())
      for (const [j, p] of s.ctx.pages().entries())
        if (!p.isClosed()) {
          const body = await p.screenshot({ fullPage: true }).catch(() => null);
          if (body)
            await info.attach(`tela-${i + 1}-${j + 1}.png`, { body, contentType: "image/png" }).catch(() => undefined);
        }
    throw e;
  } finally {
    for (const s of opened) await s.ctx.close().catch(() => undefined);
  }
}
