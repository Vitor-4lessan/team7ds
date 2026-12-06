import { useCallback, useEffect, useRef, useState } from "react";
import { scrambleFrame } from "@/lib/fx/scramble";
import { useFinePointer, useReducedMotion } from "@/lib/media";

const DURATION_MS = 160;

/** Embaralhar caracteres (160 ms) ao passar o mouse: só ponteiro fino e sem movimento reduzido. O texto real fica num trecho só para leitores de tela. */
export function useScramble(text: string): { shown: string; start: () => void } {
  const fine = useFinePointer();
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(text);
  const raf = useRef(0);

  useEffect(() => {
    setShown(text);
    return () => cancelAnimationFrame(raf.current);
  }, [text]);

  const start = useCallback(() => {
    if (!fine || reduced) return;
    cancelAnimationFrame(raf.current);
    const t0 = performance.now();
    const step = (now: number) => {
      const p = (now - t0) / DURATION_MS;
      setShown(p >= 1 ? text : scrambleFrame(text, p));
      if (p < 1) raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
  }, [fine, reduced, text]);

  return { shown, start };
}

export function ScrambleText({ text, shown }: { text: string; shown: string }) {
  // O texto real fica para leitores de tela (nome acessível do link); o embaralhado é só visual.
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">{shown}</span>
    </>
  );
}
