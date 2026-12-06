import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Footer } from "@/components/layout/Footer";
import { FOUNDER } from "@/content/clan";
import { LEGAL_UPDATED, PRIVACY, TERMS } from "@/content/legal";
import { renderWithProviders } from "@/test/utils";
import ContactPage from "./Contact";
import PrivacyPage from "./Privacy";
import TermsPage from "./Terms";

describe("páginas institucionais", () => {
  it.each([
    ["Privacidade", <PrivacyPage key="p" />, PRIVACY.title],
    ["Termos", <TermsPage key="t" />, TERMS.title],
  ])("%s: um h1, sumário com uma âncora por seção e data de atualização", (_n, ui, title) => {
    renderWithProviders(ui);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1, name: title })).toBeVisible();
    const doc = title === PRIVACY.title ? PRIVACY : TERMS;
    const toc = within(screen.getByRole("navigation", { name: "Neste documento" }));
    expect(toc.getAllByRole("link")).toHaveLength(doc.sections.length);
    for (const s of doc.sections) {
      expect(toc.getByRole("link", { name: new RegExp(s.title) })).toHaveAttribute("href", `#${s.id}`);
      expect(document.getElementById(s.id)).not.toBeNull();
    }
    expect(document.querySelector(`time[datetime="${LEGAL_UPDATED}"]`)).not.toBeNull();
    expect(screen.getByRole("navigation", { name: "Outros documentos" })).toBeVisible();
  });

  it("ids de seção únicos e sem texto vazio", () => {
    for (const doc of [PRIVACY, TERMS]) {
      const ids = doc.sections.map((s) => s.id);
      expect(new Set(ids).size).toBe(ids.length);
      for (const s of doc.sections) {
        expect(s.blocks.length).toBeGreaterThan(0);
        for (const b of s.blocks) expect("p" in b ? b.p.trim() : b.ul.every((x) => x.trim())).toBeTruthy();
      }
    }
  });

  it("os textos não expõem segredos nem dados de contato internos (Discord/WhatsApp do clã, links de convite, ID do clã)", () => {
    const all = JSON.stringify([PRIVACY, TERMS]);
    expect(all).not.toMatch(/discord\.gg|discord\.com\/invite|chat\.whatsapp|wa\.me|568353/i);
  });

  it("Contato: redes do clã e Instagram do fundador, em nova aba e com rel seguro", () => {
    renderWithProviders(<ContactPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Fale com a equipe" })).toBeVisible();
    const links = screen.getAllByRole("link").filter((l) => l.getAttribute("href")?.startsWith("https://"));
    expect(links.map((l) => l.getAttribute("href"))).toEqual([
      "https://tiktok.com/@team_7.d.s/",
      "https://instagram.com/team_7.d.s/",
      FOUNDER.href,
    ]);
    expect(screen.getByRole("heading", { level: 2, name: "FUNDADOR E DESENVOLVEDOR" })).toBeVisible();
    for (const l of links) {
      expect(l).toHaveAttribute("target", "_blank");
      expect(l).toHaveAttribute("rel", expect.stringContaining("noopener"));
    }
    expect(screen.getByRole("link", { name: "Política de Privacidade" })).toHaveAttribute("href", "/privacidade");
  });

  it("rodapé: links para Privacidade, Termos e Contato", () => {
    renderWithProviders(<Footer />);
    const nav = within(screen.getByRole("navigation", { name: "Documentos do site" }));
    expect(nav.getByRole("link", { name: "Privacidade" })).toHaveAttribute("href", "/privacidade");
    expect(nav.getByRole("link", { name: "Termos de uso" })).toHaveAttribute("href", "/termos");
    expect(nav.getByRole("link", { name: "Contato" })).toHaveAttribute("href", "/contato");
  });
});
