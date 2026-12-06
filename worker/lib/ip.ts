import type { Context } from "hono";
import type { AppEnv } from "../env";
import { hashIp } from "./crypto";

/** IP do cliente (só o cabeçalho da Cloudflare; X-Forwarded-For é forjável e não é usado) só como HMAC; nunca guardado ou logado em claro. */
export async function clientIpHash(c: Context<AppEnv>): Promise<string> {
  const ip = c.req.header("cf-connecting-ip") ?? "local";
  return hashIp(c.env.PEPPER, ip);
}
