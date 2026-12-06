import { describe, expect, it } from "vitest";
import {
  applicationApiSchema,
  applicationFormSchema,
  CONTACTS_PATH,
  CONTACTS_REQUIRED_MESSAGE,
  deriveCommPlatform,
  divisionMoveSchema,
  inviteLinkSchema,
  isAllowedLink,
  loginFormSchema,
  passwordSchema,
  settingsPatchSchema,
  slotPatchSchema,
  toApplicationApiBody,
  uidSchema,
} from "./schemas";
import { LIMITS } from "./constants";

// Formulário do site: sem plataforma de comunicação; os dois blocos de contato são opcionais (decisão D05).
const base = {
  name: "Maria Souza",
  age: 20,
  gamePlatform: "MOBILE",
  nick: "MariaBR",
  uid: "00123456",
  discordDisplay: "Maria",
  discordUsername: "maria.br",
  whatsappName: "",
  whatsappNumber: "",
  password: "frase segura 123",
  passwordConfirm: "frase segura 123",
};
const discordOnly = base;
const whatsappOnly = {
  ...base,
  discordDisplay: "",
  discordUsername: "",
  whatsappName: "Maria",
  whatsappNumber: "(11) 91234-5678",
};
const both = { ...base, whatsappName: "Maria", whatsappNumber: "11912345678" };

const messages = (
  r: { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } },
  key: string,
) => (r.error?.issues ?? []).filter((i) => i.path[0] === key).map((i) => i.message);

describe("schemas do cadastro", () => {
  it("aceita um cadastro válido e mantém o UID como texto com zeros à esquerda", () => {
    const r = applicationFormSchema.safeParse(base);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.uid).toBe("00123456");
  });

  it("idade: 15 e 100 recusadas; 16 e 99 aceitas", () => {
    for (const age of [15, 100]) expect(applicationFormSchema.safeParse({ ...base, age }).success).toBe(false);
    for (const age of [16, 99]) expect(applicationFormSchema.safeParse({ ...base, age }).success).toBe(true);
    expect(applicationFormSchema.safeParse({ ...base, age: 20.5 }).success).toBe(false);
  });

  it("UID: 7 e 13 dígitos recusados; 8 e 12 aceitos; só dígitos", () => {
    for (const uid of ["1234567", "1".repeat(13), "1234a678", "", " "])
      expect(uidSchema.safeParse(uid).success).toBe(false);
    for (const uid of ["12345678", "1".repeat(12), "0".repeat(12)]) expect(uidSchema.safeParse(uid).success).toBe(true);
  });

  it("senha: 7 recusada; 8 sem letra ou sem número recusada; 8 com letra e número aceita; 129 recusada; 128 aceita", () => {
    const pw = (v: string) => passwordSchema.safeParse(v).success;
    expect(pw("abc1234")).toBe(false); // 7
    expect(pw("12345678")).toBe(false); // 8 sem letra
    expect(pw("abcdefgh")).toBe(false); // 8 sem número
    expect(pw("abcdefg1")).toBe(true); // 8 com letra e número
    expect(pw("a1" + "x".repeat(127))).toBe(false); // 129
    expect(pw("a1" + "x".repeat(126))).toBe(true); // 128
    expect(pw("senhaç12")).toBe(true); // letra acentuada conta como letra
    const r = passwordSchema.safeParse("abcdefgh");
    expect(r.error?.issues[0]?.message).toBe("A senha precisa ter ao menos 8 caracteres, com uma letra e um número.");
  });

  it("senha no formulário: confirma a regra e conta caracteres, não unidades UTF-16", () => {
    const withPw = (password: string) => ({ ...base, password, passwordConfirm: password });
    expect(applicationFormSchema.safeParse(withPw("abcdefg1")).success).toBe(true);
    expect(applicationFormSchema.safeParse(withPw("abcdefgh")).success).toBe(false);
    expect(applicationFormSchema.safeParse(withPw("😀".repeat(7) + "a1")).success).toBe(true); // 9 caracteres
  });

  it("confirmação diferente é recusada, com a mensagem no campo certo", () => {
    const r = applicationFormSchema.safeParse({ ...base, passwordConfirm: "outra frase 456" });
    expect(r.success).toBe(false);
    expect(messages(r, "passwordConfirm")).toContain("As senhas não coincidem.");
  });

  it("nick: 2 e 13 caracteres recusados; 3 e 12 aceitos", () => {
    for (const nick of ["ab", "a".repeat(13)])
      expect(applicationFormSchema.safeParse({ ...base, nick }).success).toBe(false);
    for (const nick of ["abc", "a".repeat(12)])
      expect(applicationFormSchema.safeParse({ ...base, nick }).success).toBe(true);
    expect(LIMITS.nickMin).toBe(3);
    expect(LIMITS.nickMax).toBe(12);
  });

  it("contatos: nenhum bloco é recusado, com o erro na seção (não em um campo)", () => {
    const none = { ...base, discordDisplay: "", discordUsername: "" };
    const r = applicationFormSchema.safeParse(none);
    expect(r.success).toBe(false);
    expect(messages(r, CONTACTS_PATH)).toEqual([CONTACTS_REQUIRED_MESSAGE]);
    expect(CONTACTS_REQUIRED_MESSAGE).toBe("Preencha pelo menos um dos dois meios de contato.");
  });

  it("contatos: bloco parcial é recusado, com erro nos campos que faltam", () => {
    const half = applicationFormSchema.safeParse({ ...base, discordUsername: "" });
    expect(half.success).toBe(false);
    expect(messages(half, "discordUsername")).toHaveLength(1);
    expect(messages(half, "discordDisplay")).toHaveLength(0);

    const zapHalf = applicationFormSchema.safeParse({ ...whatsappOnly, whatsappName: "" });
    expect(messages(zapHalf, "whatsappName")).toHaveLength(1);

    // um bloco completo e outro parcial: o parcial acusa erro mesmo com o outro completo
    const mixed = applicationFormSchema.safeParse({ ...base, whatsappNumber: "11912345678" });
    expect(mixed.success).toBe(false);
    expect(messages(mixed, "whatsappName")).toHaveLength(1);
  });

  it("contatos: um bloco completo basta; limites do back-end", () => {
    expect(applicationFormSchema.safeParse(discordOnly).success).toBe(true);
    expect(applicationFormSchema.safeParse(whatsappOnly).success).toBe(true);
    expect(applicationFormSchema.safeParse(both).success).toBe(true);
    expect(applicationFormSchema.safeParse({ ...whatsappOnly, whatsappNumber: "123" }).success).toBe(false);
    expect(applicationFormSchema.safeParse({ ...whatsappOnly, whatsappName: "a" }).success).toBe(false);
    expect(applicationFormSchema.safeParse({ ...discordOnly, discordUsername: "x".repeat(33) }).success).toBe(false);
  });

  it("deriva commPlatform nos 3 casos (e nulo sem contato)", () => {
    expect(deriveCommPlatform(whatsappOnly)).toBe("WHATSAPP");
    expect(deriveCommPlatform(discordOnly)).toBe("DISCORD");
    expect(deriveCommPlatform(both)).toBe("BOTH");
    expect(deriveCommPlatform({ ...base, discordDisplay: "", discordUsername: "" })).toBeNull();
  });

  it("toApplicationApiBody envia só os blocos preenchidos, número só com dígitos e isca vazia", () => {
    const key = "a".repeat(43);
    const zap = toApplicationApiBody(applicationFormSchema.parse(whatsappOnly), key);
    expect(zap).toMatchObject({
      commPlatform: "WHATSAPP",
      whatsappName: "Maria",
      whatsappNumber: "11912345678",
      website: "",
      key,
    });
    expect("discordDisplay" in zap || "discordUsername" in zap).toBe(false);
    expect("password" in zap || "passwordConfirm" in zap).toBe(false);

    const dis = toApplicationApiBody(applicationFormSchema.parse(discordOnly), key);
    expect(dis).toMatchObject({ commPlatform: "DISCORD", discordDisplay: "Maria", discordUsername: "maria.br" });
    expect("whatsappName" in dis || "whatsappNumber" in dis).toBe(false);

    const bo = toApplicationApiBody(applicationFormSchema.parse(both), key);
    expect(bo.commPlatform).toBe("BOTH");
    expect(applicationApiSchema.safeParse(bo).success).toBe(true);
    expect(applicationApiSchema.safeParse(zap).success).toBe(true);
    expect(applicationApiSchema.safeParse(dis).success).toBe(true);
  });

  it("a API continua exigindo commPlatform, rejeita campos extras e chave fora do formato", () => {
    const body = {
      name: "Maria Souza",
      age: 20,
      gamePlatform: "PC",
      commPlatform: "DISCORD",
      nick: "Maria",
      uid: "10000001",
      discordDisplay: "Mi",
      discordUsername: "m1",
      key: "a".repeat(43),
    };
    expect(applicationApiSchema.safeParse(body).success).toBe(true);
    const { commPlatform: _omit, ...semComm } = body;
    expect(applicationApiSchema.safeParse(semComm).success).toBe(false);
    expect(applicationApiSchema.safeParse({ ...body, extra: 1 }).success).toBe(false);
    expect(applicationApiSchema.safeParse({ ...body, key: "curta" }).success).toBe(false);
    expect(applicationApiSchema.safeParse({ ...body, password: "x" }).success).toBe(false);
    expect(applicationApiSchema.safeParse({ ...body, nick: "ab" }).success).toBe(false);
    expect(applicationApiSchema.safeParse({ ...body, nick: "a".repeat(13) }).success).toBe(false);
  });

  it("login: UID e senha obrigatórios", () => {
    expect(loginFormSchema.safeParse({ uid: "10000001", password: "x" }).success).toBe(true);
    expect(loginFormSchema.safeParse({ uid: "10000001", password: "" }).success).toBe(false);
  });
});

describe("links e configurações", () => {
  it("aceita só https dos domínios oficiais, sem usuário, senha ou porta", () => {
    for (const ok of ["https://chat.whatsapp.com/abc", "https://discord.gg/abc", "https://discord.com/invite/abc"])
      expect(isAllowedLink(ok)).toBe(true);
    for (const bad of [
      "http://discord.gg/abc",
      "https://discord.gg.evil.com/abc",
      "https://evil.com/discord.gg",
      "https://user:pw@discord.gg/abc",
      "https://discord.gg:8443/abc",
      "javascript:alert(1)",
      "discord.gg/abc",
      "",
    ])
      expect(isAllowedLink(bad)).toBe(false);
    expect(inviteLinkSchema.safeParse("https://example.com/x").success).toBe(false);
  });

  it("vaga: link fora dos domínios recusado, nulo aceito, patch vazio recusado", () => {
    expect(slotPatchSchema.safeParse({ inviteUrl: "https://example.com/x" }).success).toBe(false);
    expect(slotPatchSchema.safeParse({ inviteUrl: null }).success).toBe(true);
    expect(slotPatchSchema.safeParse({}).success).toBe(false);
    expect(slotPatchSchema.safeParse({ sortOrder: 0 }).success).toBe(false);
  });

  it("configurações: patch vazio, campo desconhecido e canal inválido recusados; texto até 500", () => {
    expect(settingsPatchSchema.safeParse({}).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ nope: true }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ welcomeChannelId: "123" }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ welcomeChannelId: "123456789012345678" }).success).toBe(true);
    expect(settingsPatchSchema.safeParse({ welcomeText: "a".repeat(LIMITS.welcomeTextMax) }).success).toBe(true);
    expect(settingsPatchSchema.safeParse({ welcomeText: "a".repeat(LIMITS.welcomeTextMax + 1) }).success).toBe(false);
  });

  it("mover integrantes: ao menos um, sem repetidos, no máximo o limite do D1", () => {
    expect(divisionMoveSchema.safeParse({ toDivisionId: 1, playerIds: [] }).success).toBe(false);
    expect(divisionMoveSchema.safeParse({ toDivisionId: 1, playerIds: [1, 1] }).success).toBe(false);
    expect(divisionMoveSchema.safeParse({ toDivisionId: null, playerIds: [1, 2] }).success).toBe(true);
    const many = Array.from({ length: LIMITS.moveMax + 1 }, (_, i) => i + 1);
    expect(divisionMoveSchema.safeParse({ toDivisionId: 1, playerIds: many }).success).toBe(false);
  });
});
