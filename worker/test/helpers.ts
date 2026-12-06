import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { createApp } from "../app";
import { deriveKey } from "../../shared/kdf";

export const BASE = "https://t7ds.test";
const app = createApp();

export interface Res<T = any> {
  status: number;
  json: T;
  headers: Headers;
  setCookie: string | null;
}

export class Client {
  cookie = "";
  constructor(public ip = "203.0.113.10") {}

  async call<T = any>(
    method: string,
    path: string,
    body?: unknown,
    opts: { origin?: string | null; headers?: Record<string, string>; rawBody?: string } = {},
  ): Promise<Res<T>> {
    const headers: Record<string, string> = { "cf-connecting-ip": this.ip, ...(opts.headers ?? {}) };
    if (this.cookie) headers.cookie = this.cookie;
    if (opts.origin !== null) headers.origin = opts.origin ?? BASE;
    let payload: string | undefined = opts.rawBody;
    if (body !== undefined) {
      headers["content-type"] = "application/json";
      payload = JSON.stringify(body);
    } else if (opts.rawBody !== undefined) headers["content-type"] = "application/json";
    const ctx = createExecutionContext();
    const res = await app.fetch(new Request(`${BASE}${path}`, { method, headers, body: payload }), env, ctx);
    await waitOnExecutionContext(ctx);
    const setCookie = res.headers.get("set-cookie");
    if (setCookie) {
      const [pair] = setCookie.split(";");
      if (pair && /Max-Age=0/i.test(setCookie)) this.cookie = "";
      else if (pair) this.cookie = pair;
    }
    const text = await res.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = text;
    }
    return { status: res.status, json, headers: res.headers, setCookie };
  }

  get = <T = any>(path: string) => this.call<T>("GET", path);
  post = <T = any>(path: string, body?: unknown) => this.call<T>("POST", path, body ?? {});
  put = <T = any>(path: string, body?: unknown) => this.call<T>("PUT", path, body ?? {});
  patch = <T = any>(path: string, body?: unknown) => this.call<T>("PATCH", path, body ?? {});
  del = <T = any>(path: string) => this.call<T>("DELETE", path);
}

export const PASSWORD = "uma frase longa e segura 123";
export const keyFor = (uid: string, password = PASSWORD) => deriveKey(password, uid, 1000);

export interface ApplyOptions {
  comm?: "WHATSAPP" | "DISCORD" | "BOTH";
  game?: "PC" | "MOBILE" | "BOTH";
  nick?: string;
  name?: string;
  age?: number;
  password?: string;
}

export async function applyBody(uid: string, o: ApplyOptions = {}) {
  const comm = o.comm ?? "WHATSAPP";
  const body: Record<string, unknown> = {
    name: o.name ?? `Nome ${uid}`,
    age: o.age ?? 20,
    gamePlatform: o.game ?? "PC",
    commPlatform: comm,
    nick: o.nick ?? `nick${uid}`.slice(0, 12), // o nick vai de 3 a 12 caracteres
    uid,
    key: await keyFor(uid, o.password),
    website: "",
  };
  if (comm === "DISCORD" || comm === "BOTH") {
    body.discordDisplay = `disp${uid}`;
    body.discordUsername = `user${uid}`;
  }
  if (comm === "WHATSAPP" || comm === "BOTH") {
    body.whatsappName = `Zap ${uid}`;
    body.whatsappNumber = "(11) 91234-5678";
  }
  return body;
}

export async function openRecruitment(open = true) {
  await env.DB.prepare("UPDATE settings SET recruitment_open = ? WHERE id = 1")
    .bind(open ? 1 : 0)
    .run();
}

let ipCounter = 10;
/** Cadastra um jogador (recrutamento precisa estar aberto) e devolve o cliente já com sessão. */
export async function register(
  uid: string,
  o: ApplyOptions = {},
): Promise<{ client: Client; code: string; id: number }> {
  const client = new Client(`198.51.100.${ipCounter++ % 250}`);
  const res = await client.post("/api/applications", await applyBody(uid, o));
  if (res.status !== 201) throw new Error(`cadastro falhou: ${res.status} ${JSON.stringify(res.json)}`);
  return { client, code: res.json.code, id: Number(res.json.code.replace("7DS-C", "")) };
}

export async function login(uid: string, password = PASSWORD, ip = "192.0.2.7"): Promise<Client> {
  const c = new Client(ip);
  const res = await c.post("/api/auth/login", { uid, key: await keyFor(uid, password) });
  if (res.status !== 200) throw new Error(`login falhou: ${res.status}`);
  return c;
}

export async function sql(query: string, ...params: unknown[]) {
  return env.DB.prepare(query)
    .bind(...params)
    .run();
}
export async function rows<T = any>(query: string, ...params: unknown[]): Promise<T[]> {
  return (
    await env.DB.prepare(query)
      .bind(...params)
      .all<T>()
  ).results;
}
export async function one<T = any>(query: string, ...params: unknown[]): Promise<T> {
  return (await rows<T>(query, ...params))[0] as T;
}

/** Atalho de teste (equivale ao comando da seção 11): vira o Fundador (único; role ADMIN + is_founder). */
export async function makeFounder(uid: string) {
  await sql(
    `UPDATE players SET role='ADMIN', is_founder=1, member_status='ACTIVE', application_status='APPROVED',
       integration_status='CONFIRMED', member_since=strftime('%s','now')*1000
     WHERE uid=? AND NOT EXISTS (SELECT 1 FROM players WHERE is_founder=1)`,
    uid,
  );
}

export async function makeAdmin(uid: string) {
  await sql(
    `UPDATE players SET role='ADMIN', member_status='ACTIVE', application_status='APPROVED',
       integration_status='CONFIRMED', member_since=strftime('%s','now')*1000 WHERE uid=?`,
    uid,
  );
}

/** Põe links de teste nas vagas informadas (kind + posição). */
export async function setSlotLinks(spec: Array<["WHATSAPP" | "DISCORD", number]>) {
  for (const [kind, pos] of spec) {
    const host = kind === "WHATSAPP" ? "chat.whatsapp.com" : "discord.gg";
    await sql(
      "UPDATE slots SET invite_url = ? WHERE kind = ? AND position = ?",
      `https://${host}/teste${pos}`,
      kind,
      pos,
    );
  }
}

export async function slotId(kind: "WHATSAPP" | "DISCORD", position: number): Promise<number> {
  return (await one<{ id: number }>("SELECT id FROM slots WHERE kind = ? AND position = ?", kind, position)).id;
}

/** Cenário padrão: Fundador (10000001) logado, recrutamento aberto. */
export async function setupFounder() {
  await openRecruitment();
  const f = await register("10000001");
  await makeFounder("10000001");
  return f;
}

/** Concede, por exceção individual (ALLOW), permissões a um Administrador. Sem chamar nenhuma rota. */
export async function allow(uid: string, ...codes: string[]) {
  for (const code of codes)
    await sql(
      `INSERT OR REPLACE INTO admin_permission_overrides (player_id, permission_code, effect, created_at, updated_at)
       SELECT id, ?, 'ALLOW', 1, 1 FROM players WHERE uid = ?`,
      code,
      uid,
    );
}

/** Administrador com TODAS as permissões de Administrador ligadas por exceção (substitui o antigo "Moderador" nos testes de negócio). */
export async function makeFullAdmin(uid: string) {
  await makeAdmin(uid);
  const all = (await rows<{ permission_code: string }>("SELECT permission_code FROM admin_permission_defaults")).map(
    (r) => r.permission_code,
  );
  await allow(uid, ...all);
}

/** Designa a pessoa como Subadmin da divisão, com os grants informados (tudo começa desligado). */
export async function makeSubadmin(uid: string, divisionId: number, ...grants: string[]) {
  await sql(
    `UPDATE players SET member_status='ACTIVE', application_status='APPROVED', integration_status='CONFIRMED',
       member_since=strftime('%s','now')*1000 WHERE uid=? AND member_status <> 'ACTIVE'`,
    uid,
  );
  await sql(
    "INSERT INTO division_subadmins (division_id, player_id, assigned_at) SELECT ?, id, 1 FROM players WHERE uid = ?",
    divisionId,
    uid,
  );
  for (const g of grants)
    await sql(
      `INSERT INTO division_subadmin_permission_grants (division_subadmin_id, permission_code, enabled, created_at, updated_at)
       SELECT ds.id, ?, 1, 1, 1 FROM division_subadmins ds JOIN players p ON p.id = ds.player_id WHERE p.uid = ? AND ds.division_id = ?`,
      g,
      uid,
      divisionId,
    );
}

export async function makeDivision(name: string, capacity = 30, auto = 1): Promise<number> {
  await sql(
    "INSERT INTO divisions (name, capacity, active, auto_allocation_enabled) VALUES (?, ?, 1, ?)",
    name,
    capacity,
    auto,
  );
  return (await one<{ id: number }>("SELECT id FROM divisions WHERE name = ?", name)).id;
}
