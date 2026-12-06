import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router";
import { describe, expect, it } from "vitest";
import type { PermissionName } from "@shared/constants";
import type { StaffPlayerDetail } from "@shared/api-types";
import { makeDetail, makeMe, mockApi, renderWithProviders, setMedia } from "@/test/utils";
import ApplicationDetailPage from "./ApplicationDetail";

// Permissões de Administrador concedidas pelo Fundador (começam todas desligadas; aqui, só as que a tela usa).
const ADMIN: PermissionName[] = [
  "viewApplications",
  "decideApplications",
  "registerEvaluationResults",
  "authorizeRetakes",
  "viewEvaluations",
];
const MOD: PermissionName[] = [
  ...ADMIN,
  "manageMemberFlags",
  "viewMembers",
  "toggleRecruitment",
  "manageRecruitmentSlots",
  "viewSheetStatus",
];
const attempt = (over: object) => ({
  id: 9,
  number: 1,
  platform: "DISCORD",
  state: "ASSIGNED",
  slot: { id: 1, name: "Vaga 1" },
  queuedAt: null,
  assignedAt: null,
  joinedMarkedAt: null,
  resultAt: null,
  resultBy: null,
  ...over,
});

function show(detail: StaffPlayerDetail, perms: PermissionName[], extra: Record<string, unknown> = {}) {
  setMedia((q) => q.includes("min-width")); // tela larga: ações no próprio bloco
  const api = mockApi({
    "GET /me": { body: makeMe({ role: "ADMIN", memberStatus: "ACTIVE", permissions: perms }) },
    "GET /staff/players/5": { body: detail },
    ...extra,
  });
  renderWithProviders(
    <Routes>
      <Route path="/gestao/inscricoes/:id" element={<ApplicationDetailPage />} />
    </Routes>,
    { route: "/gestao/inscricoes/5" },
  );
  return api;
}
const actions = async () => within(await screen.findByRole("region", { name: "Ações" }));

describe("Detalhe da inscrição", () => {
  it('campos ocultos aparecem como "Oculto" (nunca vazios), com o resto visível', async () => {
    show(
      makeDetail({
        name: null,
        age: null,
        discordDisplay: null,
        discordUsername: null,
        hiddenFields: ["name", "age", "discord"],
      }),
      ADMIN,
    );
    await screen.findByRole("heading", { level: 1, name: "Zeca" });
    expect(screen.getAllByText("Oculto")).toHaveLength(3);
    expect(screen.getByText("(11) 91234-5678", { exact: false })).toBeVisible();
    expect(screen.getAllByText("7DS-C0005").length).toBeGreaterThan(0);
  });

  it("cadastro pendente: Aprovar e Reprovar; Aprovar mostra o aviso fixo e a nota interna opcional", async () => {
    const { calls } = show(makeDetail(), ADMIN, { "POST /staff/players/5/application": { body: { ok: true } } });
    const user = userEvent.setup();
    await user.click(
      await within(await screen.findByRole("region", { name: "Ações" })).findByRole("button", { name: "Aprovar" }),
    );
    expect(screen.getByText("Isto libera a avaliação; não aprova o teste.")).toBeVisible();
    await user.type(screen.getByLabelText("Nota interna (opcional)"), "dados conferidos");
    await user.click(screen.getByRole("button", { name: "Aprovar cadastro" }));
    await waitFor(() =>
      expect(calls.find((c) => c.url === "/api/staff/players/5/application")?.body).toEqual({
        decision: "APPROVE",
        note: "dados conferidos",
      }),
    );
    expect((await actions()).getByRole("button", { name: "Reprovar" })).toBeVisible();
  });

  it('reprovado: só Reabrir; aprovado sem pendência: "Nenhuma ação disponível neste momento."', async () => {
    show(makeDetail({ applicationStatus: "REJECTED" }), ADMIN);
    const acts = await actions();
    expect(await acts.findByRole("button", { name: "Reabrir" })).toBeVisible();
    expect(acts.queryByRole("button", { name: "Aprovar" })).toBeNull();
  });

  it("aprovado sem tentativa nem integração: nenhuma ação", async () => {
    show(makeDetail({ applicationStatus: "APPROVED" }), ADMIN);
    expect(await screen.findByText("Nenhuma ação disponível neste momento.")).toBeVisible();
  });

  it("tentativa em andamento: registrar resultado (Aprovado, Reprovado, Ausente) só com a permissão", async () => {
    show(makeDetail({ applicationStatus: "APPROVED", attempts: [attempt({}) as never] }), ADMIN);
    const group = await screen.findByRole("group", { name: "Registrar resultado" });
    expect(
      within(group)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Aprovado", "Reprovado", "Ausente"]);
  });

  it("sem registerResult, o botão de resultado nem existe", async () => {
    show(makeDetail({ applicationStatus: "APPROVED", attempts: [attempt({}) as never] }), ["decideApplications"]);
    await screen.findByText("Nenhuma ação disponível neste momento.");
    expect(screen.queryByRole("group", { name: "Registrar resultado" })).toBeNull();
  });

  it("nova tentativa só depois de reprovado/ausente, sem tentativa ativa e sem ser membro", async () => {
    show(makeDetail({ applicationStatus: "APPROVED", attempts: [attempt({ state: "ABSENT" }) as never] }), ADMIN);
    expect(await (await actions()).findByRole("button", { name: "Autorizar nova tentativa" })).toBeVisible();
  });

  it("confirmar integração: só com a permissão manageMemberFlags e só com integração pendente", async () => {
    show(makeDetail({ applicationStatus: "APPROVED", memberStatus: "ACTIVE", integrationStatus: "PENDING" }), MOD);
    expect(await (await actions()).findByRole("button", { name: "Confirmar integração" })).toBeVisible();
  });

  it("a linha do tempo da equipe mostra ator, frase e a nota interna", async () => {
    show(
      makeDetail({
        events: [
          {
            id: 1,
            at: "2026-11-03T15:30:00.000Z",
            type: "APPLICATION_APPROVED",
            scope: "APPLICATION",
            actor: { id: 2, code: "7DS-C0002", nick: "Admin" },
            subjectCode: "7DS-C0005",
            detail: null,
            note: "dados conferidos",
          },
        ],
      }),
      ADMIN,
    );
    expect(await screen.findByText("7DS-C0002 · Admin")).toBeVisible();
    expect(screen.getByText("Cadastro aprovado.")).toBeVisible();
    expect(screen.getByText("Nota interna")).toBeVisible();
    expect(screen.getByText("dados conferidos")).toBeVisible();
  });

  it('registro inexistente: "Não encontramos este registro."', async () => {
    setMedia(() => false);
    mockApi({
      "GET /me": { body: makeMe({ permissions: ADMIN }) },
      "GET /staff/players/5": { status: 404, body: { error: { code: "NOT_FOUND", message: "x", requestId: "r" } } },
    });
    renderWithProviders(
      <Routes>
        <Route path="/gestao/inscricoes/:id" element={<ApplicationDetailPage />} />
      </Routes>,
      { route: "/gestao/inscricoes/5" },
    );
    expect(await screen.findByText("Não encontramos este registro.")).toBeVisible();
  });
});
