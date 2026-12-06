import { describe, expect, it } from "vitest";
import {
  APPLICATION_STATUSES,
  ATTEMPT_STATES,
  COMM_PLATFORMS,
  EVAL_PLATFORMS,
  EVENT_SCOPES,
  EVENT_TYPES,
  GAME_PLATFORMS,
  INTEGRATION_STATUSES,
  MEMBER_STATUSES,
  PLAYER_FILTERS,
  ROLES,
  SHEET_STATUSES,
  WELCOME_RESULTS,
} from "@shared/constants";
import {
  APPLICATION,
  ATTEMPT,
  COMM_PLATFORM,
  EVAL_PLATFORM,
  EVENT_SCOPE,
  GAME_PLATFORM,
  INTEGRATION,
  MEMBER,
  PLAYER_FILTER,
  ROLE,
  SHEET,
  SLOT,
  UNKNOWN_LABEL,
  WELCOME,
  nextStepText,
  playerEventText,
  staffEventText,
  statusEntry,
} from "./labels";

const hasText = (table: Record<string, unknown>, codes: readonly string[]) =>
  codes.every((c) => Object.hasOwn(table, c));

describe("labels", () => {
  it("todo código de shared/constants tem texto", () => {
    expect(hasText(APPLICATION, APPLICATION_STATUSES)).toBe(true);
    expect(hasText(ATTEMPT, ATTEMPT_STATES)).toBe(true);
    expect(hasText(MEMBER, MEMBER_STATUSES)).toBe(true);
    expect(hasText(INTEGRATION, INTEGRATION_STATUSES)).toBe(true);
    expect(hasText(SHEET, SHEET_STATUSES)).toBe(true);
    expect(hasText(WELCOME, WELCOME_RESULTS)).toBe(true);
    expect(hasText(ROLE, ROLES)).toBe(true);
    expect(hasText(GAME_PLATFORM, GAME_PLATFORMS)).toBe(true);
    expect(hasText(COMM_PLATFORM, COMM_PLATFORMS)).toBe(true);
    expect(hasText(EVAL_PLATFORM, EVAL_PLATFORMS)).toBe(true);
    expect(hasText(PLAYER_FILTER, PLAYER_FILTERS)).toBe(true);
    expect(hasText(EVENT_SCOPE, EVENT_SCOPES)).toBe(true);
    expect(Object.keys(SLOT)).toEqual(["AVAILABLE", "OCCUPIED", "WAITING_RELEASE", "DISABLED"]);
  });

  it('código desconhecido vira "Estado desconhecido" (nunca o código cru), inclusive chaves herdadas do protótipo', () => {
    expect(statusEntry("application", "XYZ").text).toBe(UNKNOWN_LABEL);
    expect(statusEntry("member", "constructor").text).toBe("Estado desconhecido");
    expect(statusEntry("sheet", null).text).toBe("Estado desconhecido");
    expect(UNKNOWN_LABEL).toBe("Estado desconhecido");
  });

  it("toda frase da linha do tempo (jogador e equipe) existe para todo tipo de evento", () => {
    for (const type of EVENT_TYPES) {
      expect(playerEventText({ type, detail: null }).length).toBeGreaterThan(3);
      expect(staffEventText({ type, detail: null }).length).toBeGreaterThan(3);
    }
    expect(playerEventText({ type: "QUEUED", detail: { platform: "DISCORD" } })).toBe(
      "Você entrou na fila de Discord.",
    );
    expect(playerEventText({ type: "SLOT_ASSIGNED", detail: { slot: "Vaga 2" } })).toBe(
      "Vaga liberada para você: Vaga 2.",
    );
    expect(playerEventText({ type: "DIVISION_CHANGED", detail: { before: null, after: null } })).toContain(
      "Não atribuída",
    );
  });

  it("próximo passo: textos da arquitetura, sem prazo inventado", () => {
    const base = { applicationStatus: "PENDING", integrationStatus: "NOT_APPLICABLE", evaluation: null } as const;
    expect(nextStepText(base)).toBe("Aguarde a equipe verificar seu cadastro.");
    expect(nextStepText({ ...base, applicationStatus: "REJECTED" })).toBe("Seu cadastro não foi aprovado.");
    expect(
      nextStepText({
        ...base,
        applicationStatus: "APPROVED",
        evaluation: { state: "CHOOSE_PLATFORM", platform: null, queuePosition: null },
      }),
    ).toBe("Escolha onde fará o teste: WhatsApp ou Discord.");
    expect(
      nextStepText({
        ...base,
        applicationStatus: "APPROVED",
        evaluation: { state: "QUEUED", platform: "DISCORD", queuePosition: 3 },
      }),
    ).toBe("Você está na fila de Discord, na posição 3. Avisaremos aqui quando houver vaga.");
    expect(
      nextStepText({
        ...base,
        applicationStatus: "APPROVED",
        evaluation: { state: "ABSENT", platform: "DISCORD", queuePosition: null },
      }),
    ).toBe("Para tentar de novo, a equipe precisa autorizar uma nova tentativa.");
    expect(
      nextStepText({
        ...base,
        applicationStatus: "APPROVED",
        integrationStatus: "PENDING",
        evaluation: { state: "APPROVED", platform: "DISCORD", queuePosition: null },
      }),
    ).toBe("Entre nas comunidades pelos links abaixo. A equipe vai confirmar sua entrada.");
    expect(
      nextStepText({
        ...base,
        applicationStatus: "APPROVED",
        integrationStatus: "CONFIRMED",
        evaluation: { state: "APPROVED", platform: "DISCORD", queuePosition: null },
      }),
    ).toBe("Tudo certo: você está integrado ao clã.");
  });
});
