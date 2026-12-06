import { Crosshair } from "@/components/hud/Crosshair";

const MARKS: Array<{ left: string; top: string; delay: string }> = [
  { left: "8%", top: "22%", delay: "0s" },
  { left: "86%", top: "16%", delay: "-4s" },
  { left: "18%", top: "68%", delay: "-8s" },
  { left: "74%", top: "58%", delay: "-2s" },
  { left: "46%", top: "84%", delay: "-11s" },
  { left: "92%", top: "82%", delay: "-6s" },
];

/** Névoa vermelha, grade HUD de 64 px e marcas "+" à deriva. Tudo decorativo, atrás do conteúdo. */
export function HudBackdrop({ marks = true }: { marks?: boolean }) {
  return (
    <>
      <div aria-hidden="true" className="t7-fx-layer t7-bg-tint" />
      <div aria-hidden="true" className="t7-fx-layer t7-hudgrid" />
      {marks ? (
        <div aria-hidden="true" className="t7-fx-layer hidden sm:block" style={{ zIndex: 0 }}>
          {MARKS.map((m) => (
            <span
              key={m.left + m.top}
              className="t7-mark"
              style={{ left: m.left, top: m.top, animationDelay: m.delay }}
            >
              <Crosshair size={12} />
            </span>
          ))}
        </div>
      ) : null}
    </>
  );
}
