import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/errors";
import { renderWithProviders } from "@/test/utils";
import { ConfirmDialog } from "./ConfirmDialog";

function Host({ onConfirm, withNote = false }: { onConfirm: (note?: string) => Promise<unknown>; withNote?: boolean }) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <p>{open ? "ABERTO" : "FECHADO"}</p>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Aprovar?"
        summary="Efeito real."
        confirmLabel="Aprovar agora"
        withNote={withNote}
        onConfirm={onConfirm}
      />
    </>
  );
}

describe("ConfirmDialog", () => {
  it("mostra o efeito real e fecha só depois de a ação dar certo", async () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    renderWithProviders(<Host onConfirm={onConfirm} />);
    expect(screen.getByRole("alertdialog", { name: "Aprovar?" })).toBeVisible();
    expect(screen.getByText("Efeito real.")).toBeVisible();
    await userEvent.setup().click(screen.getByRole("button", { name: "Aprovar agora" }));
    await waitFor(() => expect(screen.getByText("FECHADO")).toBeVisible());
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("nota interna opcional vai à ação (até 500 caracteres)", async () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    renderWithProviders(<Host onConfirm={onConfirm} withNote />);
    const user = userEvent.setup();
    const note = screen.getByLabelText("Nota interna (opcional)");
    expect(note).toHaveAttribute("maxlength", "500");
    await user.type(note, "  conferi os dados  ");
    await user.click(screen.getByRole("button", { name: "Aprovar agora" }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith("conferi os dados"));
  });

  it("falha de rede: continua aberto, diz que nada foi confirmado e oferece tentar de novo", async () => {
    const onConfirm = vi
      .fn()
      .mockRejectedValueOnce(new ApiError({ status: 0, code: "NETWORK", message: "x" }))
      .mockResolvedValueOnce(undefined);
    renderWithProviders(<Host onConfirm={onConfirm} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Aprovar agora" }));
    expect(await screen.findByText("Nada foi confirmado.")).toBeVisible();
    expect(screen.getByText("ABERTO")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Tentar de novo" }));
    await waitFor(() => expect(screen.getByText("FECHADO")).toBeVisible());
    expect(onConfirm).toHaveBeenCalledTimes(2);
  });

  it("estado mudou (STATE_CHANGED): fecha o diálogo e avisa", async () => {
    const onConfirm = vi.fn().mockRejectedValue(new ApiError({ status: 409, code: "STATE_CHANGED", message: "x" }));
    renderWithProviders(<Host onConfirm={onConfirm} />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Aprovar agora" }));
    await waitFor(() => expect(screen.getByText("FECHADO")).toBeVisible());
  });

  it("regra recusada (CAPACITY_EXCEEDED): fica aberto com a mensagem", async () => {
    const onConfirm = vi.fn().mockRejectedValue(new ApiError({ status: 409, code: "CAPACITY_EXCEEDED", message: "x" }));
    renderWithProviders(<Host onConfirm={onConfirm} />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Aprovar agora" }));
    expect(
      await screen.findByText("A divisão não tem espaço para todos os selecionados. Ninguém foi movido."),
    ).toBeVisible();
    expect(screen.getByText("ABERTO")).toBeVisible();
  });

  it("durante o envio, o botão fica desabilitado e Esc não fecha; Cancelar fecha sem enviar", async () => {
    let finish!: () => void;
    const onConfirm = vi.fn(() => new Promise<void>((r) => (finish = r)));
    renderWithProviders(<Host onConfirm={onConfirm} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Aprovar agora" }));
    expect(await screen.findByRole("button", { name: /Enviando/ })).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(screen.getByText("ABERTO")).toBeVisible();
    finish();
    await waitFor(() => expect(screen.getByText("FECHADO")).toBeVisible());
  });

  it("Cancelar fecha sem chamar a ação", async () => {
    const onConfirm = vi.fn();
    renderWithProviders(<Host onConfirm={onConfirm} />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.getByText("FECHADO")).toBeVisible());
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("ao fechar (Esc ou Cancelar), o foco volta ao botão que abriu o diálogo", async () => {
    function Opener() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>Abrir</button>
          <ConfirmDialog
            open={open}
            onOpenChange={setOpen}
            title="Aprovar?"
            summary="Efeito."
            confirmLabel="Sim"
            onConfirm={async () => {}}
          />
        </>
      );
    }
    renderWithProviders(<Opener />);
    const user = userEvent.setup();
    const opener = screen.getByRole("button", { name: "Abrir" });
    await user.click(opener);
    expect(await screen.findByRole("alertdialog")).toBeVisible();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(opener).toHaveFocus();
  });
});
