import { fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Footer } from "@/components/layout/Footer";
import { err, makeMe, mockApi, renderWithProviders } from "@/test/utils";
import HomePage from "./Home";

const open = { recruitmentOpen: true };
const page = () =>
  renderWithProviders(
    <>
      <HomePage />
      <Footer />
    </>,
  );

describe("Home", () => {
  it("recrutamento aberto: ENTRE AGORA imediatamente à esquerda de VER REGRAS (D09)", async () => {
    mockApi({ "GET /me": err(401, "UNAUTHENTICATED"), "GET /public/status": open });
    page();
    const enter = await screen.findByRole("link", { name: "ENTRE AGORA" });
    const rules = screen.getByRole("link", { name: "VER REGRAS" });
    expect(enter).toHaveAttribute("href", "/recrutamento");
    expect(rules).toHaveAttribute("href", "#regras"); // rola até a seção da própria página (sem rota /regras)
    expect(enter.compareDocumentPosition(rules) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(enter.parentElement).toBe(rules.parentElement);
    expect(rules.previousElementSibling).toBe(enter);
    expect(screen.queryByRole("link", { name: /^ENTRAR$/ })).toBeNull();
  });

  it("recrutamento fechado: aviso no lugar do botão (sem link para cadastro)", async () => {
    mockApi({ "GET /me": err(401, "UNAUTHENTICATED"), "GET /public/status": { ...open, recruitmentOpen: false } });
    page();
    expect(await screen.findByText("Recrutamento fechado no momento.")).toBeVisible();
    expect(screen.queryByRole("link", { name: "ENTRE AGORA" })).toBeNull();
    expect(screen.queryByRole("link", { name: "QUERO ENTRAR →" })).toBeNull();
    expect(screen.getByRole("link", { name: "VER REGRAS" })).toBeVisible();
  });

  it('API de status fora do ar: aviso neutro e "Tentar de novo" (nunca presume aberto)', async () => {
    mockApi({ "GET /me": err(401, "UNAUTHENTICATED"), "GET /public/status": err(500, "INTERNAL_ERROR") });
    page();
    expect(await screen.findByText("Não foi possível verificar o recrutamento agora.")).toBeVisible();
    expect(screen.getByRole("button", { name: /Tentar de novo/ })).toBeVisible();
    expect(screen.queryByRole("link", { name: "ENTRE AGORA" })).toBeNull();
    expect(screen.getByText("○ INDISPONÍVEL")).toBeVisible();
  });

  it("com sessão: MEU PROCESSO no lugar de ENTRE AGORA", async () => {
    mockApi({ "GET /me": { body: makeMe() }, "GET /public/status": open });
    page();
    expect(await screen.findByRole("link", { name: "MEU PROCESSO" })).toHaveAttribute("href", "/painel");
    expect(screen.queryByRole("link", { name: "ENTRE AGORA" })).toBeNull();
  });

  it("nunca mostra Discord nem WhatsApp: nem no rodapé, nem nas redes", async () => {
    mockApi({ "GET /me": err(401, "UNAUTHENTICATED"), "GET /public/status": open });
    const { container } = page();
    await screen.findByRole("link", { name: "ENTRE AGORA" });
    const links = [...container.querySelectorAll("a")];
    for (const a of links) expect(`${a.href} ${a.textContent}`).not.toMatch(/discord|whatsapp/i);
    const footer = screen.getByRole("contentinfo");
    expect(within(footer).queryByText(/discord|whatsapp/i)).toBeNull();
    const social = within(screen.getByRole("region", { name: "REDES SOCIAIS" })).getAllByRole("link");
    expect(social.map((a) => a.getAttribute("href"))).toEqual([
      "https://tiktok.com/@team_7.d.s/",
      "https://instagram.com/team_7.d.s/",
    ]);
    const footerLinks = within(footer).getAllByRole("link");
    const external = footerLinks.filter((a) => /^https?:/.test(a.getAttribute("href") ?? ""));
    // os únicos links internos do rodapé são os documentos do site (Privacidade, Termos, Contato)
    expect(footerLinks.filter((a) => !external.includes(a)).map((a) => a.getAttribute("href"))).toEqual([
      "/privacidade",
      "/termos",
      "/contato",
    ]);
    for (const a of [...social, ...external]) {
      expect(a).toHaveAttribute("target", "_blank");
      expect(a).toHaveAttribute("rel", "noopener noreferrer");
    }
  });

  it("mostra as 10 regras, a identidade oficial e as quatro etapas, sem prazos", async () => {
    mockApi({ "GET /me": err(401, "UNAUTHENTICATED"), "GET /public/status": open });
    renderWithProviders(<HomePage />);
    expect(await screen.findByText("Ordem no Caos — Não somos caóticos, somos precisos.")).toBeVisible();
    expect(screen.getAllByRole("article")).toHaveLength(10);
    expect(screen.getByText(/ID do clã 568353/)).toBeVisible();
    expect(screen.getByText("Enviar o cadastro não garante aprovação.")).toBeVisible();
    for (const t of ["Cadastro", "Análise da equipe", "Teste de avaliação", "Integração"])
      expect(screen.getByRole("heading", { name: t })).toBeVisible();
    expect(document.body.textContent).not.toMatch(/\b\d+\s*(dias|horas)\b/i);
    expect(document.querySelectorAll("img").length).toBe(0);
  });

  it("as regras ficam na própria página: nenhum link para /regras e o texto integral de cada regra", async () => {
    mockApi({ "GET /me": err(401, "UNAUTHENTICATED"), "GET /public/status": open });
    const { container } = page();
    await screen.findByRole("link", { name: "ENTRE AGORA" });
    expect(container.querySelector('a[href="/regras"]')).toBeNull();
    expect(
      screen.getByText("Trate todos os membros com educação, independentemente de nível ou habilidade."),
    ).toBeVisible();
    expect(screen.getByText(/Participe das atividades\. Membros ausentes por muito tempo/)).toBeVisible();
    expect(screen.queryByRole("link", { name: /Ver todas as regras/i })).toBeNull();
  });

  it("botões entre as seções: Ver regras → Como entrar → Redes sociais descem sem trocar de rota", async () => {
    mockApi({ "GET /me": err(401, "UNAUTHENTICATED"), "GET /public/status": open });
    renderWithProviders(<HomePage />);
    const toRules = await screen.findByRole("link", { name: "VER REGRAS" });
    const toHow = screen.getByRole("link", { name: "COMO ENTRAR" });
    const toSocial = screen.getByRole("link", { name: "REDES SOCIAIS" });
    expect(toHow).toHaveAttribute("href", "#como-entrar");
    expect(toSocial).toHaveAttribute("href", "#redes");
    for (const [link, id] of [
      [toRules, "regras"],
      [toHow, "como-entrar"],
      [toSocial, "redes"],
    ] as const) {
      expect(document.getElementById(id)).not.toBeNull();
      // O clique é interceptado (preventDefault): o endereço não muda e a rolagem é animada.
      expect(fireEvent.click(link)).toBe(false);
    }
    // "QUERO ENTRAR →" só aparece depois que o status do recrutamento chega ("Verificando…" antes disso):
    // por isso o teste ESPERA o botão (findBy), em vez de supor que ele já está na tela.
    expect(await screen.findByRole("link", { name: "QUERO ENTRAR →" })).toHaveAttribute("href", "/recrutamento");
  });

  it("o título principal é um único h1 com o nome da marca", async () => {
    mockApi({ "GET /me": err(401, "UNAUTHENTICATED"), "GET /public/status": open });
    renderWithProviders(<HomePage />);
    await userEvent.setup().tab();
    const h1s = screen.getAllByRole("heading", { level: 1 });
    expect(h1s).toHaveLength(1);
    expect(h1s[0]).toHaveAccessibleName("7DS E-SPORTS");
  });
});
