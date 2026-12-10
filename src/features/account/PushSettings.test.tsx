import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "@/test/utils";
import { PushSettings } from "./PushSettings";

describe("PushSettings", () => {
  it("navegador sem suporte: explica em vez de mostrar um botão que não funciona", () => {
    // o ambiente de teste (jsdom) não tem service worker nem PushManager
    renderWithProviders(<PushSettings />);
    expect(screen.getByRole("heading", { name: "Notificações no aparelho" })).toBeVisible();
    expect(screen.getByText("Este navegador não oferece notificações")).toBeVisible();
    expect(screen.queryByRole("button", { name: /Ativar/ })).toBeNull();
  });

  it("promete texto genérico: nada pessoal na notificação", () => {
    renderWithProviders(<PushSettings />);
    expect(screen.getByText(/só diz que há um aviso novo/)).toBeVisible();
  });
});
