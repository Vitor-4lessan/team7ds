import type { APIRequestContext, BrowserContext } from "@playwright/test";
import { deriveKey } from "../../shared/kdf";
import { BASE_URL, PASSWORD } from "./env";

export interface NewAccount {
  uid: string;
  nick: string;
  name?: string;
  age?: number;
  gamePlatform?: "PC" | "MOBILE" | "BOTH";
  /** WHATSAPP, DISCORD ou BOTH: define quais contatos são enviados. */
  contact?: "WHATSAPP" | "DISCORD" | "BOTH";
  password?: string;
}

/** Corpo de POST /api/applications (a senha nunca vai; só a chave derivada). */
export async function applicationBody(a: NewAccount): Promise<Record<string, unknown>> {
  const contact = a.contact ?? "DISCORD";
  const body: Record<string, unknown> = {
    name: a.name ?? `Teste ${a.nick}`,
    age: a.age ?? 21,
    gamePlatform: a.gamePlatform ?? "PC",
    commPlatform: contact,
    nick: a.nick,
    uid: a.uid,
    key: await deriveKey(a.password ?? PASSWORD, a.uid),
    website: "",
  };
  if (contact !== "WHATSAPP") {
    body.discordDisplay = `${a.nick}`;
    body.discordUsername = `${a.nick.toLowerCase()}.${a.uid.slice(-2)}`;
  }
  if (contact !== "DISCORD") {
    body.whatsappName = a.nick;
    body.whatsappNumber = `1198${a.uid.slice(-7)}`;
  }
  return body;
}

/** Cadastra uma conta pela API (atalho de preparação; os testes de tela usam o formulário de verdade). */
export async function registerApi(a: NewAccount): Promise<{ status: number; json: unknown }> {
  const res = await fetch(`${BASE_URL}/api/applications`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: BASE_URL },
    body: JSON.stringify(await applicationBody(a)),
    signal: AbortSignal.timeout(20_000), // servidor travado → erro claro em 20 s, não um silêncio de 90 s
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

/** Entra pela API e deixa a sessão (cookie) valendo para todas as páginas deste contexto do navegador. */
export async function loginApi(
  context: BrowserContext | { request: APIRequestContext },
  uid: string,
  password = PASSWORD,
) {
  const res = await context.request.post(`${BASE_URL}/api/auth/login`, {
    data: { uid, key: await deriveKey(password, uid) },
    headers: { origin: BASE_URL },
  });
  if (!res.ok()) throw new Error(`Login pela API falhou para ${uid}: HTTP ${res.status()}`);
}
