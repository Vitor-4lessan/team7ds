const CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

/** Quadro do efeito "embaralhar": o começo já resolvido e o resto trocado por caracteres aleatórios (espaços e pontuação ficam). */
export function scrambleFrame(text: string, progress: number, rand: () => number = Math.random): string {
  const resolved = Math.floor(Math.min(1, Math.max(0, progress)) * text.length);
  let out = text.slice(0, resolved);
  for (const ch of text.slice(resolved))
    out += /[A-Za-zÀ-ÿ0-9]/.test(ch) ? CHARS.charAt(Math.floor(rand() * CHARS.length)) : ch;
  return out;
}
