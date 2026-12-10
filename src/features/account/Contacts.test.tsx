import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { err, makeMe, mockApi, renderWithProviders } from "@/test/utils";
import { Contacts } from "./Contacts";

vi.mock("@shared/kdf", async (orig) => ({
  ...(await orig<typeof import("@shared/kdf")>()),
  deriveKey: vi.fn(async () => "k".repeat(43)),
}));

const member = makeMe({ memberStatus: "ACTIVE" });

describe("Contacts", () => {
  it("mostra o que está informado e o que falta", () => {
    renderWithProviders(<Contacts me={member} />);
    expect(screen.getByText("Maria Zap (11912345678)")).toBeVisible();
    expect(screen.getByText("Não informado")).toBeVisible();
    expect(screen.getByRole("button", { name: "Adicionar Discord" })).toBeVisible();
  });

  it("quem ainda não é membro não pode adicionar: só vê o aviso", () => {
    renderWithProviders(<Contacts me={makeMe({ memberStatus: "NOT_MEMBER" })} />);
    expect(screen.queryByRole("button", { name: /Adicionar/ })).toBeNull();
    expect(screen.getByText(/Quando você for aprovado/)).toBeVisible();
  });

  it("exige os dois campos e a senha; envia a chave derivada, nunca a senha", async () => {
    const { calls } = mockApi({ "POST /me/contact": { ok: true } });
    renderWithProviders(<Contacts me={member} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Adicionar Discord" }));
    await user.click(screen.getByRole("button", { name: "Salvar Discord" }));
    expect(screen.getByText("Preencha os dois campos e a sua senha.")).toBeVisible();
    await user.type(screen.getByLabelText("Nome de exibição do Discord"), "Maria");
    await user.type(screen.getByLabelText("Usuário do Discord"), "maria_99");
    await user.type(screen.getByLabelText("Sua senha"), "uma frase longa e segura 123");
    await user.click(screen.getByRole("button", { name: "Salvar Discord" }));
    await waitFor(() => expect(calls.length).toBeGreaterThan(0));
    const body = JSON.stringify(calls.find((c) => c.url.endsWith("/me/contact"))?.body);
    expect(body).toContain("maria_99");
    expect(body).not.toContain("uma frase longa");
  });

  it("erro do servidor aparece e o formulário continua", async () => {
    mockApi({ "POST /me/contact": err(401, "INVALID_CREDENTIALS", "Senha incorreta.") });
    renderWithProviders(<Contacts me={member} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Adicionar Discord" }));
    await user.type(screen.getByLabelText("Nome de exibição do Discord"), "Maria");
    await user.type(screen.getByLabelText("Usuário do Discord"), "maria_99");
    await user.type(screen.getByLabelText("Sua senha"), "errada errada errada");
    await user.click(screen.getByRole("button", { name: "Salvar Discord" }));
    expect(await screen.findByText("Senha incorreta.")).toBeVisible();
    expect(screen.getByLabelText("Usuário do Discord")).toHaveValue("maria_99");
  });
});
