import {
  expect,
  test as base,
  type BrowserContext,
  type ConsoleMessage,
  type Page,
  type Response,
} from "@playwright/test";

/** Tudo que o "detetive" considera suspeito numa página: erro no console, aviso do React/Radix, exceção, CSP, HTTP ruim. */
export interface Finding {
  kind: "console" | "pageerror" | "http" | "csp" | "requestfailed";
  text: string;
  url?: string;
}

interface Allowed {
  status: number;
  path: RegExp;
  method?: string;
  why: string;
}

/**
 * Nenhuma resposta 4xx/5xx é "normal" no uso do site. O visitante pergunta `GET /api/session`, que responde 200 com
 * `me: null` (antes era 401 em `/api/me`, e o Chrome mostrava "Failed to load resource" no Console a cada visita).
 */
const ALWAYS_ALLOWED: Allowed[] = [];

export class Watch {
  private readonly extra: Allowed[] = [];
  private readonly list: Finding[] = [];
  private readonly httpSeen: Array<{ status: number; path: string; method: string }> = [];
  private readonly pages = new Set<Page>();

  /** Libera uma resposta 4xx/5xx que ESTE teste provoca de propósito (ex.: senha errada → 401). */
  allow(status: number, path: RegExp, why: string, method?: string): void {
    this.extra.push({ status, path, why, ...(method ? { method } : {}) });
  }

  attach(page: Page): void {
    if (this.pages.has(page)) return;
    this.pages.add(page);
    void page.addInitScript(() => {
      const w = window as unknown as { __csp?: string[] };
      w.__csp = [];
      document.addEventListener("securitypolicyviolation", (e) => {
        w.__csp?.push(`${e.violatedDirective} bloqueou ${e.blockedURI || "inline"}`);
      });
    });
    page.on("console", (m) => this.onConsole(m));
    page.on("pageerror", (e) => this.list.push({ kind: "pageerror", text: String(e.message).slice(0, 300) }));
    page.on("response", (r) => this.onResponse(r));
    page.on("requestfailed", (r) => {
      const why = r.failure()?.errorText ?? "";
      if (/ERR_ABORTED|NS_BINDING_ABORTED|cancel/i.test(why)) return; // navegação interrompida: normal
      this.list.push({ kind: "requestfailed", text: `${r.method()} ${why}`, url: this.pathOf(r.url()) });
    });
  }

  attachContext(context: BrowserContext): void {
    context.pages().forEach((p) => this.attach(p));
    context.on("page", (p) => this.attach(p));
  }

  private pathOf(url: string): string {
    try {
      return new URL(url).pathname;
    } catch {
      return url;
    }
  }

  private isAllowed(status: number, path: string, method?: string): boolean {
    return [...ALWAYS_ALLOWED, ...this.extra].some(
      (a) => a.status === status && a.path.test(path) && (!a.method || !method || a.method === method),
    );
  }

  private onResponse(r: Response): void {
    const status = r.status();
    if (status < 400) return;
    const path = this.pathOf(r.url());
    const method = r.request().method();
    this.httpSeen.push({ status, path, method });
    if (!path.startsWith("/api/")) {
      // arquivo estático faltando (404) também é problema
      this.list.push({ kind: "http", text: `${method} ${status}`, url: path });
      return;
    }
    if (!this.isAllowed(status, path, method)) this.list.push({ kind: "http", text: `${method} ${status}`, url: path });
  }

  private onConsole(m: ConsoleMessage): void {
    const type = m.type();
    if (type !== "error" && type !== "warning") return;
    const text = m.text();
    // "Failed to load resource: ... status of 401" é o eco de uma resposta HTTP já avaliada em onResponse.
    const echo = /Failed to load resource: the server responded with a status of (\d+)/.exec(text);
    if (echo) {
      const path = this.pathOf(m.location().url);
      if (this.isAllowed(Number(echo[1]), path)) return;
      // Não liberada: já foi registrada como "http" (ou será); evita duplicar.
      return;
    }
    // O Chrome avisa "Multiple readback operations using getImageData..." quando o TESTE lê os pixels do fundo para medi-lo.
    // O site nunca lê pixels (só desenha): o aviso não é do site.
    if (/Canvas2D: Multiple readback operations using getImageData/.test(text)) return;
    this.list.push({ kind: "console", text: `${type}: ${text}`.slice(0, 400), url: this.pathOf(m.location().url) });
  }

  async collectCsp(pages: Page[]): Promise<void> {
    for (const p of pages) {
      if (p.isClosed()) continue;
      const v = await p.evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? []).catch(() => []);
      for (const t of v) this.list.push({ kind: "csp", text: t });
    }
  }

  findings(): Finding[] {
    return this.list;
  }
  http(): ReadonlyArray<{ status: number; path: string; method: string }> {
    return this.httpSeen;
  }
  clear(): void {
    this.list.length = 0;
    this.httpSeen.length = 0;
  }
}

/**
 * `test` com um "detetive" automático: ao fim de cada teste, qualquer erro/aviso de console, exceção, violação de CSP,
 * requisição falha ou HTTP 4xx/5xx inesperado vira falha, com a lista anexada ao relatório.
 */
export const test = base.extend<{ watch: Watch }>({
  watch: [
    async ({ context }, use, info) => {
      const w = new Watch();
      w.attachContext(context);
      await use(w);
      await w.collectCsp(context.pages());
      const bad = w.findings();
      if (bad.length)
        await info.attach("achados-do-detetive.json", {
          body: JSON.stringify(bad, null, 2),
          contentType: "application/json",
        });
      expect.soft(bad, "o detetive encontrou algo suspeito (console, CSP ou HTTP)").toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };
