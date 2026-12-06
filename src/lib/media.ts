import { useSyncExternalStore } from "react";

/** Consulta de mídia que acompanha mudanças em tempo real (sem `window.matchMedia`, vale `false`). */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
      const m = window.matchMedia(query);
      m.addEventListener("change", notify);
      return () => m.removeEventListener("change", notify);
    },
    () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(query).matches,
    () => false,
  );
}

// Animações: já vêm LIGADAS para todo mundo (decisão D27 do dono: quem descobre o site não deve precisar achar um botão
// para ver o fundo animado), mesmo quando o sistema pede menos movimento. Quem quiser menos movimento escolhe
// "Reduzir animações" no menu de tema; a escolha fica em `t7ds-motion` = "reduced" e vale para os efeitos em JavaScript
// (fundo, cursor, rolagem suave, letras) e, pelo atributo `data-motion` do <html>, para as animações de CSS.
const MOTION_KEY = "t7ds-motion";
const motionListeners = new Set<() => void>();
function readMotionReduced(): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(MOTION_KEY) === "reduced";
  } catch {
    return false;
  }
}
let motionReduced = readMotionReduced();
function applyMotionAttr(): void {
  if (typeof document !== "undefined") document.documentElement.dataset.motion = motionReduced ? "reduced" : "full";
}
applyMotionAttr();

export function setMotionReduced(on: boolean): void {
  motionReduced = on;
  try {
    if (on) localStorage.setItem(MOTION_KEY, "reduced");
    else localStorage.removeItem(MOTION_KEY);
  } catch {
    /* sem armazenamento: vale só nesta sessão */
  }
  applyMotionAttr();
  motionListeners.forEach((l) => l());
}

/** O visitante escolheu "Reduzir animações"? (O pedido do sistema NÃO conta: ver D27.) */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    (l) => {
      motionListeners.add(l);
      return () => motionListeners.delete(l);
    },
    () => motionReduced,
    () => false,
  );
}
/** Mouse (ponteiro fino com hover): só aí valem o cursor tático e o embaralhar de letras. */
export const useFinePointer = () => useMediaQuery("(hover: hover) and (pointer: fine)");

/** Leitura pontual (fora de componentes): o visitante escolheu menos movimento? */
export function matchesReducedMotion(): boolean {
  return motionReduced;
}
