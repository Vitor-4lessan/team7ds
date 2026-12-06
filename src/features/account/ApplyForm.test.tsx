import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { err, mockApi, renderWithProviders } from "@/test/utils";
import { ApplyForm } from "./ApplyForm";

const KEY = "k".repeat(43);
const deriveKey = vi.hoisted(() => vi.fn(async (_p: string, _u: string) => "k".repeat(43)));
vi.mock("@shared/kdf", async (orig) => ({ ...(await orig<typeof import("@shared/kdf")>()), deriveKey }));

function setup(onClosed = vi.fn()) {
  renderWithProviders(
    <Routes>
      <Route path="/recrutamento" element={<ApplyForm onClosed={onClosed} />} />
      <Route path="/painel" element={<p>PAINEL</p>} />
    </Routes>,
    { route: "/recrutamento" },
  );
  return onClosed;
}

async function fillBase(user: ReturnType<typeof userEvent.setup>, contact: "whatsapp" | "none" = "whatsapp") {
  await user.type(screen.getByLabelText("Nome (obrigatório)"), "Maria Souza");
  await user.type(screen.getByLabelText("Idade (obrigatório)"), "20");
  await user.type(screen.getByLabelText("Nick (obrigatório)"), "MariaBR");
  await user.type(screen.getByLabelText(/UID do Blood Strike/), "10000001");
  await user.click(screen.getByRole("radio", { name: /Mobile/ }));
  if (contact === "whatsapp") {
    await user.type(screen.getByLabelText(/Número \(\+55/), "(11) 91234-5678");
    await user.type(screen.getByLabelText("Nome no WhatsApp"), "Maria");
  }
  await user.type(screen.getByLabelText("Senha (obrigatório)"), "frase segura 123");
  await user.type(screen.getByLabelText("Confirmar senha (obrigatório)"), "frase segura 123");
}

describe("ApplyForm", () => {
  beforeEach(() => deriveKey.mockClear());

  it("mostra os dois blocos de contato e não tem seletor de plataforma de comunicação", () => {
    setup();
    expect(screen.queryByText(/plataforma de comunicação/i)).toBeNull();
    const zap = screen.getByRole("group", { name: "WhatsApp" });
    const dis = screen.getByRole("group", { name: "Discord" });
    expect(within(zap).getByLabelText(/Número/)).toBeVisible();
    expect(within(dis).getByLabelText(/Usuário/)).toBeVisible();
    expect(screen.getByText("Preencha pelo menos um dos dois.")).toBeVisible();
    expect(screen.getByLabelText(/UID do Blood Strike \(8 a 12 dígitos\)/)).toHaveAttribute("inputmode", "numeric");
    expect(screen.getByText("Mínimo de 8 caracteres, com pelo menos uma letra e um número.")).toBeVisible();
    expect(screen.queryByText(/lembrar/i)).toBeNull();
  });

  it("o campo isca é invisível para leitores de tela e fora da tabulação", () => {
    setup();
    const honey = document.querySelector<HTMLInputElement>('input[name="website"]')!;
    expect(honey.tabIndex).toBe(-1);
    expect(honey.closest("[aria-hidden='true']")).not.toBeNull();
  });

  it("sem nenhum contato: erro de seção e nada é enviado", async () => {
    const { fn } = mockApi({});
    setup();
    const user = userEvent.setup();
    await fillBase(user, "none");
    await user.click(screen.getByRole("button", { name: "ENVIAR RECRUTAMENTO" }));
    expect(await screen.findAllByText("Preencha pelo menos um dos dois meios de contato.")).not.toHaveLength(0);
    expect(fn).not.toHaveBeenCalled();
    expect(deriveKey).not.toHaveBeenCalled();
  });

  it("bloco parcial vira erro nos campos que faltam", async () => {
    mockApi({});
    setup();
    const user = userEvent.setup();
    await fillBase(user, "none");
    await user.type(screen.getByLabelText(/Número \(\+55/), "11912345678");
    await user.click(screen.getByRole("button", { name: "ENVIAR RECRUTAMENTO" }));
    expect(await screen.findByText("Informe o nome do WhatsApp.")).toBeVisible();
  });

  it("envia só o bloco preenchido, deriva a plataforma, nunca manda a senha e leva ao painel", async () => {
    const { calls } = mockApi({ "POST /applications": { status: 201, body: { code: "7DS-C0001" } } });
    setup();
    const user = userEvent.setup();
    await fillBase(user);
    await user.click(screen.getByRole("button", { name: "ENVIAR RECRUTAMENTO" }));
    expect(await screen.findByText("PAINEL")).toBeVisible();
    expect(deriveKey).toHaveBeenCalledWith("frase segura 123", "10000001");
    const body = calls[0]!.body as Record<string, unknown>;
    expect(calls[0]).toMatchObject({ method: "POST", url: "/api/applications" });
    expect(body).toMatchObject({
      commPlatform: "WHATSAPP",
      whatsappName: "Maria",
      whatsappNumber: "11912345678",
      uid: "10000001",
      nick: "MariaBR",
      age: 20,
      gamePlatform: "MOBILE",
      key: KEY,
      website: "",
    });
    expect(
      "discordDisplay" in body || "discordUsername" in body || "password" in body || "passwordConfirm" in body,
    ).toBe(false);
    expect(JSON.stringify(body)).not.toContain("frase segura");
  });

  it("falha de rede: mantém os campos e diz que a inscrição ainda não foi confirmada", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("x")));
    setup();
    const user = userEvent.setup();
    await fillBase(user);
    await user.click(screen.getByRole("button", { name: "ENVIAR RECRUTAMENTO" }));
    expect(await screen.findByText("Sua inscrição ainda não foi confirmada. Tente de novo.")).toBeVisible();
    expect(screen.getByLabelText("Nome (obrigatório)")).toHaveValue("Maria Souza");
    expect(screen.getByRole("button", { name: "ENVIAR RECRUTAMENTO" })).toBeEnabled();
  });

  it("recrutamento fechado durante o envio avisa a página", async () => {
    mockApi({ "POST /applications": err(409, "RECRUITMENT_CLOSED", "fechado") });
    const onClosed = setup();
    const user = userEvent.setup();
    await fillBase(user);
    await user.click(screen.getByRole("button", { name: "ENVIAR RECRUTAMENTO" }));
    await waitFor(() => expect(onClosed).toHaveBeenCalled());
  });
});
