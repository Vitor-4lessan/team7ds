import { ApiError } from "../lib/http-error";

function messageOf(e: unknown): string {
  const parts: string[] = [];
  let cur: unknown = e;
  for (let i = 0; i < 4 && cur; i++) {
    if (cur instanceof Error) {
      parts.push(cur.message);
      cur = (cur as { cause?: unknown }).cause;
    } else {
      parts.push(String(cur));
      break;
    }
  }
  return parts.join(" | ");
}

/**
 * Mapa de erros do banco -> erros da API. Nunca devolve texto do banco.
 * UNIQUE players.uid -> UID_TAKEN; DIVISION_FULL -> CAPACITY_EXCEEDED;
 * CHECK da guarda e demais UNIQUE -> STATE_CHANGED; o resto -> INTERNAL_ERROR.
 */
export function mapDbError(e: unknown): Error {
  if (e instanceof ApiError) return e;
  const msg = messageOf(e);
  if (/UNIQUE constraint failed: players\.uid/i.test(msg) || /players_uid_unique/i.test(msg))
    return new ApiError("UID_TAKEN");
  if (msg.includes("DIVISION_FULL")) return new ApiError("CAPACITY_EXCEEDED");
  if (msg.includes("DIVISION_INACTIVE"))
    return new ApiError("CONFLICT", { message: "A divisão está desativada e não recebe integrantes." });
  if (msg.includes("DIVISION_MEMBER_REQUIRED"))
    return new ApiError("CONFLICT", { message: "Só membros ativos ou inativos podem ter divisão." });
  if (msg.includes("CAPACITY_BELOW_MEMBERS"))
    return new ApiError("CONFLICT", { message: "A capacidade não pode ficar abaixo do número de integrantes." });
  if (msg.includes("LEADER_LIMIT"))
    return new ApiError("CONFLICT", {
      message: "A divisão já tem 2 Subadministradores. Retire um antes de designar outro.",
    });
  if (msg.includes("LEADER_NOT_ELIGIBLE"))
    return new ApiError("CONFLICT", { message: "Esta pessoa não pode ser designada (conta banida)." });
  if (msg.includes("FOUNDER_PROTECTED"))
    return new ApiError("FORBIDDEN", { message: "O Fundador não pode ser alterado pelo site." });
  if (msg.includes("NOT_A_PLAIN_ADMIN"))
    return new ApiError("CONFLICT", {
      message: "Só Administradores (que não sejam o Fundador) têm exceções de permissão.",
    });
  if (msg.includes("ALREADY_HAS_DIVISION"))
    return new ApiError("CONFLICT", { message: "A pessoa já está em uma divisão." });
  if (msg.includes("WAITLIST_NOT_ELIGIBLE"))
    return new ApiError("CONFLICT", { message: "Esta pessoa não pode entrar na espera de divisão." });
  if (msg.includes("BAN_REQUEST_FINAL")) return new ApiError("STATE_CHANGED");
  if (msg.includes("SELF_REVIEW"))
    return new ApiError("FORBIDDEN", { message: "Você não pode decidir o seu próprio pedido." });
  if (/UNIQUE constraint failed: players\.discord_user_id/i.test(msg) || /players_discord_user_unique/i.test(msg))
    return new ApiError("CONFLICT", { message: "Este Discord já está vinculado a outra conta." });
  if (/FOREIGN KEY constraint failed/i.test(msg))
    return new ApiError("CONFLICT", { message: "Há registros ligados a este item; ele não pode ser removido." });
  if (/CHECK constraint failed: guard/i.test(msg) || /guard_ok_ck/i.test(msg)) return new ApiError("STATE_CHANGED");
  if (/UNIQUE constraint failed/i.test(msg)) return new ApiError("STATE_CHANGED");
  return new ApiError("INTERNAL_ERROR");
}
