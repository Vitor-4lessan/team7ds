import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { ADMIN_PERMISSIONS, type PermissionName } from "@shared/constants";
import { Nav } from "@/components/layout/Nav";
import { SideNav } from "@/components/layout/SideNav";
import { makeMe } from "@/test/utils";
import { can, canOpen, canSub, headerNav, sideNav } from "./permissions";

const labels = (items: Array<{ label: string }>) => items.map((i) => i.label);
const adminWith = (...p: PermissionName[]) => makeMe({ role: "ADMIN", memberStatus: "ACTIVE", permissions: p });
const founder = () =>
  makeMe({ role: "ADMIN", isFounder: true, memberStatus: "ACTIVE", permissions: [...ADMIN_PERMISSIONS, "founder"] });
const subadmin = (...p: string[]) =>
  makeMe({
    memberStatus: "ACTIVE",
    subadminOf: [{ divisionId: 3, divisionName: "3ª Divisão", permissions: p as never }],
  });

describe("can() e menus por direito (sem papel 'Moderador')", () => {
  it("can confere o nome exato da permissão", () => {
    const a = adminWith("viewApplications");
    expect(can(a, "viewApplications")).toBe(true);
    expect(can(a, "viewMembers")).toBe(false);
    expect(can(a, "view" as PermissionName)).toBe(false);
    expect(can(null, "viewApplications")).toBe(false);
    expect(can(undefined, "founder")).toBe(false);
  });

  it("canSub vale só na divisão do grant; o Fundador vale em todas", () => {
    const s = subadmin("requestMemberBan");
    expect(canSub(s, 3, "requestMemberBan")).toBe(true);
    expect(canSub(s, 4, "requestMemberBan")).toBe(false);
    expect(canSub(s, 3, "viewDivisionMembers")).toBe(false);
    expect(canSub(founder(), 99, "requestMemberBan")).toBe(true);
  });

  it("visitante: só Início e Recrutamento", () => {
    expect(labels(headerNav(null))).toEqual(["Início", "Recrutamento"]);
    expect(sideNav(null)).toEqual([]);
  });

  it("jogador comum e Administrador RECÉM-PROMOVIDO (sem nenhuma permissão): sem Gestão e sem menu lateral", () => {
    for (const me of [makeMe(), adminWith()]) {
      expect(labels(headerNav(me))).toEqual(["Início", "Meu processo", "Perfil"]);
      expect(sideNav(me)).toEqual([]);
    }
  });

  it("cada tela aparece só com o direito dela", () => {
    const g = sideNav(adminWith("viewApplications", "viewEvaluations", "viewNotifications"));
    expect(g.map((x) => x.id)).toEqual(["staff"]);
    expect(labels(g[0]!.items)).toEqual(["Notificações", "Inscrições", "Avaliações"]);
    expect(canOpen(adminWith("viewMembers"), "membros")).toBe(true);
    expect(canOpen(adminWith("viewMembers"), "permissoes")).toBe(false);
  });

  it("Subadmin vê só as telas dos seus grants (e nada de Fundador)", () => {
    const s = subadmin("viewDivisionMembers", "requestMemberBan");
    expect(labels(sideNav(s).flatMap((x) => x.items))).toEqual(["Membros", "Divisões", "Banimentos"]);
    expect(canOpen(s, "configuracoes")).toBe(false);
    expect(canOpen(subadmin(), "membros")).toBe(false); // designado sem nenhum grant: nada aparece
    expect(sideNav(subadmin())).toEqual([]);
  });

  it("Fundador: Gestão completa e as telas exclusivas Permissões e Configurações", () => {
    const g = sideNav(founder());
    expect(g.map((x) => x.id)).toEqual(["staff", "founder"]);
    expect(labels(g[1]!.items)).toEqual(["Permissões", "Configurações"]);
    expect(labels(headerNav(founder()))).toContain("Gestão");
  });

  it("itens sem permissão não são renderizados (nem escondidos): o DOM não os contém", () => {
    const a = adminWith("viewApplications");
    render(
      <MemoryRouter>
        <Nav items={headerNav(a)} />
        <SideNav groups={sideNav(a)} />
      </MemoryRouter>,
    );
    for (const t of ["Permissões", "Configurações", "Membros", "Divisões", "Banimentos", "Moderação", "Moderador"])
      expect(screen.queryByText(t)).toBeNull();
    const side = screen.getByRole("navigation", { name: "Área da equipe" });
    expect(within(side).getByRole("link", { name: "Inscrições" })).toHaveAttribute("href", "/gestao/inscricoes");
  });
});
