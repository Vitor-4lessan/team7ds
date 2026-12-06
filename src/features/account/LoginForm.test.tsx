import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { err, makeMe, mockApi, renderWithProviders } from "@/test/utils";
import { LoginForm } from "./LoginForm";
import { safeFrom } from "./formUtils";

vi.mock("@shared/kdf", async (orig) => ({
  ...(await orig<typeof import("@shared/kdf")>()),
  deriveKey: vi.fn(async () => "k".repeat(43)),
}));

function setup(from: string | null = null) {
  renderWithProviders(
    <Routes>
      <Route path="/login" element={<LoginForm from={from} registerOpen />} />
      <Route path="/painel" element={<p>PAINEL</p>} />
      <Route path="/gestao" element={<p>GESTAO</p>} />
    </Routes>,
    { route: "/login" },
  );
}

describe("LoginForm", () => {
  it('só pede UID e senha: sem "Lembrar acesso", sem "Esqueci a senha", sem login por nick', () => {
    setup();
    expect(screen.getByLabelText("UID do Blood Strike (obrigatório)")).toBeVisible();
    expect(screen.getByLabelText("Senha (obrigatório)")).toBeVisible();
    expect(screen.queryByText(/lembrar/i)).toBeNull();
    expect(screen.queryByText(/esqueci/i)).toBeNull();
    expect(screen.queryByLabelText(/nick/i)).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("credenciais erradas: mensagem clara e os campos continuam", async () => {
    mockApi({ "POST /auth/login": err(401, "INVALID_CREDENTIALS", "x") });
    setup();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/UID do Blood Strike/), "10000001");
    await user.type(screen.getByLabelText(/^Senha/), "senha errada 1");
    await user.click(screen.getByRole("button", { name: "ENTRAR" }));
    expect(await screen.findByText("UID ou senha incorretos.")).toBeVisible();
    expect(screen.getByLabelText(/UID do Blood Strike/)).toHaveValue("10000001");
  });

  it("sucesso: manda UID e chave (nunca a senha), busca a sessão e vai ao painel", async () => {
    const { calls } = mockApi({ "POST /auth/login": { body: { ok: true } }, "GET /me": { body: makeMe() } });
    setup();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/UID do Blood Strike/), "10000001");
    await user.type(screen.getByLabelText(/^Senha/), "frase segura 123");
    await user.click(screen.getByRole("button", { name: "ENTRAR" }));
    expect(await screen.findByText("PAINEL")).toBeVisible();
    expect(calls[0]).toMatchObject({
      method: "POST",
      url: "/api/auth/login",
      body: { uid: "10000001", key: "k".repeat(43) },
    });
    expect(JSON.stringify(calls[0]!.body)).not.toContain("frase segura");
  });

  it("volta ao endereço de origem quando ele é interno e seguro", async () => {
    mockApi({ "POST /auth/login": { body: { ok: true } }, "GET /me": { body: makeMe() } });
    setup("/gestao");
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/UID do Blood Strike/), "10000001");
    await user.type(screen.getByLabelText(/^Senha/), "frase segura 123");
    await user.click(screen.getByRole("button", { name: "ENTRAR" }));
    await waitFor(() => expect(screen.getByText("GESTAO")).toBeVisible());
  });

  it("safeFrom recusa endereços externos ou que voltam ao login", () => {
    expect(safeFrom("/gestao/inscricoes?filtro=ALL")).toBe("/gestao/inscricoes?filtro=ALL");
    for (const bad of [
      "//evil.com",
      "https://evil.com",
      "/login",
      "javascript:alert(1)",
      "/\\evil",
      null,
      "",
      "/" + "a".repeat(300),
    ])
      expect(safeFrom(bad)).toBeNull();
  });
});
