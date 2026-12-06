import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErrorBoundary } from "./ErrorBoundary";

function Boom({ message }: { message: string }): never {
  throw new Error(message);
}

function Harness({ message }: { message: string }) {
  const [key, setKey] = useState("a");
  return (
    <>
      <button onClick={() => setKey("b")}>navegar</button>
      <ErrorBoundary resetKey={key}>{key === "a" ? <Boom message={message} /> : <p>tela ok</p>}</ErrorBoundary>
    </>
  );
}

describe("ErrorBoundary", () => {
  beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));
  afterEach(() => vi.restoreAllMocks());

  it("erro inesperado: mostra a tela de erro sem vazar a mensagem e sai ao navegar", async () => {
    render(
      <MemoryRouter>
        <Harness message="SELECT * FROM players segredo" />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Algo deu errado" })).toHaveFocus();
    expect(document.body.textContent).not.toMatch(/SELECT|segredo/);
    expect(screen.getByRole("button", { name: "Recarregar a página" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Ir para o início" })).toHaveAttribute("href", "/");
    await userEvent.click(screen.getByRole("button", { name: "navegar" }));
    expect(screen.getByText("tela ok")).toBeVisible();
  });

  it("falha ao baixar um pedaço do site: orienta a recarregar por versão nova", () => {
    render(
      <MemoryRouter>
        <Harness message="Failed to fetch dynamically imported module: https://x/assets/Apply-abc.js" />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "O site foi atualizado" })).toBeVisible();
    expect(screen.getByText(/versão nova do site/)).toBeVisible();
  });

  it("o log guarda só o tipo do erro", () => {
    render(
      <MemoryRouter>
        <Harness message="dado sensível" />
      </MemoryRouter>,
    );
    // (o React também registra o erro no console em desenvolvimento; aqui só conta o log do nosso código)
    const ours = (console.error as unknown as { mock: { calls: unknown[][] } }).mock.calls
      .map((c) => c.map(String).join(" "))
      .filter((l) => l.includes("render-error"));
    expect(ours).toHaveLength(1);
    expect(ours[0]).toContain('"type":"Error"');
    expect(ours[0]).not.toContain("dado sensível");
  });
});
