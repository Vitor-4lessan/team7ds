import { ApiError, errorMessage, isUncertain, NOTHING_CONFIRMED } from "@/lib/errors";
import { KdfUnsupportedError } from "@shared/kdf";

export const KDF_UNSUPPORTED = "Seu navegador não suporta a proteção de senha. Use um navegador atualizado em https.";

export interface Failure {
  message: string;
  /** Rede/5xx: não sabemos se o servidor gravou; os campos ficam como estão. */
  uncertain: boolean;
}

/** Erros de envio dos formulários de conta → texto para o `Alert` acima do botão. */
export function failureOf(e: unknown, context: "apply" | "login"): Failure {
  if (e instanceof KdfUnsupportedError) return { message: KDF_UNSUPPORTED, uncertain: false };
  if (isUncertain(e) && !(e instanceof ApiError && e.code === "RATE_LIMITED")) {
    return {
      message: context === "apply" ? "Sua inscrição ainda não foi confirmada. Tente de novo." : NOTHING_CONFIRMED,
      uncertain: true,
    };
  }
  return { message: errorMessage(e), uncertain: false };
}

/** `from` só vale se for um caminho interno (começa com `/`, não com `//`, e não volta ao login). */
export function safeFrom(from: string | null | undefined): string | null {
  if (
    !from ||
    from.length > 200 ||
    !from.startsWith("/") ||
    from.startsWith("//") ||
    from.includes("\\") ||
    from.startsWith("/login")
  )
    return null;
  return from;
}
