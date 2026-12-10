import { describe, expect, it } from "vitest";
import {
  type DivisionCandidate,
  leadershipReviewDue,
  planRedistribution,
  selectEligibleDivision,
} from "../modules/divisions/rules";
import { computeDesiredRoles, messageTemplatesForRole, type RoleFacts } from "../modules/discord/roles";
import { generateLinkCode } from "../modules/discord/link";
import { LINK_CODE_ALPHABET } from "../../shared/constants";

const d = (id: number, occupied: number, o: Partial<DivisionCandidate> = {}): DivisionCandidate => ({
  id,
  active: true,
  autoAllocation: true,
  order: id,
  capacity: 30,
  occupied,
  ...o,
});

describe("alocação automática (regras puras)", () => {
  it("escolhe a divisão com MENOR número de membros", () => {
    expect(selectEligibleDivision([d(1, 5), d(2, 3), d(3, 9)], null)?.id).toBe(2);
  });
  it("nos empates, rodízio determinístico depois da última que recebeu alguém", () => {
    const all = [d(1, 4), d(2, 4), d(3, 4)];
    expect(selectEligibleDivision(all, null)?.id).toBe(1);
    expect(selectEligibleDivision(all, 1)?.id).toBe(2);
    expect(selectEligibleDivision(all, 2)?.id).toBe(3);
    expect(selectEligibleDivision(all, 3)?.id).toBe(1); // dá a volta
  });
  it("o cursor pode apontar para uma divisão que deixou de ser elegível", () => {
    const all = [d(1, 4), d(2, 30), d(3, 4)];
    expect(selectEligibleDivision(all, 2)?.id).toBe(3);
  });
  it("ignora divisão inativa, sem distribuição automática ou lotada", () => {
    expect(
      selectEligibleDivision([d(1, 0, { active: false }), d(2, 0, { autoAllocation: false }), d(3, 30)], null),
    ).toBeNull();
  });
  it("o menor número vence mesmo que o rodízio apontasse para outra", () => {
    expect(selectEligibleDivision([d(1, 7), d(2, 2)], 2)?.id).toBe(2);
  });
  it("redistribuição: tudo-ou-nada", () => {
    const ok = planRedistribution(3, [d(1, 29), d(2, 28, { capacity: 30 })], null);
    expect(ok.ok).toBe(true);
    const no = planRedistribution(4, [d(1, 29), d(2, 28)], null);
    expect(no.ok).toBe(false);
    if (!no.ok) expect(no.free).toBe(3);
  });
  it("redistribuição respeita rodízio e menor contagem a cada pessoa", () => {
    const p = planRedistribution(4, [d(1, 10), d(2, 10)], null);
    expect(p.ok && p.assignments).toEqual([1, 2, 1, 2]);
  });
  it("revisão de liderança: 15 entradas em 7 dias, depois do último rearmamento", () => {
    const now = 100 * 86_400_000;
    const times = Array.from({ length: 15 }, (_, i) => now - i * 3_600_000);
    expect(leadershipReviewDue(times, now, 0)).toBe(true);
    expect(leadershipReviewDue(times.slice(1), now, 0)).toBe(false);
    expect(leadershipReviewDue(times, now, now - 3_600_000 * 2)).toBe(false); // rearmado há 2h: só conta o que vem depois
    expect(
      leadershipReviewDue(
        times.map((t) => t - 8 * 86_400_000),
        now,
        0,
      ),
    ).toBe(false); // fora da janela
  });
});

const rf = (o: Partial<RoleFacts> = {}): RoleFacts => ({
  memberStatus: "ACTIVE",
  role: "PLAYER",
  isFounder: false,
  divisionId: 3,
  ledDivisionIds: [],
  activeAttempt: false,
  lastAttemptState: null,
  lastAttemptPlatform: null,
  wasServerMemberBefore: null,
  ...o,
});

describe("cargos Discord desejados", () => {
  it("membro ativo com divisão: geral, clã e divisão", () => {
    expect(computeDesiredRoles(rf()).desired).toEqual(["COMMUNITY", "CLAN", "DIVISION:3"]);
  });
  it("aprovado sem divisão (NOT_MEMBER) recebe só o cargo geral; nunca cargos internos", () => {
    expect(computeDesiredRoles(rf({ memberStatus: "NOT_MEMBER", divisionId: null })).desired).toEqual(["COMMUNITY"]);
  });
  it("inativo e banido perdem os cargos internos e mantêm o geral", () => {
    expect(computeDesiredRoles(rf({ memberStatus: "INACTIVE" })).desired).toEqual(["COMMUNITY"]);
    expect(computeDesiredRoles(rf({ memberStatus: "BANNED", divisionId: null })).desired).toEqual(["COMMUNITY"]);
  });
  it("Administrador ativo recebe ADMINISTRADORES; o Fundador não", () => {
    expect(computeDesiredRoles(rf({ role: "ADMIN" })).desired).toContain("ADMINS");
    expect(computeDesiredRoles(rf({ role: "ADMIN", isFounder: true })).desired).not.toContain("ADMINS");
  });
  it("Subadmin recebe o cargo de liderança E o de membro da divisão liderada (sem duplicar)", () => {
    const r = computeDesiredRoles(rf({ ledDivisionIds: [3, 5] })).desired;
    expect(r).toContain("SUBADMIN:3");
    expect(r).toContain("SUBADMIN:5");
    expect(r.filter((x) => x === "DIVISION:3")).toHaveLength(1);
    expect(r).toContain("DIVISION:5");
  });
  it("avaliação em andamento: nada é gerenciado e os cargos de recrutamento são mantidos", () => {
    expect(computeDesiredRoles(rf({ memberStatus: "NOT_MEMBER", divisionId: null, activeAttempt: true }))).toEqual({
      desired: [],
      recruitment: "KEEP",
      restoreCommunity: false,
    });
  });
  it("reprovado no Discord que NÃO era do servidor antes: sem cargo geral (a expulsão é tarefa própria)", () => {
    const r = computeDesiredRoles(
      rf({
        memberStatus: "NOT_MEMBER",
        divisionId: null,
        lastAttemptState: "REJECTED",
        lastAttemptPlatform: "DISCORD",
        wasServerMemberBefore: false,
      }),
    );
    expect(r.desired).toEqual([]);
    expect(r.recruitment).toBe("REMOVE");
  });
  it("reprovado que JÁ era do servidor: restaura o cargo geral", () => {
    const r = computeDesiredRoles(
      rf({
        memberStatus: "NOT_MEMBER",
        divisionId: null,
        lastAttemptState: "REJECTED",
        lastAttemptPlatform: "DISCORD",
        wasServerMemberBefore: true,
      }),
    );
    expect(r.desired).toEqual(["COMMUNITY"]);
    expect(r.restoreCommunity).toBe(true);
  });
  it("estado anterior desconhecido nunca leva à expulsão automática (identidade pendente)", () => {
    const r = computeDesiredRoles(
      rf({
        memberStatus: "NOT_MEMBER",
        divisionId: null,
        lastAttemptState: "ABSENT",
        lastAttemptPlatform: "DISCORD",
        wasServerMemberBefore: null,
      }),
    );
    expect(r.desired).toEqual([]); // sem restaurar nem expulsar: o backend abre pendência
  });
  it("mensagens: cada cargo ganho mapeia um modelo; recrutamento não gera mensagem", () => {
    expect(messageTemplatesForRole("COMMUNITY").map((m) => m.template)).toEqual(["SERVER_WELCOME"]);
    expect(messageTemplatesForRole("CLAN").map((m) => m.template)).toEqual(["CLAN_WELCOME", "CLAN_WELCOME_2"]); // 2 canais
    expect(messageTemplatesForRole("DIVISION:7")).toEqual([{ template: "DIVISION_WELCOME", divisionId: 7 }]);
    expect(messageTemplatesForRole("SUBADMIN:2")).toEqual([
      { template: "SUBADMIN_ROLE_NOTICE", divisionId: 2 },
      { template: "SUBADMIN_CHAT_NOTICE", divisionId: 2 },
    ]); // divisão + chat dos subadmins
    expect(messageTemplatesForRole("ADMINS").map((m) => m.template)).toEqual(["ADMIN_ROLE_NOTICE"]);
    expect(messageTemplatesForRole("RECRUIT:1")).toEqual([]);
  });
});

describe("código de vínculo", () => {
  it("usa só o alfabeto sem caracteres ambíguos e tem 8 símbolos", () => {
    for (let i = 0; i < 200; i++) {
      const c = generateLinkCode();
      expect(c).toHaveLength(8);
      for (const ch of c) expect(LINK_CODE_ALPHABET.includes(ch)).toBe(true);
    }
    expect(LINK_CODE_ALPHABET).not.toContain("0");
    expect(LINK_CODE_ALPHABET).not.toContain("O");
    expect(LINK_CODE_ALPHABET).not.toContain("1");
    expect(LINK_CODE_ALPHABET).not.toContain("I");
  });
});
