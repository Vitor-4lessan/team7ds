// Textos das mensagens automáticas. Só dados NÃO sensíveis; menções restritas (nunca @everyone/@here/cargos).
const MAX = 1900;

export const DEFAULT_TEXT = {
  SERVER_WELCOME: "Bem-vindo(a) ao servidor, {usuario}! 👋 Leia as regras e fique à vontade.",
  CLAN_WELCOME: "Bem-vindo(a) ao clã, {usuario}! 🎉 Agora você faz parte da 7DS E-SPORTS.",
  CLAN_WELCOME_2: "{usuario} é o(a) mais novo(a) integrante da 7DS E-SPORTS! Deem as boas-vindas. ⚔️",
  DIVISION_WELCOME: "{usuario} entrou na divisão! Seja bem-vindo(a), qualquer dúvida, fale com a liderança.",
  ADMIN_ROLE_NOTICE: "{usuario} agora é Administrador(a) do clã. Revise as permissões que o Fundador liberou no site.",
  SUBADMIN_ROLE_NOTICE: "{usuario} agora é Subadministrador(a) desta divisão.",
  SUBADMIN_CHAT_NOTICE: "{usuario} agora é Subadministrador(a) de uma divisão. Bem-vindo(a) ao chat dos subadmins!",
} as const;

export const render = (text: string, userId: string | null): string =>
  text.replaceAll("{usuario}", userId ? `<@${userId}>` : "alguém").slice(0, MAX);

export interface RegistrationData {
  code?: unknown;
  nick?: unknown;
  uid?: unknown;
  commPlatform?: unknown;
  at?: unknown;
}

const clean = (v: unknown): string =>
  String(v ?? "—")
    .replace(/[`*_~|<>@#]/g, "")
    .slice(0, 60);

/** Aviso à equipe: só código, apelido, UID e plataforma de comunicação (nunca nome, idade, WhatsApp ou Discord pessoal). */
export function registrationNotice(d: RegistrationData): string {
  return [
    "📥 **Novo cadastro recebido**",
    `Código: ${clean(d.code)} · Apelido: ${clean(d.nick)} · UID: ${clean(d.uid)}`,
    `Comunicação: ${clean(d.commPlatform)} · Em: ${clean(d.at)}`,
    "Decida no site (Gestão › Inscrições).",
  ].join("\n");
}
