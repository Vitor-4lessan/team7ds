import { ApiError } from "./http-error";

/**
 * Lê o corpo da requisição como texto UTF-8 SEM nunca guardar mais que `maxBytes`.
 * Para de ler (e cancela o fluxo) assim que o limite é passado ou o prazo acaba; assim um corpo
 * enviado em pedaços, sem Content-Length, não consegue encher a memória do Worker.
 */
export async function readTextCapped(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number,
  timeoutMs: number,
): Promise<string> {
  if (!body) return "";
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    // Cancelar faz a leitura pendente terminar como "fim do fluxo".
    reader.cancel().catch(() => undefined);
  }, timeoutMs);
  try {
    for (;;) {
      let step: ReadableStreamReadResult<Uint8Array>;
      try {
        step = await reader.read();
      } catch {
        throw timedOut
          ? new ApiError("REQUEST_TIMEOUT")
          : new ApiError("VALIDATION_FAILED", { message: "Não foi possível ler o corpo da requisição." });
      }
      if (timedOut) throw new ApiError("REQUEST_TIMEOUT");
      if (step.done) break;
      total += step.value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new ApiError("PAYLOAD_TOO_LARGE");
      }
      chunks.push(step.value);
    }
  } finally {
    clearTimeout(timer);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder().decode(all);
}
