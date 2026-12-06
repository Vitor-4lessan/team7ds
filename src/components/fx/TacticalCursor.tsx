import { useEffect, useRef } from "react";
import { useFinePointer, useReducedMotion } from "@/lib/media";

const INTERACTIVE =
  "a, button, [role=button], select, label, [role=menuitem], [role=menuitemradio], [role=radio], [role=switch], [role=checkbox], input";
const TEXT_FIELD = "input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]), textarea";

/**
 * Ponto (segue sem atraso) e anel (segue com atraso suave, cresce sobre o que é clicável e encolhe ao clicar).
 * Só com ponteiro fino e sem movimento reduzido. O cursor nativo continua visível (e é temático via CSS).
 */
export default function TacticalCursor() {
  const fine = useFinePointer();
  const reduced = useReducedMotion();
  const enabled = fine && !reduced;
  const cross = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!enabled) return;
    const crossEl = cross.current;
    const ringEl = ring.current;
    if (!crossEl || !ringEl) return;
    let tx = 0;
    let ty = 0;
    let rx = 0;
    let ry = 0;
    let raf = 0;
    let started = false;
    let state = "idle";

    const loop = () => {
      rx += (tx - rx) * 0.18;
      ry += (ty - ry) * 0.18;
      ringEl.style.transform = `translate3d(${rx}px, ${ry}px, 0)`;
      raf = Math.abs(tx - rx) > 0.1 || Math.abs(ty - ry) > 0.1 ? requestAnimationFrame(loop) : 0;
    };
    const setState = (next: string) => {
      if (next === state) return;
      state = next;
      for (const el of [crossEl, ringEl]) el.firstElementChild?.setAttribute("data-state", next);
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      tx = e.clientX;
      ty = e.clientY;
      crossEl.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
      if (!started) {
        started = true;
        rx = tx;
        ry = ty;
      }
      crossEl.dataset.hidden = ringEl.dataset.hidden = "false";
      const target = e.target instanceof Element ? e.target : null;
      setState(target?.closest(TEXT_FIELD) ? "text" : target?.closest(INTERACTIVE) ? "hover" : "idle");
      if (!raf) raf = requestAnimationFrame(loop);
    };
    const hide = () => {
      crossEl.dataset.hidden = ringEl.dataset.hidden = "true";
    };
    const down = (pressed: boolean) => (e: PointerEvent) => {
      if (e.pointerType === "mouse") ringEl.firstElementChild?.setAttribute("data-down", String(pressed));
    };
    const onDown = down(true);
    const onUp = down(false);
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onDown, { passive: true });
    window.addEventListener("pointerup", onUp, { passive: true });
    document.documentElement.addEventListener("mouseleave", hide);
    window.addEventListener("blur", hide);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
      document.documentElement.removeEventListener("mouseleave", hide);
      window.removeEventListener("blur", hide);
    };
  }, [enabled]);

  if (!enabled) return null;
  return (
    <>
      <div ref={cross} className="t7-cursor" data-hidden="true" aria-hidden="true">
        <div className="t7-cursor-cross" data-state="idle" />
      </div>
      <div ref={ring} className="t7-cursor" data-hidden="true" aria-hidden="true">
        <div className="t7-cursor-ring" data-state="idle" />
      </div>
    </>
  );
}
