import { beforeEach, describe, expect, it } from "vitest";
import { INDEXABLE, SITE_URL } from "@/content/site";
import { applySeo, normalizePath } from "./seo";

const q = (s: string) => document.head.querySelector(s);
const robots = () => q('meta[name="robots"]')?.getAttribute("content");

describe("applySeo", () => {
  beforeEach(() => {
    document.head.innerHTML = "";
  });
  it("página pública: index, descrição própria, canonical e og:url", () => {
    applySeo("/contato");
    expect(robots()).toBe("index, follow");
    expect(q('meta[name="description"]')?.getAttribute("content")).toBe(INDEXABLE["/contato"]);
    expect(q('link[rel="canonical"]')?.getAttribute("href")).toBe(`${SITE_URL}/contato`);
    expect(q('meta[property="og:url"]')?.getAttribute("content")).toBe(`${SITE_URL}/contato`);
  });
  it("a home usa a barra final e barra no fim de outras rotas é ignorada", () => {
    applySeo("/");
    expect(q('link[rel="canonical"]')?.getAttribute("href")).toBe(`${SITE_URL}/`);
    applySeo("/termos/");
    expect(q('link[rel="canonical"]')?.getAttribute("href")).toBe(`${SITE_URL}/termos`);
    expect(normalizePath("/a///")).toBe("/a");
  });
  it.each(["/login", "/painel", "/painel/conta", "/gestao", "/gestao/jogadores", "/nao-existe"])(
    "%s: noindex, nofollow e sem canonical",
    (p) => {
      applySeo("/privacidade");
      applySeo(p);
      expect(robots()).toBe("noindex, nofollow");
      expect(q('link[rel="canonical"]')).toBeNull();
    },
  );
  it("voltar de uma área privada para uma pública restaura index e não duplica as tags", () => {
    applySeo("/login");
    applySeo("/recrutamento");
    expect(robots()).toBe("index, follow");
    expect(document.head.querySelectorAll('meta[name="robots"]')).toHaveLength(1);
    expect(document.head.querySelectorAll('link[rel="canonical"]')).toHaveLength(1);
  });
});
