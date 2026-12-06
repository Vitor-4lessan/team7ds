import { useEffect, useState } from "react";
import { matchesReducedMotion } from "@/lib/media";

/** Número com contagem curta (400 ms). O valor final fica sempre disponível para leitores de tela; sem animação em movimento reduzido. */
export function CountUp({ value, className }: { value: number; className?: string }) {
  const [shown, setShown] = useState(value);
  useEffect(() => {
    if (matchesReducedMotion() || typeof requestAnimationFrame !== "function") {
      setShown(value);
      return;
    }
    let raf = 0;
    const from = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / 400);
      setShown(Math.round(from + (value - from) * (1 - (1 - p) ** 3)));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return (
    <span className={className}>
      <span className="sr-only">{value}</span>
      <span aria-hidden="true">{shown}</span>
    </span>
  );
}
