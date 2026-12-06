import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { INDEXABLE, SITE_URL } from "../../src/content/site";

const root = path.resolve(import.meta.dirname, "../..");
const read = (f: string) => readFileSync(path.join(root, f), "utf8");

describe("SEO: arquivos estáticos coerentes com src/content/site.ts", () => {
  it("o sitemap lista exatamente as páginas indexáveis, com o endereço do site", () => {
    const locs = [...read("public/sitemap.xml").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    const expected = Object.keys(INDEXABLE).map((p) => (p === "/" ? `${SITE_URL}/` : `${SITE_URL}${p}`));
    expect(locs.sort()).toEqual(expected.sort());
  });
  it("robots.txt libera o site, bloqueia só /api/ e aponta para o sitemap certo", () => {
    const r = read("public/robots.txt");
    expect(r).toMatch(/^User-agent: \*$/m);
    expect(r).toMatch(/^Disallow: \/api\/$/m);
    expect(r).not.toMatch(/^Disallow: \/(painel|gestao|login)/m); // bloquear impede o buscador de ler o noindex
    expect(r).toContain(`Sitemap: ${SITE_URL}/sitemap.xml`);
  });
  it("index.html usa o mesmo endereço (canônico, imagem de compartilhamento, JSON-LD) e uma imagem JPEG existente", () => {
    const h = read("index.html");
    expect(h).toContain(`<link rel="canonical" href="${SITE_URL}/" />`);
    expect(h).toContain(`property="og:image" content="${SITE_URL}/og-image.jpg"`);
    expect(h).toContain(`name="twitter:image" content="${SITE_URL}/og-image.jpg"`);
    expect(h).toContain(`"url": "${SITE_URL}/"`);
    expect(h).not.toMatch(/content="\/favicon\.ico"/);
    const og = readFileSync(path.join(root, "public/og-image.jpg"), "latin1");
    expect([og.charCodeAt(0), og.charCodeAt(1)]).toEqual([0xff, 0xd8]); // começa como JPEG
  });
  it("_headers marca as áreas privadas com noindex", () => {
    const h = read("public/_headers");
    for (const p of ["/login", "/painel", "/painel/*", "/gestao", "/gestao/*"]) {
      expect(h).toMatch(new RegExp(`^${p.replace("*", "\\*")}\\n\\s+X-Robots-Tag: noindex`, "m"));
    }
  });
  it("as descrições têm tamanho útil para resultados de busca", () => {
    for (const [p, d] of Object.entries(INDEXABLE)) {
      expect(d.length, p).toBeGreaterThanOrEqual(50);
      expect(d.length, p).toBeLessThanOrEqual(160);
    }
  });
});
