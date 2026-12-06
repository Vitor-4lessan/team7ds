import type { Page } from "@playwright/test";

export interface ContrastIssue {
  selector: string;
  text: string;
  ratio: number;
  needed: number;
  fg: string;
  bg: string;
}

/**
 * Auditoria de contraste (WCAG 2.2): percorre todo texto visível da página, calcula a cor efetiva do texto sobre a cor
 * efetiva do fundo e devolve o que fica abaixo de 4,5:1 (3:1 para texto grande). Fundos com gradiente ou imagem são
 * aproximados pelo fundo da página; elementos ocultos e texto só para leitor de tela são ignorados.
 */
export async function auditContrast(page: Page): Promise<ContrastIssue[]> {
  return page.evaluate(() => {
    type RGBA = { r: number; g: number; b: number; a: number };
    const parse = (c: string): RGBA | null => {
      const m = c.match(/rgba?\(([^)]+)\)/);
      if (!m) return null; // color(srgb …) e afins: ignorado
      const p = (m[1] ?? "")
        .split(/[,\s/]+/)
        .filter(Boolean)
        .map(Number);
      if (p.length < 3 || p.some((n) => Number.isNaN(n))) return null;
      return { r: p[0]!, g: p[1]!, b: p[2]!, a: p[3] ?? 1 };
    };
    const over = (top: RGBA, bottom: RGBA): RGBA => {
      const a = top.a + bottom.a * (1 - top.a);
      if (a === 0) return { r: 0, g: 0, b: 0, a: 0 };
      const mix = (t: number, b: number) => (t * top.a + b * bottom.a * (1 - top.a)) / a;
      return { r: mix(top.r, bottom.r), g: mix(top.g, bottom.g), b: mix(top.b, bottom.b), a };
    };
    const lum = (c: RGBA) => {
      const f = (v: number) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
    };
    const ratio = (a: RGBA, b: RGBA) => {
      const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
      return (hi! + 0.05) / (lo! + 0.05);
    };
    const pageBg = parse(getComputedStyle(document.documentElement).backgroundColor) ?? {
      r: 255,
      g: 255,
      b: 255,
      a: 1,
    };
    const solidPage: RGBA = pageBg.a === 0 ? { r: 255, g: 255, b: 255, a: 1 } : pageBg;
    const bodyBg = parse(getComputedStyle(document.body).backgroundColor);
    const base = bodyBg && bodyBg.a > 0 ? over(bodyBg, solidPage) : solidPage;
    const bgOf = (el: Element): RGBA => {
      const stack: RGBA[] = [];
      for (let e: Element | null = el; e; e = e.parentElement) {
        const c = parse(getComputedStyle(e).backgroundColor);
        if (c && c.a > 0) stack.push(c);
        if (c && c.a >= 1) break;
      }
      return stack.reduceRight((acc, c) => over(c, acc), base);
    };
    const visible = (el: Element): boolean => {
      for (let e: Element | null = el; e; e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) < 0.05) return false;
        if (e.getAttribute("aria-hidden") === "true") return false;
        if (e.classList.contains("sr-only")) return false;
      }
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const path = (el: Element): string => {
      const parts: string[] = [];
      for (let e: Element | null = el; e && parts.length < 4; e = e.parentElement) {
        const cls = [...e.classList]
          .slice(0, 2)
          .map((c) => "." + c)
          .join("");
        parts.unshift(e.tagName.toLowerCase() + (e.id ? "#" + e.id : cls));
      }
      return parts.join(" > ");
    };
    const issues: Array<{ selector: string; text: string; ratio: number; needed: number; fg: string; bg: string }> = [];
    const seen = new Set<string>();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = (n.textContent ?? "").replace(/\s+/g, " ").trim();
      const el = n.parentElement;
      if (!text || !el || ["SCRIPT", "STYLE", "NOSCRIPT"].includes(el.tagName) || !visible(el)) continue;
      const cs = getComputedStyle(el);
      const fgRaw = parse(cs.color);
      if (!fgRaw) continue;
      const bg = bgOf(el);
      const fg = over(fgRaw, bg);
      const size = parseFloat(cs.fontSize);
      const bold = Number(cs.fontWeight) >= 700;
      const needed = size >= 24 || (size >= 18.66 && bold) ? 3 : 4.5;
      const r = ratio(fg, bg);
      if (r + 0.01 < needed) {
        const key = path(el) + "|" + text.slice(0, 40);
        if (seen.has(key)) continue;
        seen.add(key);
        issues.push({
          selector: path(el),
          text: text.slice(0, 60),
          ratio: Math.round(r * 100) / 100,
          needed,
          fg: `rgb(${Math.round(fg.r)},${Math.round(fg.g)},${Math.round(fg.b)})`,
          bg: `rgb(${Math.round(bg.r)},${Math.round(bg.g)},${Math.round(bg.b)})`,
        });
      }
    }
    return issues;
  });
}
