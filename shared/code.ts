/** Código público do cadastro: `7DS-C` + id com 4 ou mais dígitos. Não é coluna e nunca serve para entrar. */
export function playerCode(id: number): string {
  return `7DS-C${String(id).padStart(4, "0")}`;
}

/** Inverso de `playerCode`; devolve null se o texto não tiver o formato. */
export function parsePlayerCode(code: string): number | null {
  const m = /^7DS-C(\d{4,})$/i.exec(code.trim());
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}
