import { z } from "zod";
import {
  LINK_CODE_ALPHABET,
  ADMIN_FIELDS,
  ADMIN_PERMISSIONS,
  DISCORD_ERROR_CODES,
  MEMBER_FLAGS,
  NOTIFICATION_TABS,
  OVERRIDE_CHOICES,
  SUBADMIN_PERMISSIONS,
  ALLOWED_LINK_HOSTS,
  COMM_PLATFORMS,
  type CommPlatform,
  EVAL_PLATFORMS,
  EVENT_SCOPES,
  GAME_PLATFORMS,
  KEY_LENGTH_CHARS,
  LIMITS,
  MEMBER_STATUSES,
  PLAYER_FILTERS,
  UID_REGEX,
} from "./constants";

// ---------------------------------------------------------------------------
// Auxiliares
// ---------------------------------------------------------------------------

// Controles C0/C1, e caracteres invisíveis ou que invertem o texto (usados para imitar nicks).
// O U+200D (junção de emojis) continua permitido.
/* eslint-disable no-control-regex */
const CONTROL_CHARS =
  /[\u0000-\u001f\u007f-\u009f\u00ad\u200b\u200c\u200e\u200f\u2028\u2029\u202a-\u202e\u2060\u2066-\u2069\ufeff]/;
/* eslint-enable no-control-regex */

/** Conta caracteres de verdade (não unidades UTF-16). */
export function charLength(value: string): number {
  return Array.from(value).length;
}

/** Só `https` dos domínios oficiais, sem usuário/senha, sem porta. */
export function isAllowedLink(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      (ALLOWED_LINK_HOSTS as readonly string[]).includes(url.hostname)
    );
  } catch {
    return false;
  }
}

function text(label: string, min: number, max: number) {
  return z
    .string({ error: `${label} é obrigatório.` })
    .trim()
    .refine((v) => charLength(v) >= min, `${label}: use ao menos ${min} caracteres.`)
    .refine((v) => charLength(v) <= max, `${label}: use no máximo ${max} caracteres.`)
    .refine((v) => !CONTROL_CHARS.test(v), `${label}: caracteres inválidos.`);
}

const optionalTrimmed = z.string().trim().max(200).optional();

export const uidSchema = z
  .string({ error: "Informe o UID." })
  .trim()
  .regex(UID_REGEX, "UID inválido: use apenas números (de 8 a 12 dígitos).");

export const keySchema = z
  .string({ error: "Chave inválida." })
  .regex(new RegExp(`^[A-Za-z0-9_-]{${KEY_LENGTH_CHARS}}$`), "Chave inválida.");

/**
 * Regra da senha (decisão D02): de 8 a 128 caracteres, com ao menos uma letra e um número.
 * Vale só para o formulário: o servidor nunca recebe a senha, apenas a chave derivada dela.
 */
export const PASSWORD_RULE_MESSAGE = `A senha precisa ter ao menos ${LIMITS.passwordMin} caracteres, com uma letra e um número.`;

export const passwordSchema = z
  .string({ error: "Informe a senha." })
  .refine((v) => charLength(v) >= LIMITS.passwordMin && /\p{L}/u.test(v) && /\d/.test(v), PASSWORD_RULE_MESSAGE)
  .refine((v) => charLength(v) <= LIMITS.passwordMax, `A senha pode ter no máximo ${LIMITS.passwordMax} caracteres.`);

export const noteSchema = z
  .string()
  .trim()
  .max(LIMITS.noteMax, `A anotação pode ter no máximo ${LIMITS.noteMax} caracteres.`)
  .optional()
  .transform((v) => (v ? v : undefined));

export const inviteLinkSchema = z
  .string({ error: "Informe o link." })
  .trim()
  .refine(isAllowedLink, "Use um link https de chat.whatsapp.com, discord.gg ou discord.com.");

export const snowflakeSchema = z
  .string()
  .trim()
  .regex(/^[0-9]{17,20}$/, "ID de canal inválido (use só números, de 17 a 20 dígitos).");

/** Extrai só os dígitos de um número de WhatsApp digitado livremente. */
export function whatsappDigits(value: string): string {
  return value.replace(/\D/g, "");
}

// ---------------------------------------------------------------------------
// Cadastro de recrutamento
// ---------------------------------------------------------------------------

/** Campos comuns ao formulário do site e ao corpo da API (sem a plataforma de comunicação). */
const applicationCore = z.object({
  name: text("Nome", LIMITS.nameMin, LIMITS.nameMax),
  age: z
    .number({ error: `Informe a idade (de ${LIMITS.ageMin} a ${LIMITS.ageMax}).` })
    .int("A idade deve ser um número inteiro.")
    .min(LIMITS.ageMin, `É preciso ter pelo menos ${LIMITS.ageMin} anos.`)
    .max(LIMITS.ageMax, `A idade deve estar entre ${LIMITS.ageMin} e ${LIMITS.ageMax}.`),
  gamePlatform: z.enum(GAME_PLATFORMS, { error: "Escolha a plataforma de jogo." }),
  nick: text("Nick", LIMITS.nickMin, LIMITS.nickMax),
  uid: uidSchema,
  discordDisplay: optionalTrimmed,
  discordUsername: optionalTrimmed,
  whatsappName: optionalTrimmed,
  whatsappNumber: optionalTrimmed,
});

/** Contrato do servidor: continua recebendo a plataforma de comunicação (a API não muda). */
const applicationBase = applicationCore.extend({
  commPlatform: z.enum(COMM_PLATFORMS, { error: "Escolha a plataforma de comunicação." }),
});

interface ContactInput {
  commPlatform: CommPlatform;
  discordDisplay?: string | undefined;
  discordUsername?: string | undefined;
  whatsappName?: string | undefined;
  whatsappNumber?: string | undefined;
}

/** Contatos exigidos conforme a plataforma de comunicação. */
function checkContacts(v: ContactInput, ctx: z.RefinementCtx) {
  const needsDiscord = v.commPlatform === "DISCORD" || v.commPlatform === "BOTH";
  const needsWhatsapp = v.commPlatform === "WHATSAPP" || v.commPlatform === "BOTH";
  const add = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });

  if (needsDiscord) {
    const d = v.discordDisplay ?? "";
    const u = v.discordUsername ?? "";
    if (!d) add("discordDisplay", "Informe o nome de exibição do Discord.");
    else if (charLength(d) < LIMITS.discordMin || charLength(d) > LIMITS.discordMax || CONTROL_CHARS.test(d))
      add("discordDisplay", `Use de ${LIMITS.discordMin} a ${LIMITS.discordMax} caracteres.`);
    if (!u) add("discordUsername", "Informe o usuário do Discord.");
    else if (charLength(u) < LIMITS.discordMin || charLength(u) > LIMITS.discordMax || CONTROL_CHARS.test(u))
      add("discordUsername", `Use de ${LIMITS.discordMin} a ${LIMITS.discordMax} caracteres.`);
  }
  if (needsWhatsapp) {
    const n = v.whatsappName ?? "";
    const num = v.whatsappNumber ?? "";
    if (!n) add("whatsappName", "Informe o nome do WhatsApp.");
    else if (charLength(n) < LIMITS.whatsappNameMin || charLength(n) > LIMITS.whatsappNameMax || CONTROL_CHARS.test(n))
      add("whatsappName", `Use de ${LIMITS.whatsappNameMin} a ${LIMITS.whatsappNameMax} caracteres.`);
    if (!num) add("whatsappNumber", "Informe o número do WhatsApp.");
    else {
      const digits = whatsappDigits(num);
      if (
        !/^[0-9+()\-\s.]+$/.test(num) ||
        digits.length < LIMITS.whatsappNumberMin ||
        digits.length > LIMITS.whatsappNumberMax
      )
        add("whatsappNumber", `Informe de ${LIMITS.whatsappNumberMin} a ${LIMITS.whatsappNumberMax} dígitos, com DDD.`);
    }
  }
}

/**
 * Deriva a plataforma de comunicação dos blocos preenchidos (decisão D05): só WhatsApp → WHATSAPP,
 * só Discord → DISCORD, os dois → BOTH, nenhum → null. Um bloco conta como preenchido se ao menos
 * um dos seus campos tiver texto (bloco parcial vira erro de validação, não é ignorado).
 */
export function deriveCommPlatform(v: {
  discordDisplay?: string | undefined;
  discordUsername?: string | undefined;
  whatsappName?: string | undefined;
  whatsappNumber?: string | undefined;
}): CommPlatform | null {
  const filled = (x?: string) => (x ?? "").trim().length > 0;
  const discord = filled(v.discordDisplay) || filled(v.discordUsername);
  const whatsapp = filled(v.whatsappName) || filled(v.whatsappNumber);
  if (discord && whatsapp) return "BOTH";
  if (discord) return "DISCORD";
  if (whatsapp) return "WHATSAPP";
  return null;
}

/** Caminho do erro "nenhum meio de contato" (é da seção, não de um campo). */
export const CONTACTS_PATH = "contatos";
export const CONTACTS_REQUIRED_MESSAGE = "Preencha pelo menos um dos dois meios de contato.";

/** Formulário do site: sem plataforma de comunicação; inclui senha, confirmação e isca (nunca vão ao servidor, exceto a isca vazia). */
export const applicationFormSchema = applicationCore
  .extend({
    password: passwordSchema,
    passwordConfirm: z.string({ error: "Confirme a senha." }),
    website: z.string().max(200).optional(),
  })
  .superRefine((v, ctx) => {
    const comm = deriveCommPlatform(v);
    if (!comm) ctx.addIssue({ code: "custom", path: [CONTACTS_PATH], message: CONTACTS_REQUIRED_MESSAGE });
    else checkContacts({ ...v, commPlatform: comm }, ctx);
    if (v.password !== v.passwordConfirm)
      ctx.addIssue({ code: "custom", path: ["passwordConfirm"], message: "As senhas não coincidem." });
  });
export type ApplicationFormValues = z.infer<typeof applicationFormSchema>;

/** Corpo aceito por `POST /api/applications`: a senha vira `key`. */
export const applicationApiSchema = applicationBase
  .extend({
    key: keySchema,
    website: z.string().max(200).optional(), // campo isca: deve vir vazio
  })
  .strict()
  .superRefine(checkContacts);
export type ApplicationApiBody = z.infer<typeof applicationApiSchema>;

/**
 * Monta o corpo de `POST /api/applications` a partir do formulário já validado: deriva `commPlatform`,
 * envia só o(s) bloco(s) de contato preenchido(s) e o número do WhatsApp só com dígitos.
 * A senha nunca entra; só a chave derivada (`key`). `website` (isca) vai vazio, salvo se um robô a preencheu.
 */
export function toApplicationApiBody(v: ApplicationFormValues, key: string, website = ""): ApplicationApiBody {
  const commPlatform = deriveCommPlatform(v);
  if (!commPlatform) throw new Error(CONTACTS_REQUIRED_MESSAGE);
  const body: ApplicationApiBody = {
    name: v.name,
    age: v.age,
    gamePlatform: v.gamePlatform,
    commPlatform,
    nick: v.nick,
    uid: v.uid,
    key,
    website,
  };
  if (commPlatform !== "WHATSAPP") {
    body.discordDisplay = (v.discordDisplay ?? "").trim();
    body.discordUsername = (v.discordUsername ?? "").trim();
  }
  if (commPlatform !== "DISCORD") {
    body.whatsappName = (v.whatsappName ?? "").trim();
    body.whatsappNumber = whatsappDigits(v.whatsappNumber ?? "");
  }
  return body;
}

// ---------------------------------------------------------------------------
// Conta
// ---------------------------------------------------------------------------

export const loginFormSchema = z.object({
  uid: uidSchema,
  password: z.string({ error: "Informe a senha." }).min(1, "Informe a senha."),
});
export type LoginFormValues = z.infer<typeof loginFormSchema>;

export const loginApiSchema = z.object({ uid: uidSchema, key: keySchema }).strict();

export const choosePlatformSchema = z.object({ platform: z.enum(EVAL_PLATFORMS) }).strict();

// ---------------------------------------------------------------------------
// Equipe
// ---------------------------------------------------------------------------

export const applicationDecisionSchema = z
  .object({ decision: z.enum(["APPROVE", "REJECT", "REOPEN"]), note: noteSchema })
  .strict();

export const resultSchema = z.object({ result: z.enum(["APPROVED", "REJECTED", "ABSENT"]), note: noteSchema }).strict();

export const recruitmentSchema = z.object({ open: z.boolean() }).strict();

export const listQuerySchema = z.object({
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(LIMITS.pageMax).default(LIMITS.pageDefault),
});

export const staffPlayersQuerySchema = listQuerySchema.extend({
  filter: z.enum(PLAYER_FILTERS).default("ALL"),
  q: z.string().trim().max(60).optional(),
});

export const staffEventsQuerySchema = listQuerySchema.extend({
  scope: z.enum(EVENT_SCOPES).optional(),
});

export const membersQuerySchema = listQuerySchema.extend({
  status: z.enum(MEMBER_STATUSES).optional(),
  q: z.string().trim().max(60).optional(),
  noDivision: z
    .enum(["1", "true"])
    .optional()
    .transform((v) => v !== undefined),
});

export const idParamSchema = z.coerce.number().int().positive();

// ---------------------------------------------------------------------------
// Gestão
// ---------------------------------------------------------------------------

function atLeastOne<T extends z.ZodObject>(schema: T) {
  return schema.refine((v) => Object.keys(v).length > 0, "Envie ao menos um campo.");
}

export const slotPatchSchema = atLeastOne(
  z
    .object({
      name: text("Nome da vaga", LIMITS.slotNameMin, LIMITS.slotNameMax).optional(),
      inviteUrl: inviteLinkSchema.nullable().optional(),
      sortOrder: z.number().int().min(1).max(99).optional(),
      enabled: z.boolean().optional(),
    })
    .strict(),
);

export const settingsPatchSchema = atLeastOne(
  z
    .object({
      whatsappEnabled: z.boolean().optional(),
      discordEnabled: z.boolean().optional(),
      discordInviteUrl: inviteLinkSchema.optional(),
      whatsappCommunityUrl: inviteLinkSchema.optional(),
      // Interruptores de automação do Fundador. Segurança (HMAC, CSRF, limites, unicidade do Fundador) NÃO tem interruptor.
      autoAllocationEnabled: z.boolean().optional(),
      discordSyncEnabled: z.boolean().optional(),
      msgServerWelcomeEnabled: z.boolean().optional(),
      msgClanWelcomeEnabled: z.boolean().optional(),
      msgDivisionWelcomeEnabled: z.boolean().optional(),
      msgAdminNoticeEnabled: z.boolean().optional(),
      msgSubadminNoticeEnabled: z.boolean().optional(),
      registrationNoticeEnabled: z.boolean().optional(),
      techLogEnabled: z.boolean().optional(),
    })
    .strict(),
);
export type SettingsPatch = z.infer<typeof settingsPatchSchema>;

/** Situação ACTIVE/INACTIVE ou cargo de Administrador (um de cada vez). BANIDO não existe aqui: só a revisão de um pedido bane. */
export const memberPatchSchema = z
  .object({
    status: z.enum(["ACTIVE", "INACTIVE"]).optional(),
    admin: z.boolean().optional(),
  })
  .strict()
  .refine((v) => (v.status === undefined) !== (v.admin === undefined), "Envie `status` ou `admin`, um de cada vez.");

export const flagsPatchSchema = atLeastOne(
  z
    .object(
      Object.fromEntries(MEMBER_FLAGS.map((f) => [f, z.boolean().optional()])) as Record<
        (typeof MEMBER_FLAGS)[number],
        z.ZodOptional<z.ZodBoolean>
      >,
    )
    .strict(),
);

export const banRequestSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .refine(
        (v) => charLength(v) >= LIMITS.banReasonMin,
        `Explique o motivo (ao menos ${LIMITS.banReasonMin} caracteres).`,
      )
      .refine(
        (v) => charLength(v) <= LIMITS.banReasonMax,
        `O motivo pode ter no máximo ${LIMITS.banReasonMax} caracteres.`,
      )
      .refine((v) => !CONTROL_CHARS.test(v), "Motivo: caracteres inválidos."),
  })
  .strict();

export const banReviewSchema = z.object({ decision: z.enum(["APPROVE", "REJECT"]), note: noteSchema }).strict();
export const banListQuerySchema = z.object({ status: z.enum(["PENDING", "ALL"]).default("PENDING") });
export const transferRequestSchema = z
  .object({ toDivisionId: z.number().int().positive().nullable(), note: noteSchema })
  .strict();

// ---------------------------------------------------------------------------
// Permissões (Fundador)
// ---------------------------------------------------------------------------

export const adminDefaultSchema = z.object({ permission: z.enum(ADMIN_PERMISSIONS), enabled: z.boolean() }).strict();
export const adminOverrideSchema = z
  .object({ permission: z.enum(ADMIN_PERMISSIONS), choice: z.enum(OVERRIDE_CHOICES) })
  .strict();
export const subadminPermissionSchema = z
  .object({ permission: z.enum(SUBADMIN_PERMISSIONS), enabled: z.boolean() })
  .strict();

// ---------------------------------------------------------------------------
// Notificações
// ---------------------------------------------------------------------------

export const notificationsQuerySchema = z.object({
  tab: z.enum(NOTIFICATION_TABS).default("PENDING"),
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(LIMITS.notificationPageMax).default(LIMITS.pageDefault),
});
export const resolveNotificationSchema = z.object({ note: noteSchema }).strict();

export const divisionCreateSchema = z
  .object({
    name: text("Nome da divisão", LIMITS.divisionNameMin, LIMITS.divisionNameMax),
    capacity: z
      .number()
      .int()
      .min(LIMITS.divisionCapacityMin)
      .max(LIMITS.divisionCapacityMax)
      .default(LIMITS.divisionCapacityDefault),
  })
  .strict();

export const divisionPatchSchema = atLeastOne(
  z
    .object({
      name: text("Nome da divisão", LIMITS.divisionNameMin, LIMITS.divisionNameMax).optional(),
      capacity: z.number().int().min(LIMITS.divisionCapacityMin).max(LIMITS.divisionCapacityMax).optional(),
      active: z.boolean().optional(),
      autoAllocationEnabled: z.boolean().optional(),
      autoAllocationOrder: z.number().int().min(1).max(999).optional(),
    })
    .strict(),
);

export const divisionLeaderSchema = z.object({ playerId: z.number().int().positive() }).strict();
export const divisionLeadershipSchema = z
  .object({ playerIds: z.array(z.number().int().positive()).max(2, "No máximo 2 Subadministradores por divisão.") })
  .strict();
export const divisionDeactivateSchema = z.object({ mode: z.enum(["MANUAL", "AUTO"]) }).strict();

export const divisionMoveSchema = z
  .object({
    toDivisionId: z.number().int().positive().nullable(),
    playerIds: z.array(z.number().int().positive()).min(1, "Selecione ao menos um integrante.").max(LIMITS.moveMax),
    preview: z.boolean().optional(),
  })
  .strict()
  .refine((v) => new Set(v.playerIds).size === v.playerIds.length, "Há integrantes repetidos.");

// ---------------------------------------------------------------------------
// Fundador e bot
// ---------------------------------------------------------------------------

export const adminFieldsSchema = z
  .object({
    fields: z
      .array(z.enum(ADMIN_FIELDS))
      .max(ADMIN_FIELDS.length)
      .refine((a) => new Set(a).size === a.length, "Campos repetidos."),
  })
  .strict();

// ---------------------------------------------------------------------------
// Vínculo Discord e API do bot
// ---------------------------------------------------------------------------

export { LINK_CODE_ALPHABET };
export const linkCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(new RegExp(`^[${LINK_CODE_ALPHABET}]{${LIMITS.linkCodeLength}}$`), "Código inválido.");

/** O ID do Discord só é validado nas rotas do bot (vem de interaction.user.id). Nunca de um formulário do jogador. */
export const discordSnowflakeSchema = z.string().regex(/^[0-9]{17,20}$/, "ID do Discord inválido.");

/** Incluir depois o contato que faltava: um bloco completo por vez (Discord OU WhatsApp), com a senha da conta. */
export const addContactSchema = z
  .object({
    key: keySchema,
    discordDisplay: optionalTrimmed,
    discordUsername: optionalTrimmed,
    whatsappName: optionalTrimmed,
    whatsappNumber: optionalTrimmed,
  })
  .strict()
  .superRefine((v, ctx) => {
    const comm = deriveCommPlatform(v);
    if (comm === "BOTH")
      ctx.addIssue({ code: "custom", path: [CONTACTS_PATH], message: "Informe um contato por vez." });
    else if (!comm) ctx.addIssue({ code: "custom", path: [CONTACTS_PATH], message: CONTACTS_REQUIRED_MESSAGE });
    else checkContacts({ ...v, commPlatform: comm }, ctx);
  });
export type AddContactBody = z.infer<typeof addContactSchema>;

/** A equipe troca o Discord de um membro: os dois campos do Discord, sem mexer em mais nada. */
export const staffDiscordChangeSchema = z
  .object({ discordDisplay: optionalTrimmed, discordUsername: optionalTrimmed })
  .strict()
  .superRefine((v, ctx) => checkContacts({ commPlatform: "DISCORD", ...v }, ctx));
export type StaffDiscordChangeBody = z.infer<typeof staffDiscordChangeSchema>;

const base64UrlSchema = (min: number, max: number) =>
  z
    .string()
    .min(min)
    .max(max)
    .regex(/^[A-Za-z0-9_-]+$/);

/** Inscrição push de um aparelho (vem do navegador). O endereço precisa ser https. */
export const pushSubscribeSchema = z
  .object({
    endpoint: z
      .string()
      .max(600)
      .refine((v) => {
        try {
          return new URL(v).protocol === "https:";
        } catch {
          return false;
        }
      }, "Endereço inválido."),
    keys: z.object({ p256dh: base64UrlSchema(80, 100), auth: base64UrlSchema(20, 32) }).strict(),
  })
  .strict();
export type PushSubscribeBody = z.infer<typeof pushSubscribeSchema>;
export const pushUnsubscribeSchema = z.object({ endpoint: z.string().max(600) }).strict();

export const unlinkDiscordSchema = z.object({ key: keySchema }).strict();

export const botLinkCompleteSchema = z.object({ code: linkCodeSchema, discordUserId: discordSnowflakeSchema }).strict();

export const botJobsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(LIMITS.botJobBatch).default(LIMITS.botJobBatch),
  botId: z.string().trim().min(1).max(40).default("bot"),
});
export const botJobCompleteSchema = z
  .object({
    leaseToken: z.string().min(8).max(64),
    /** Só na criação da estrutura de uma divisão: os IDs que o bot criou no Discord. */
    result: z
      .object({
        categoryId: snowflakeSchema,
        chatChannelId: snowflakeSchema,
        voiceChannelId: snowflakeSchema,
        memberRoleId: snowflakeSchema,
        subadminRoleId: snowflakeSchema,
      })
      .strict()
      .optional(),
  })
  .strict();
export const botJobFailSchema = z
  .object({ leaseToken: z.string().min(8).max(64), errorCode: z.enum(DISCORD_ERROR_CODES) })
  .strict();

export const botHeartbeatSchema = z
  .object({
    startedAt: z.number().int().positive(),
    version: z.string().trim().max(32),
    state: z.enum(["READY", "DEGRADED", "STOPPING"]),
    guildId: discordSnowflakeSchema,
    errorCode: z.enum(DISCORD_ERROR_CODES).optional(),
  })
  .strict();

/** Eventos observados no Discord (entrada, saída, cargo ganho). Sem texto livre nem dados de contato. */
export const botEventSchema = z.discriminatedUnion("type", [
  z
    .object({ type: z.literal("ROLE_GAINED"), discordUserId: discordSnowflakeSchema, roleKey: z.string().max(40) })
    .strict(),
  z
    .object({
      type: z.literal("RECRUITMENT_STARTED"),
      discordUserId: discordSnowflakeSchema,
      hadCommunityRole: z.boolean(),
    })
    .strict(),
  z.object({ type: z.literal("MEMBER_LEFT"), discordUserId: discordSnowflakeSchema }).strict(),
]);

export const discordRetrySchema = z.object({ jobId: z.number().int().positive().optional() }).strict();
