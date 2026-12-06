import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { MeEvaluation, MeResponse } from "@shared/api-types";
import { makeMe, mockApi, renderWithProviders } from "@/test/utils";
import DashboardPage from "./Dashboard";

const events = { items: [], nextCursor: null };
const ev = (over: Partial<MeEvaluation>): MeEvaluation => ({
  attemptId: 1,
  number: 1,
  state: "CHOOSE_PLATFORM",
  platform: null,
  platformEnabled: null,
  queuePosition: null,
  slot: null,
  joinedMarked: false,
  ...over,
});
const show = (me: MeResponse, extra: Record<string, unknown> = {}) => {
  const api = mockApi({ "GET /me": { body: me }, "GET /me/events": { body: events }, ...extra });
  renderWithProviders(<DashboardPage />, { route: "/painel" });
  return api;
};
const card = (label: string) => screen.getByText(label).closest("div")!;

describe("Meu processo", () => {
  it("cabeçalho, próximo passo e os cinco cartões de situação independentes", async () => {
    show(makeMe({ nick: "Maria" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Maria" })).toBeVisible();
    expect(screen.getByText("7DS-C0001")).toBeVisible();
    expect(screen.getByText("Aguarde a equipe verificar seu cadastro.")).toBeVisible();
    expect(within(card("CADASTRO")).getByText("Pendente")).toBeVisible();
    expect(within(card("AVALIAÇÃO")).getByText("Sem avaliação")).toBeVisible();
    expect(within(card("MEMBRO")).getByText("Não é membro")).toBeVisible();
    expect(within(card("DIVISÃO")).getByText("Não atribuída")).toBeVisible();
    expect(within(card("INTEGRAÇÃO")).getByText("Não se aplica")).toBeVisible();
    expect(screen.getByRole("button", { name: /Atualizar/ })).toBeVisible();
    expect(screen.queryByText(/Seu teste de avaliação/)).toBeNull();
  });

  it("a confirmação do cadastro aparece depois de se cadastrar", async () => {
    mockApi({ "GET /me": { body: makeMe() }, "GET /me/events": { body: events } });
    renderWithProviders(<DashboardPage />, { route: { pathname: "/painel", state: { justApplied: true } } });
    expect(
      await screen.findByText(/Cadastro recebido com sucesso! Aguarde enquanto a equipe verifica suas informações/),
    ).toBeVisible();
  });

  it("escolher plataforma: dois botões e confirmação antes de enviar", async () => {
    const { calls } = show(makeMe({ applicationStatus: "APPROVED", evaluation: ev({}) }), {
      "POST /me/evaluation/platform": { body: { ok: true } },
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "WhatsApp" }));
    expect(screen.getByRole("alertdialog", { name: "Fazer o teste pelo WhatsApp?" })).toBeVisible();
    expect(screen.getByText("A escolha não pode ser desfeita por você.")).toBeVisible();
    expect(calls.some((c) => c.url.includes("evaluation/platform"))).toBe(false);
    await user.click(screen.getByRole("button", { name: "Confirmar escolha" }));
    await waitFor(() =>
      expect(calls.find((c) => c.url.includes("evaluation/platform"))?.body).toEqual({ platform: "WHATSAPP" }),
    );
  });

  it("na fila: posição em destaque e aviso se a plataforma estiver indisponível", async () => {
    show(
      makeMe({
        applicationStatus: "APPROVED",
        evaluation: ev({ state: "QUEUED", platform: "DISCORD", queuePosition: 4, platformEnabled: false }),
      }),
    );
    expect(await screen.findByText("Fila de Discord")).toBeVisible();
    expect(screen.getByText("4")).toBeVisible();
    expect(screen.getByText("Esta plataforma está temporariamente indisponível. Você continua na fila.")).toBeVisible();
  });

  it('convite só com vaga atribuída; "Já entrei" só no Discord', async () => {
    const slot = { name: "Vaga 2", inviteUrl: "https://discord.gg/abc" };
    const { unmount } = (() => {
      mockApi({
        "GET /me": {
          body: makeMe({
            applicationStatus: "APPROVED",
            evaluation: ev({ state: "ASSIGNED", platform: "DISCORD", slot }),
          }),
        },
        "GET /me/events": { body: events },
      });
      return renderWithProviders(<DashboardPage />);
    })();
    const link = await screen.findByRole("link", { name: /Abrir convite/ });
    expect(link).toHaveAttribute("href", "https://discord.gg/abc");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByRole("button", { name: "Já entrei" })).toBeVisible();
    unmount();

    mockApi({
      "GET /me": {
        body: makeMe({
          applicationStatus: "APPROVED",
          evaluation: ev({
            state: "ASSIGNED",
            platform: "WHATSAPP",
            slot: { name: "Vaga 1", inviteUrl: "https://chat.whatsapp.com/z" },
          }),
        }),
      },
      "GET /me/events": { body: events },
    });
    renderWithProviders(<DashboardPage />);
    expect(await screen.findByRole("link", { name: /Abrir convite/ })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Já entrei" })).toBeNull();
  });

  it("resultado: número da tentativa e próximo passo, sem motivo", async () => {
    show(
      makeMe({ applicationStatus: "APPROVED", evaluation: ev({ state: "REJECTED", platform: "DISCORD", number: 2 }) }),
    );
    expect(await screen.findByText("Tentativa #2")).toBeVisible();
    expect(
      screen.getAllByText("Para tentar de novo, a equipe precisa autorizar uma nova tentativa.").length,
    ).toBeGreaterThan(0);
    expect(screen.queryByText(/motivo/i)).toBeNull();
  });

  it("links das comunidades só com integração PENDING ou CONFIRMED e só os que vierem preenchidos", async () => {
    show(
      makeMe({
        applicationStatus: "APPROVED",
        memberStatus: "ACTIVE",
        integrationStatus: "PENDING",
        integrationLinks: { discord: "https://discord.gg/abc", whatsapp: null },
        evaluation: ev({ state: "APPROVED", platform: "DISCORD" }),
      }),
    );
    const discord = await screen.findByRole("link", { name: /Entrar no Discord/ });
    expect(discord).toHaveAttribute("href", "https://discord.gg/abc");
    expect(screen.queryByRole("link", { name: /Entrar no WhatsApp/ })).toBeNull();
    expect(screen.getByText("Aguardando confirmação da equipe")).toBeVisible();
  });

  it("candidato pendente ou reprovado não vê links", async () => {
    show(makeMe({ applicationStatus: "REJECTED", integrationStatus: "NOT_APPLICABLE", integrationLinks: null }));
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("link", { name: /Entrar no/ })).toBeNull();
    expect(screen.getByText("Seu cadastro não foi aprovado.")).toBeVisible();
  });

  it('linha do tempo: eventos novos com selo "NOVO" e avisos marcados como vistos depois de carregar', async () => {
    const { calls } = show(makeMe(), {
      "GET /me/events": {
        body: {
          items: [
            { id: 2, at: "2026-11-03T15:30:00.000Z", type: "APPLICATION_APPROVED", detail: null, unseen: true },
            { id: 1, at: "2026-11-02T12:00:00.000Z", type: "APPLICATION_RECEIVED", detail: null, unseen: false },
          ],
          nextCursor: null,
        },
      },
      "POST /me/events/seen": { body: { ok: true } },
    });
    expect(await screen.findByText("Cadastro aprovado. Próxima etapa: avaliação.")).toBeVisible();
    expect(screen.getAllByText("NOVO")).toHaveLength(1);
    expect(screen.getByText("03/11/2026 12:30")).toBeVisible();
    await waitFor(() => expect(calls.some((c) => c.url === "/api/me/events/seen" && c.method === "POST")).toBe(true));
  });

  it("linha do tempo vazia mostra a mensagem do estado vazio", async () => {
    show(makeMe());
    expect(await screen.findByText("As atualizações do seu processo aparecem nesta linha do tempo.")).toBeVisible();
  });
});
