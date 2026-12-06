import { describe, expect, it } from "vitest";
import { ADMIN_PERMISSIONS, SUBADMIN_PERMISSIONS } from "../../shared/constants";
import { effectiveAdminPermissions, type PermissionFacts, scopeFor } from "../lib/permissions";
import { meetsRequirement } from "../middleware/permit";
import { asD1 } from "./d1-shim";
import { loadAccess } from "../lib/access";
import { authFor, grantDefault, leader, override, seedDivision, seedPlayer, world, one } from "./helpers";

const facts = (o: Partial<PermissionFacts> = {}): PermissionFacts => ({
  role: "ADMIN",
  memberStatus: "ACTIVE",
  isFounder: false,
  adminDefaults: new Map(),
  adminOverrides: new Map(),
  subadmin: [],
  ...o,
});

describe("motor de permissões (puro)", () => {
  it("Administrador novo não tem NENHUMA permissão (tudo começa desligado)", () => {
    expect(effectiveAdminPermissions(facts())).toEqual([]);
  });
  it("o padrão global liga a permissão para todos os Administradores", () => {
    expect(effectiveAdminPermissions(facts({ adminDefaults: new Map([["viewMembers", true]]) }))).toEqual([
      "viewMembers",
    ]);
  });
  it("exceção DENY vence o padrão ligado; ALLOW vence o padrão desligado", () => {
    const f = facts({
      adminDefaults: new Map([["viewMembers", true]]),
      adminOverrides: new Map([
        ["viewMembers", "DENY"],
        ["viewDashboard", "ALLOW"],
      ]),
    });
    expect(effectiveAdminPermissions(f)).toEqual(["viewDashboard"]);
  });
  it("Fundador recebe todas, sem precisar de linhas no banco", () => {
    expect(effectiveAdminPermissions(facts({ isFounder: true }))).toHaveLength(ADMIN_PERMISSIONS.length);
  });
  it("conta inativa ou banida perde tudo, mesmo com exceções gravadas", () => {
    const base = { adminOverrides: new Map([["viewMembers", "ALLOW" as const]]) };
    expect(effectiveAdminPermissions(facts({ ...base, memberStatus: "INACTIVE" }))).toEqual([]);
    expect(effectiveAdminPermissions(facts({ ...base, memberStatus: "BANNED" }))).toEqual([]);
    expect(effectiveAdminPermissions(facts({ ...base, isFounder: true, memberStatus: "BANNED" }))).toEqual([]);
  });
  it("jogador comum com exceções soltas não ganha permissão (role precisa ser ADMIN)", () => {
    expect(
      effectiveAdminPermissions(facts({ role: "PLAYER", adminOverrides: new Map([["viewMembers", "ALLOW"]]) })),
    ).toEqual([]);
  });
  it("escopo: Admin com a permissão vê tudo; Subadmin só as divisões com o grant", () => {
    const p = {
      isFounder: false,
      adminPermissions: [],
      subadmin: [
        { assignmentId: 1, divisionId: 1, divisionName: "A", permissions: ["viewDivisionMembers" as const] },
        { assignmentId: 2, divisionId: 2, divisionName: "B", permissions: [] },
      ],
    };
    expect(scopeFor(p, "viewMembers", "viewDivisionMembers")).toEqual({ all: false, divisionIds: [1] });
    expect(scopeFor({ ...p, adminPermissions: ["viewMembers"] }, "viewMembers", "viewDivisionMembers")).toEqual({
      all: true,
    });
    expect(scopeFor({ ...p, isFounder: true }, "viewMembers", "viewDivisionMembers")).toEqual({ all: true });
  });
});

describe("carregador de permissões sobre o banco (SQLite real)", () => {
  it("promover a Administrador não concede nada; padrão e exceção valem no carregamento", async () => {
    const { db } = world();
    const adm = seedPlayer(db, { role: "ADMIN" });
    expect((await authFor(db, adm)).adminPermissions).toEqual([]);
    grantDefault(db, "viewMembers");
    expect((await authFor(db, adm)).adminPermissions).toEqual(["viewMembers"]);
    override(db, adm, "viewMembers", "DENY");
    override(db, adm, "viewDashboard", "ALLOW");
    expect((await authFor(db, adm)).adminPermissions).toEqual(["viewDashboard"]);
  });
  it("inativar o Administrador revoga os poderes sem apagar as configurações", async () => {
    const { db } = world();
    const adm = seedPlayer(db, { role: "ADMIN" });
    override(db, adm, "viewMembers", "ALLOW");
    db.raw.prepare("UPDATE players SET member_status='INACTIVE' WHERE id=?").run(adm);
    const a = await authFor(db, adm);
    expect(a.adminPermissions).toEqual([]);
    expect(a.isStaff).toBe(false);
    expect(one<{ n: number }>(db, "SELECT count(*) n FROM admin_permission_overrides WHERE player_id=?", adm).n).toBe(
      1,
    );
    db.raw.prepare("UPDATE players SET member_status='ACTIVE' WHERE id=?").run(adm);
    expect((await authFor(db, adm)).adminPermissions).toEqual(["viewMembers"]);
  });
  it("rebaixar o Administrador apaga as exceções (gatilho) e ele volta a ser jogador", async () => {
    const { db } = world();
    const adm = seedPlayer(db, { role: "ADMIN" });
    override(db, adm, "viewMembers", "ALLOW");
    db.raw.prepare("UPDATE players SET role='PLAYER' WHERE id=?").run(adm);
    expect(one<{ n: number }>(db, "SELECT count(*) n FROM admin_permission_overrides WHERE player_id=?", adm).n).toBe(
      0,
    );
  });
  it("Subadmin: grants são por divisão; mesma pessoa em duas divisões tem conjuntos distintos", async () => {
    const { db } = world();
    const d1 = seedDivision(db, "A"),
      d2 = seedDivision(db, "B");
    const p = seedPlayer(db, { divisionId: d1 });
    leader(db, d1, p, ["viewDivisionMembers", "requestMemberBan"]);
    leader(db, d2, p, ["viewDivisionMemberHistory"]);
    const a = await authFor(db, p);
    expect(a.isStaff).toBe(true);
    expect(a.role).toBe("PLAYER");
    const by = Object.fromEntries(a.subadmin.map((s) => [s.divisionId, s.permissions.sort()]));
    expect(by[d1]).toEqual(["requestMemberBan", "viewDivisionMembers"]);
    expect(by[d2]).toEqual(["viewDivisionMemberHistory"]);
  });
  it("remover o Subadmin apaga os grants; subadmin sem nenhum grant continua 'equipe' mas sem poder algum", async () => {
    const { db } = world();
    const d1 = seedDivision(db, "A");
    const p = seedPlayer(db, { divisionId: d1 });
    const id = leader(db, d1, p, ["viewDivisionMembers"]);
    db.raw.prepare("UPDATE division_subadmins SET active=0 WHERE id=?").run(id);
    expect(one<{ n: number }>(db, "SELECT count(*) n FROM division_subadmin_permission_grants").n).toBe(0);
    expect((await authFor(db, p)).subadmin).toEqual([]);
  });
  it("Subadmin inativo ou banido perde os poderes", async () => {
    const { db } = world();
    const d1 = seedDivision(db, "A");
    const p = seedPlayer(db, { divisionId: d1 });
    leader(db, d1, p, ["viewDivisionMembers"]);
    db.raw.prepare("UPDATE players SET member_status='INACTIVE' WHERE id=?").run(p);
    expect((await authFor(db, p)).subadmin).toEqual([]);
  });
  it("catálogos: nenhuma permissão de Subadmin é permissão de Administrador e vice-versa", () => {
    const admin = new Set<string>(ADMIN_PERMISSIONS);
    for (const s of SUBADMIN_PERMISSIONS) expect(admin.has(s)).toBe(false);
  });
  it("meetsRequirement: Fundador passa; Admin precisa de UMA das listadas; Subadmin idem", async () => {
    const { db, founder } = world();
    const adm = seedPlayer(db, { role: "ADMIN" });
    override(db, adm, "viewApplications", "ALLOW");
    const f = await authFor(db, founder),
      a = await authFor(db, adm);
    expect(meetsRequirement(f, { admin: ["viewMembers"] })).toBe(true);
    expect(meetsRequirement(a, { admin: ["viewMembers", "viewApplications"] })).toBe(true);
    expect(meetsRequirement(a, { admin: ["viewMembers"] })).toBe(false);
    expect(meetsRequirement(a, { subadmin: ["viewDivisionMembers"] })).toBe(false);
  });
  it("loadAccess faz UMA chamada ao D1 por pedido", async () => {
    const { db } = world();
    const adm = seedPlayer(db, { role: "ADMIN" });
    const row = db.raw.prepare("SELECT * FROM players WHERE id=?").get(adm) as Record<string, unknown>;
    db.calls = 0;
    await loadAccess(asD1(db), {
      id: adm,
      role: String(row["role"]),
      memberStatus: String(row["member_status"]),
      isFounder: Number(row["is_founder"]),
    });
    expect(db.calls).toBe(1);
  });
});
