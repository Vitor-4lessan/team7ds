import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/errors";
import { setMedia } from "@/test/utils";
import { DataTable, type Column } from "./DataTable";

interface Row {
  id: number;
  nick: string;
  status: string;
}
const COLUMNS: Column<Row>[] = [
  { key: "nick", header: "Nick", cell: (r) => r.nick, primary: true },
  { key: "status", header: "Situação", cell: (r) => r.status },
];
const ROWS: Row[] = [
  { id: 1, nick: "Ana", status: "Ativo" },
  { id: 2, nick: "Beto", status: "Inativo" },
];

const wide = () => setMedia((q) => q.includes("min-width: 900px"));
const narrow = () => setMedia(() => false);

function table(props: Partial<Parameters<typeof DataTable<Row>>[0]> = {}) {
  const ui = (p: typeof props) => (
    <MemoryRouter>
      <DataTable<Row> caption="Membros" columns={COLUMNS} rows={ROWS} getKey={(r) => r.id} {...p} />
    </MemoryRouter>
  );
  const r = render(ui(props));
  return { ...r, again: (p: typeof props) => r.rerender(ui(p)) };
}

describe("DataTable", () => {
  it("tela larga: tabela com legenda, cabeçalhos com escopo e uma linha por registro", () => {
    wide();
    table();
    const t = screen.getByRole("table", { name: "Membros" });
    expect(
      within(t)
        .getAllByRole("columnheader")
        .map((h) => h.textContent),
    ).toEqual(["Nick", "Situação"]);
    for (const h of within(t).getAllByRole("columnheader")) expect(h).toHaveAttribute("scope", "col");
    expect(within(t).getAllByRole("row")).toHaveLength(1 + ROWS.length); // cabeçalho + linhas
    expect(within(t).getByText("Beto")).toBeVisible();
    expect(screen.queryByRole("list", { name: "Membros" })).toBeNull();
  });

  it("tabela larga rola dentro de uma região com nome e foco de teclado (não empurra a página)", () => {
    wide();
    table();
    const region = screen.getByRole("region", { name: "Membros" });
    expect(region).toHaveAttribute("tabindex", "0");
    expect(region).toHaveClass("t7-table-scroll");
    expect(within(region).getByRole("table")).toBeInTheDocument();
  });

  it("celular: vira lista de cartões com o mesmo conteúdo (rótulo + valor de cada coluna)", () => {
    narrow();
    table();
    const list = screen.getByRole("list", { name: "Membros" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(screen.queryByRole("table")).toBeNull();
    expect(within(list).getAllByText("Situação")).toHaveLength(2);
    expect(within(list).getByText("Inativo")).toBeVisible();
  });

  it("a coluna principal vira link quando há rowHref (nas duas telas); as demais não", () => {
    for (const mode of [wide, narrow]) {
      mode();
      const { unmount } = table({ rowHref: (r) => `/gestao/membros/${r.id}` });
      expect(screen.getByRole("link", { name: "Ana" })).toHaveAttribute("href", "/gestao/membros/1");
      expect(screen.getByRole("link", { name: "Beto" })).toHaveAttribute("href", "/gestao/membros/2");
      expect(screen.queryByRole("link", { name: "Ativo" })).toBeNull();
      unmount();
    }
  });

  it("sem rowHref não há links; sem coluna marcada como principal, a primeira é a principal", () => {
    wide();
    table({ columns: COLUMNS.map((c) => ({ ...c, primary: undefined })), rowHref: (r) => `/x/${r.id}` });
    expect(screen.getAllByRole("link").map((a) => a.textContent)).toEqual(["Ana", "Beto"]);
  });

  it("carregando: mostra esqueleto anunciado, sem tabela", () => {
    wide();
    table({ loading: true });
    expect(screen.getByRole("status")).toHaveAttribute("aria-busy", "true");
    expect(screen.getByText("Carregando a lista…")).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("erro sem dados: alerta com mensagem e 'Tentar de novo' chama onRetry", () => {
    wide();
    const onRetry = vi.fn();
    table({ rows: [], error: new ApiError({ status: 403, code: "FORBIDDEN", message: "Sem permissão." }), onRetry });
    expect(screen.getByRole("alert")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /tentar de novo/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("erro com dados já carregados: continua mostrando a lista (não troca por alerta)", () => {
    wide();
    table({ error: new Error("falha ao carregar mais") });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("Ana")).toBeVisible();
  });

  it("vazio: texto padrão ou o conteúdo informado", () => {
    wide();
    const a = table({ rows: [] });
    expect(screen.getByText("Nenhum registro encontrado.")).toBeVisible();
    a.unmount();
    table({ rows: [], empty: <p>Ninguém na divisão.</p> });
    expect(screen.getByText("Ninguém na divisão.")).toBeVisible();
  });

  it("anuncia a quantidade (singular e plural) e marca o fim da lista", () => {
    wide();
    const a = table();
    expect(screen.getByText("2 itens carregados.")).toBeInTheDocument();
    expect(screen.getByText("Fim da lista")).toBeVisible();
    expect(screen.queryByRole("button", { name: /carregar mais/i })).toBeNull();
    a.unmount();
    table({ rows: [ROWS[0]!] });
    expect(screen.getByText("1 item carregado.")).toBeInTheDocument();
  });

  it("'Carregar mais' só aparece com hasMore, chama onLoadMore e leva o foco ao primeiro item novo", () => {
    wide();
    const onLoadMore = vi.fn();
    const t = table({ hasMore: true, onLoadMore });
    expect(screen.queryByText("Fim da lista")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Carregar mais" }));
    expect(onLoadMore).toHaveBeenCalledTimes(1);
    t.again({ hasMore: false, onLoadMore, rows: [...ROWS, { id: 3, nick: "Caio", status: "Ativo" }] });
    expect(screen.getByText("3 itens carregados.")).toBeInTheDocument();
    // o foco vai para a linha nova (índice 2); sem rowHref a própria linha recebe o foco
    expect(document.activeElement).toBe(document.querySelector('[data-row="2"]'));
  });

  it("durante 'carregando mais' o botão fica indisponível (evita duplo clique)", () => {
    wide();
    table({ hasMore: true, loadingMore: true });
    expect(screen.getByRole("button", { name: /carregando/i })).toBeDisabled();
  });
});
