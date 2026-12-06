// Fundo animado "antigravity": traços luminosos num campo de fluxo suave (sem divergência) com deriva para cima
// (com mouse) ou em correntes regulares da esquerda para a direita (sem mouse),
// 3 planos de profundidade e REAÇÃO FORTE AO MOUSE: perto do ponteiro os traços formam um vórtice em volta de um
// anel, são arrastados pelo movimento do mouse e explodem para fora no clique. Escrito à mão, sem biblioteca.

export type Level = 0 | 1 | 2;

// Minimalista: poucos traços, finos e discretos (antes eram até 280, com 2,7 px e um halo largo em volta de cada um).
export const LEVELS = [
  { count: 44, fps: 30 },
  { count: 76, fps: 60 },
  { count: 110, fps: 60 },
] as const;
/** Modo econômico: quando nem o nível baixo consegue acompanhar, em vez de parar o fundo ele continua com bem menos traços. */
const LITE = { count: 24, fps: 20 } as const;
const MAX = 110;
/** Comprimento mínimo do traço, espessura, opacidade, velocidade do fluxo e quanto cada plano reage ao ponteiro. */
const DEPTHS = [
  { len: 5, width: 0.6, alpha: 0.4, speed: 0.55, pull: 0.6 },
  { len: 8, width: 0.8, alpha: 0.58, speed: 1, pull: 0.9 },
  { len: 12, width: 1, alpha: 0.78, speed: 1.7, pull: 1.2 },
] as const;
const LIGHT_ALPHA = [0.34, 0.46, 0.6] as const;
const POINTER_RADIUS = 300;
const RING_RADIUS = 96;
const GLOW_RADIUS = 230;
const IDLE_MS = 2800;
const BURST_MS = 700;
// Quadros lentos: média acima de 34 ms por 45 quadros desce um nível; no nível baixo entra no modo econômico (poucos traços,
// 20 quadros por segundo) e só pára se nem assim der (média acima de 120 ms): o fundo nunca "morre" por causa de um soluço.
const SLOW_FRAME_MS = 34;
const FREEZE_FRAME_MS = 120;
const SLOW_WINDOW = 45;

/** Largura da janela (e CPU) → nível inicial: alto ≥ 1280 px, médio ≥ 768 px, baixo abaixo disso. */
export function levelFor(width: number, cores = 4): Level {
  let level: Level = width >= 1280 ? 2 : width >= 768 ? 1 : 0;
  if (cores <= 2 && level > 0) level = (level - 1) as Level;
  return level;
}

/** "#ff2c32", "rgb(255, 44, 50)" ou "rgba(…)" → "255,44,50" (para montar rgba() com opacidade). */
export function rgbTriplet(color: string, fallback = "255,44,50"): string {
  const c = color.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c);
  if (hex) {
    let h = hex[1] ?? "";
    if (h.length === 3) h = h.replace(/./g, (x) => x + x);
    return `${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)}`;
  }
  const rgb = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/i.exec(c);
  return rgb ? `${rgb[1]},${rgb[2]},${rgb[3]}` : fallback;
}

export interface FlowOptions {
  reducedMotion: boolean;
  /** Ponteiro move as partículas (só mouse, sem movimento reduzido). */
  interactive: boolean;
  /** Áreas da equipe: nível baixo fixo. */
  staff: boolean;
}

export class FlowField {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly x = new Float32Array(MAX);
  private readonly y = new Float32Array(MAX);
  private readonly vx = new Float32Array(MAX);
  private readonly vy = new Float32Array(MAX);
  private readonly z = new Uint8Array(MAX);
  private readonly spark = new Uint8Array(MAX);
  private w = 0;
  private h = 0;
  private dpr = 1;
  private level: Level;
  private lite = false;
  private raf = 0;
  private last = 0;
  private t = 0;
  private frozen = false;
  private visible = true;
  private slowSum = 0;
  private slowCount = 0;
  // Ponteiro: posição real, posição suavizada, velocidade suavizada e "influência" (0 = parado há tempo, 1 = ativo).
  private px = -9999;
  private py = -9999;
  private sx = -9999;
  private sy = -9999;
  private pvx = 0;
  private pvy = 0;
  private infl = 0;
  private lastMove = 0;
  private bx = 0;
  private by = 0;
  private burst = 0;
  private readonly cleanups: Array<() => void> = [];
  private red = "255,44,50";
  private ember = "255,106,43";
  private dark = true;

  private constructor(
    private readonly canvas: HTMLCanvasElement,
    ctx: CanvasRenderingContext2D,
    private readonly opts: FlowOptions,
  ) {
    this.ctx = ctx;
    this.level = opts.staff ? 0 : levelFor(window.innerWidth, navigator.hardwareConcurrency || 4);
  }

  /** Devolve `null` quando não há canvas 2D (jsdom, navegador sem suporte): nada é desenhado e nada lança. */
  static create(canvas: HTMLCanvasElement, opts: FlowOptions): FlowField | null {
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext("2d");
    } catch {
      ctx = null;
    }
    if (!ctx) return null;
    const ff = new FlowField(canvas, ctx, opts);
    ff.init();
    return ff;
  }

  private init(): void {
    this.readColors();
    this.resize();
    this.seed();
    const on = <K extends keyof WindowEventMap>(target: Window, type: K, fn: (e: WindowEventMap[K]) => void) => {
      target.addEventListener(type, fn as EventListener, { passive: true });
      this.cleanups.push(() => target.removeEventListener(type, fn as EventListener));
    };
    on(window, "resize", () => {
      this.resize();
      if (this.opts.reducedMotion || this.frozen) this.drawStatic();
    });
    if (this.opts.reducedMotion) {
      this.drawStatic();
      return;
    }
    const onVisibility = () => (document.hidden ? this.pause() : this.resume());
    document.addEventListener("visibilitychange", onVisibility);
    this.cleanups.push(() => document.removeEventListener("visibilitychange", onVisibility));
    if (this.opts.interactive) {
      on(window, "pointermove", (e) => {
        if (e.pointerType !== "mouse") return;
        this.px = e.clientX;
        this.py = e.clientY;
        this.lastMove = performance.now();
        if (this.sx < -999) {
          this.sx = this.px;
          this.sy = this.py;
        }
        // Voltou a mexer depois de congelar: acorda o laço (o congelamento só vale enquanto ninguém interage).
        if (this.frozen) {
          this.frozen = false;
          this.resume();
        }
      });
      on(window, "pointerdown", (e) => {
        if (e.pointerType !== "mouse") return;
        this.bx = e.clientX;
        this.by = e.clientY;
        this.burst = 1;
      });
      const out = () => {
        this.px = this.py = -9999;
        this.lastMove = 0;
      };
      document.documentElement.addEventListener("mouseleave", out);
      this.cleanups.push(() => document.documentElement.removeEventListener("mouseleave", out));
    }
    if (typeof IntersectionObserver === "function") {
      const io = new IntersectionObserver((entries) => {
        this.visible = entries.some((en) => en.isIntersecting);
        if (this.visible) this.resume();
        else this.pause();
      });
      io.observe(this.canvas);
      this.cleanups.push(() => io.disconnect());
    }
    const mo = new MutationObserver(() => {
      this.readColors();
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    this.cleanups.push(() => mo.disconnect());
    this.resume();
  }

  private readColors(): void {
    const cs = getComputedStyle(document.documentElement);
    this.red = rgbTriplet(cs.getPropertyValue("--red"), this.red);
    this.ember = rgbTriplet(cs.getPropertyValue("--ember"), this.ember);
    this.dark = document.documentElement.dataset.theme !== "light";
  }

  private resize(): void {
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this.canvas.width = Math.floor(this.w * this.dpr);
    this.canvas.height = Math.floor(this.h * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  private seed(): void {
    for (let i = 0; i < MAX; i++) {
      this.x[i] = Math.random() * this.w;
      this.y[i] = Math.random() * this.h;
      this.vx[i] = 0;
      this.vy[i] = 0;
      this.z[i] = i % 3;
      this.spark[i] = i % 7 === 0 ? 1 : 0;
    }
  }

  private pause(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private resume(): void {
    if (this.raf || this.frozen || document.hidden || !this.visible || this.opts.reducedMotion) return;
    this.last = 0;
    this.raf = requestAnimationFrame(this.frame);
  }

  private readonly frame = (now: number): void => {
    this.raf = 0;
    if (this.last === 0) this.last = now;
    const elapsed = now - this.last;
    const minGap = 1000 / this.profile.fps - 1;
    if (elapsed < minGap) {
      this.raf = requestAnimationFrame(this.frame);
      return;
    }
    this.last = now;
    const dt = Math.min(elapsed, 100) / 1000;
    this.t += dt * 1000;
    this.step(dt, now);
    this.draw();
    this.protect(Math.min(elapsed, 100));
    if (!this.frozen) this.raf = requestAnimationFrame(this.frame);
  };

  private get profile(): { count: number; fps: number } {
    return this.lite ? LITE : LEVELS[this.level];
  }

  /** Autoproteção: quadros lentos descem um nível; no nível baixo vão ao modo econômico; só então, se ainda for ruim, pára. */
  private protect(frameMs: number): void {
    this.slowSum += frameMs;
    if (++this.slowCount < SLOW_WINDOW) return;
    const avg = this.slowSum / this.slowCount;
    this.slowSum = 0;
    this.slowCount = 0;
    if (this.level > 0) {
      if (avg > SLOW_FRAME_MS) this.level = (this.level - 1) as Level;
      return;
    }
    if (!this.lite) {
      // `elapsed` já inclui a espera do limite de quadros por segundo; só passa de 34 ms de verdade se o computador não segura.
      if (avg > SLOW_FRAME_MS + 8) this.lite = true;
      return;
    }
    if (avg > FREEZE_FRAME_MS) {
      this.frozen = true;
      this.pause();
      this.drawStatic();
    }
  }

  private step(dt: number, now: number): void {
    const n = this.profile.count;
    const a = 0.0022;
    const b = 0.0019;
    const s = this.t * 0.00022;
    const relax = 1 - Math.exp(-dt * 3);
    const relaxNear = 1 - Math.exp(-dt * 8);

    // Ponteiro: suaviza a posição, mede a velocidade e decide a influência (decai quando o mouse fica parado).
    const active = this.opts.interactive && this.px > -999 && now - this.lastMove < IDLE_MS;
    if (active) {
      const k = 1 - Math.exp(-dt * 16);
      const nx = this.sx + (this.px - this.sx) * k;
      const ny = this.sy + (this.py - this.sy) * k;
      const lp = 1 - Math.exp(-dt * 10);
      this.pvx += ((nx - this.sx) / Math.max(dt, 0.001) - this.pvx) * lp;
      this.pvy += ((ny - this.sy) / Math.max(dt, 0.001) - this.pvy) * lp;
      this.sx = nx;
      this.sy = ny;
      this.infl = Math.min(1, this.infl + dt * 4);
    } else {
      this.infl = Math.max(0, this.infl - dt * 0.9);
      this.pvx *= 0.9;
      this.pvy *= 0.9;
    }
    this.burst = Math.max(0, this.burst - (dt * 1000) / BURST_MS);
    const r2 = POINTER_RADIUS * POINTER_RADIUS;
    const burstR = POINTER_RADIUS * 1.5;
    const burstR2 = burstR * burstR;

    for (let i = 0; i < n; i++) {
      const px = this.x[i] ?? 0;
      const py = this.y[i] ?? 0;
      const depth = DEPTHS[this.z[i] ?? 0] ?? DEPTHS[1];
      const sp = depth.speed;
      // ψ = sin(a·x + s)·cos(b·y − 0,8·s); v = (∂ψ/∂y, −∂ψ/∂x): fluxo suave, sem divergência.
      const sx = Math.sin(a * px + s);
      const cx = Math.cos(a * px + s);
      const sy = Math.sin(b * py - 0.8 * s);
      const cy = Math.cos(b * py - 0.8 * s);
      let tvx = -sx * sy * b * 26000 * sp;
      let tvy = (-cx * cy * a * 26000 - 26) * sp; // deriva ascendente: gravidade invertida
      // Sem mouse (celular/tablet): o ponteiro não mexe nas partículas, então elas seguem um PADRÃO regular, em correntes
      // paralelas da esquerda para a direita, com uma ondulação suave; cada plano de profundidade tem a sua velocidade.
      if (!this.opts.interactive) {
        tvx = (30 + 7 * Math.sin(0.0045 * py + 2.4 * s)) * sp;
        tvy = Math.sin(0.006 * px - 3 * s + (this.z[i] ?? 0)) * 9 * sp;
      }
      let near = false;

      if (this.infl > 0.01) {
        const dx = px - this.sx;
        const dy = py - this.sy;
        const d2 = dx * dx + dy * dy;
        if (d2 < r2) {
          const d = Math.sqrt(d2) || 1;
          const ux = dx / d;
          const uy = dy / d;
          const close = 1 - d / POINTER_RADIUS;
          const pull = depth.pull * this.infl;
          // Puxa para o anel (de dentro e de fora) e gira em volta do ponteiro: vórtice.
          tvx += (-ux * (d - RING_RADIUS) * 3.4 + -uy * 330) * close * pull;
          tvy += (-uy * (d - RING_RADIUS) * 3.4 + ux * 330) * close * pull;
          // Arrasta junto com o movimento do mouse.
          tvx += this.pvx * 0.45 * close * pull;
          tvy += this.pvy * 0.45 * close * pull;
          near = true;
        }
      }
      if (this.burst > 0) {
        const dx = px - this.bx;
        const dy = py - this.by;
        const d2 = dx * dx + dy * dy;
        if (d2 < burstR2) {
          const d = Math.sqrt(d2) || 1;
          const f = (1 - d / burstR) * this.burst * 1500 * depth.pull;
          tvx += (dx / d) * f;
          tvy += (dy / d) * f;
          near = true;
        }
      }

      const rl = near ? relaxNear : relax;
      const vx = (this.vx[i] ?? 0) + (tvx - (this.vx[i] ?? 0)) * rl;
      const vy = (this.vy[i] ?? 0) + (tvy - (this.vy[i] ?? 0)) * rl;
      let nx = px + vx * dt;
      let ny = py + vy * dt;
      if (nx < -20) nx = this.w + 20;
      else if (nx > this.w + 20) nx = -20;
      if (ny < -20) ny = this.h + 20;
      else if (ny > this.h + 20) ny = -20;
      this.x[i] = nx;
      this.y[i] = ny;
      this.vx[i] = vx;
      this.vy[i] = vy;
    }
  }

  private draw(): void {
    const { ctx } = this;
    const n = this.profile.count;
    ctx.clearRect(0, 0, this.w, this.h);
    ctx.globalCompositeOperation = this.dark ? "lighter" : "source-over";
    ctx.lineCap = "round";

    // Brilho do ponteiro e anel de órbita (só enquanto o mouse está ativo).
    if (this.infl > 0.02 && this.sx > -999) {
      const g = ctx.createRadialGradient(this.sx, this.sy, 0, this.sx, this.sy, GLOW_RADIUS);
      g.addColorStop(0, `rgba(${this.red},${(this.dark ? 0.12 : 0.08) * this.infl})`);
      g.addColorStop(1, `rgba(${this.red},0)`);
      ctx.globalAlpha = 1;
      ctx.fillStyle = g;
      ctx.fillRect(this.sx - GLOW_RADIUS, this.sy - GLOW_RADIUS, GLOW_RADIUS * 2, GLOW_RADIUS * 2);
      ctx.strokeStyle = `rgba(${this.red},${0.16 * this.infl})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(this.sx, this.sy, RING_RADIUS, 0, Math.PI * 2);
      ctx.stroke();
    }

    for (let d = 0; d < 3; d++) {
      const depth = DEPTHS[d] ?? DEPTHS[1];
      const alpha = this.dark ? depth.alpha : (LIGHT_ALPHA[d] ?? 0.7);
      for (let kind = 0; kind < 2; kind++) {
        ctx.beginPath();
        let any = false;
        for (let i = 0; i < n; i++) {
          if (this.z[i] !== d || this.spark[i] !== kind) continue;
          const x = this.x[i] ?? 0;
          const y = this.y[i] ?? 0;
          const vx = this.vx[i] ?? 0;
          const vy = this.vy[i] ?? 0;
          const speed = Math.hypot(vx, vy);
          // Traço orientado pela velocidade; parado, aponta para cima.
          const ux = speed > 1 ? vx / speed : 0;
          const uy = speed > 1 ? vy / speed : -1;
          const len = depth.len * (1 + Math.min(speed / 140, 1.6)) * (kind ? 1.35 : 1);
          ctx.moveTo(x - ux * len, y - uy * len);
          ctx.lineTo(x, y);
          any = true;
        }
        if (!any) continue;
        ctx.strokeStyle = `rgb(${kind ? this.ember : this.red})`;
        ctx.globalAlpha = alpha;
        ctx.lineWidth = depth.width;
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }

  /** Um único quadro, sem laço (movimento reduzido ou desempenho muito baixo). */
  drawStatic(): void {
    this.draw();
  }

  destroy(): void {
    this.pause();
    this.cleanups.forEach((fn) => fn());
    this.cleanups.length = 0;
  }
}
