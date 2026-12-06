import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setMotionReduced } from "@/lib/media";
import { setMedia } from "@/test/utils";
import BackgroundFx from "./BackgroundFx";
import TacticalCursor from "./TacticalCursor";
import { GlitchText } from "./GlitchText";

const fakeCtx = () => ({
  setTransform: vi.fn(),
  clearRect: vi.fn(),
  fill: vi.fn(),
  stroke: vi.fn(),
  beginPath: vi.fn(),
  rect: vi.fn(),
  moveTo: vi.fn(),
  lineTo: vi.fn(),
  arc: vi.fn(),
  fillRect: vi.fn(),
  createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
  lineCap: "butt",
  globalAlpha: 1,
  globalCompositeOperation: "",
  fillStyle: "",
  strokeStyle: "",
  lineWidth: 1,
});

describe("efeitos", () => {
  afterEach(() => setMotionReduced(false));

  it("BackgroundFx monta sem lançar em jsdom (sem canvas 2D) e é decorativo", () => {
    const { container } = render(<BackgroundFx />);
    const canvas = container.querySelector("canvas")!;
    expect(canvas).toHaveAttribute("aria-hidden", "true");
    expect(canvas.tabIndex).toBe(-1);
  });

  it("BackgroundFx em movimento reduzido desenha um único quadro e não abre laço de animação", () => {
    setMotionReduced(true); // o visitante escolheu "Reduzir animações" (o pedido do sistema não conta: D27)
    const ctx = fakeCtx();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
    const raf = vi.spyOn(window, "requestAnimationFrame");
    render(<BackgroundFx />);
    expect(ctx.clearRect).toHaveBeenCalledTimes(1);
    expect(raf).not.toHaveBeenCalled();
  });

  it("quadro estático desenha traços finos (minimalistas), porém visíveis: opacidade ≥ 0,4 e espessura ≥ 0,6 px", () => {
    setMotionReduced(true); // o visitante escolheu "Reduzir animações" (o pedido do sistema não conta: D27)
    const widths: number[] = [];
    const alphas: number[] = [];
    const ctx = fakeCtx();
    const raw = ctx as unknown as { lineWidth: number; globalAlpha: number; stroke: () => void };
    raw.stroke = vi.fn(() => {
      widths.push(raw.lineWidth);
      alphas.push(raw.globalAlpha);
    });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
    render(<BackgroundFx />);
    expect(raw.stroke).toHaveBeenCalled();
    expect(Math.max(...widths)).toBeGreaterThanOrEqual(0.6);
    expect(Math.max(...widths)).toBeLessThanOrEqual(1.2); // D25: fino, nunca grosso
    expect(Math.max(...alphas)).toBeGreaterThanOrEqual(0.4);
  });

  it("BackgroundFx com movimento liberado abre o laço de animação e o encerra ao desmontar", () => {
    const ctx = fakeCtx();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
    const raf = vi.spyOn(window, "requestAnimationFrame").mockReturnValue(7);
    const cancel = vi.spyOn(window, "cancelAnimationFrame");
    const { unmount } = render(<BackgroundFx />);
    expect(raf).toHaveBeenCalled();
    unmount();
    expect(cancel).toHaveBeenCalled();
  });

  it("TacticalCursor só monta com ponteiro fino e sem movimento reduzido", () => {
    setMedia(() => false); // toque: sem hover
    expect(render(<TacticalCursor />).container.querySelector(".t7-cursor")).toBeNull();

    setMedia((q) => q.includes("hover: hover") || q.includes("pointer: fine")); // mouse
    const fine = render(<TacticalCursor />);
    expect(fine.container.querySelectorAll(".t7-cursor")).toHaveLength(2);
    expect(fine.container.querySelector(".t7-cursor")).toHaveAttribute("aria-hidden", "true");
    fine.unmount();

    setMotionReduced(true);
    setMedia(() => true); // mouse, mas escolheu menos movimento
    expect(render(<TacticalCursor />).container.querySelector(".t7-cursor")).toBeNull();
  });

  it("GlitchText duplica o texto só em cópias aria-hidden; em movimento reduzido não dispara", () => {
    setMotionReduced(true); // o visitante escolheu "Reduzir animações" (o pedido do sistema não conta: D27)
    const { container } = render(<GlitchText onLoad>7DS</GlitchText>);
    expect(container.querySelectorAll("[aria-hidden='true']")).toHaveLength(2);
    expect(container.querySelector(".is-glitching")).toBeNull();
  });

  it("D27: mesmo com o sistema pedindo menos movimento, o fundo já vem animado (laço aberto)", () => {
    setMedia((q) => q.includes("prefers-reduced-motion: reduce"));
    const ctx = fakeCtx();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
    const raf = vi.spyOn(window, "requestAnimationFrame").mockReturnValue(9);
    render(<BackgroundFx />);
    expect(raf).toHaveBeenCalled();
  });
});
