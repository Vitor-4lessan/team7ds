// Rolagem suave escrita à mão (sem biblioteca):
//  1) `scrollToId` / `scrollToY`: desce devagar, com easing, até uma seção (os botões da página inicial);
//  2) `installSmoothWheel`: roda do mouse com inércia ("scroll fluido"), só com mouse e sem movimento reduzido.
// Não há `scroll-snap` na página: o encaixe do navegador puxava a rolagem no fim da animação (um salto visível).

import { matchesReducedMotion } from "./media";

const root = () => document.documentElement;
const prefersReduced = matchesReducedMotion;
const maxScroll = () => Math.max(0, root().scrollHeight - window.innerHeight);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const easeInOutCubic = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

let animRaf = 0;
let animCancel: (() => void) | null = null;
/** Anima a rolagem; qualquer entrada do usuário (roda, toque, teclas) cancela. */
export function scrollToY(targetY: number, options: { duration?: number; onDone?: () => void } = {}): void {
  cancelAnimation();
  const from = window.scrollY;
  const to = clamp(Math.round(targetY), 0, maxScroll());
  if (prefersReduced() || Math.abs(to - from) < 2) {
    window.scrollTo(0, to);
    options.onDone?.();
    return;
  }
  const duration = options.duration ?? clamp(520 + Math.abs(to - from) * 0.55, 700, 1500);
  const started = performance.now();
  const stop = () => {
    cancelAnimationFrame(animRaf);
    animRaf = 0;
    animCancel = null;
    for (const ev of ["wheel", "touchstart", "keydown", "pointerdown"] as const)
      window.removeEventListener(ev, userInput);
  };
  const userInput = () => stop();
  const tick = (now: number) => {
    const t = clamp((now - started) / duration, 0, 1);
    window.scrollTo(0, from + (to - from) * easeInOutCubic(t));
    if (t < 1) animRaf = requestAnimationFrame(tick);
    else {
      window.scrollTo(0, to);
      stop();
      options.onDone?.();
    }
  };
  for (const ev of ["wheel", "touchstart", "keydown", "pointerdown"] as const)
    window.addEventListener(ev, userInput, { passive: true });
  animCancel = stop;
  animRaf = requestAnimationFrame(tick);
}

function cancelAnimation(): void {
  animCancel?.();
}

/**
 * Rola até o elemento com esse id, deixando-o logo abaixo do cabeçalho fixo. Ao chegar, move o foco para o
 * título da seção (`[data-focus-target]` ou o próprio elemento), para quem navega por teclado ou leitor de tela.
 */
export function scrollToId(id: string, offset = headerHeight()): boolean {
  const el = document.getElementById(id);
  if (!el) return false;
  scrollToY(el.getBoundingClientRect().top + window.scrollY - offset, {
    onDone: () => {
      const target = el.querySelector<HTMLElement>("[data-focus-target]") ?? el;
      if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
      target.focus({ preventScroll: true });
    },
  });
  return true;
}

function headerHeight(): number {
  const h = document.querySelector("header");
  return h ? Math.round(h.getBoundingClientRect().height) : 56;
}

/** Elementos com rolagem própria (listas, menus, diálogos) mantêm a rolagem nativa. */
function hasOwnScroll(start: EventTarget | null): boolean {
  let el = start instanceof Element ? start : null;
  for (let depth = 0; el && el !== document.body && el !== root() && depth < 14; depth++, el = el.parentElement) {
    if (el.hasAttribute("data-no-smooth") || el.getAttribute("role") === "dialog" || el.getAttribute("role") === "menu")
      return true;
    const cs = getComputedStyle(el);
    if ((cs.overflowY === "auto" || cs.overflowY === "scroll") && el.scrollHeight > el.clientHeight + 1) return true;
  }
  return false;
}

/**
 * Roda do mouse com inércia. Devolve a função que desfaz tudo. Não age com movimento reduzido, sem mouse,
 * com Ctrl/⌘ (zoom), com rolagem horizontal, dentro de áreas roláveis próprias nem com a rolagem travada por um diálogo.
 * Deslocamentos pequenos (touchpad, que já tem inércia própria) ficam com o navegador, a não ser que a animação já esteja rolando.
 */
export function installSmoothWheel(): () => void {
  if (typeof window === "undefined") return () => undefined;
  if (prefersReduced() || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) return () => undefined;
  let target = window.scrollY;
  let current = window.scrollY;
  let raf = 0;
  let last = 0;

  const stop = () => {
    cancelAnimationFrame(raf);
    raf = 0;
  };
  const loop = (now: number) => {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    current += (target - current) * (1 - Math.exp(-dt * 9));
    if (Math.abs(target - current) < 0.6) {
      current = target;
      window.scrollTo(0, current);
      raf = 0;
      return;
    }
    window.scrollTo(0, current);
    raf = requestAnimationFrame(loop);
  };
  const onWheel = (e: WheelEvent) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey) return;
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    if (document.body.hasAttribute("data-scroll-locked") || hasOwnScroll(e.target)) return;
    const dy = e.deltaMode === 1 ? e.deltaY * 34 : e.deltaMode === 2 ? e.deltaY * window.innerHeight : e.deltaY;
    if (!raf && Math.abs(dy) < 40) return; // touchpad: nativo
    cancelAnimation();
    e.preventDefault();
    if (!raf) {
      current = window.scrollY;
      target = current;
      last = performance.now();
      raf = requestAnimationFrame(loop);
    }
    target = clamp(target + dy, 0, maxScroll());
  };
  const onKeyOrDrag = () => {
    if (raf) stop();
  };
  window.addEventListener("wheel", onWheel, { passive: false });
  window.addEventListener("keydown", onKeyOrDrag, { passive: true });
  window.addEventListener("pointerdown", onKeyOrDrag, { passive: true });
  return () => {
    window.removeEventListener("wheel", onWheel);
    window.removeEventListener("keydown", onKeyOrDrag);
    window.removeEventListener("pointerdown", onKeyOrDrag);
    stop();
  };
}
