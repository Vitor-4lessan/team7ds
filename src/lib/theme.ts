// Tema Claro, Escuro ou Sistema (padrão). É a única coisa guardada no navegador (`t7ds-theme`), e não é dado privado.
import { useSyncExternalStore } from "react";

export type ThemePref = "light" | "dark" | "system";
const KEY = "t7ds-theme";

export function readPref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" || v === "system" ? v : "system";
  } catch {
    return "system";
  }
}

export function resolveTheme(pref: ThemePref): "light" | "dark" {
  if (pref !== "system") return pref;
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-color-scheme: light)").matches
    ? "light"
    : "dark";
}

export function applyTheme(pref: ThemePref): void {
  const theme = resolveTheme(pref);
  const el = document.documentElement;
  el.dataset.theme = theme;
  el.classList.toggle("dark", theme === "dark");
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#060606" : "#f4f4f6");
}

let current: ThemePref = "system";
const listeners = new Set<() => void>();

/** Chamada uma vez ao iniciar: lê a preferência, aplica e acompanha o sistema no modo "Sistema". */
export function initTheme(): void {
  current = readPref();
  applyTheme(current);
  if (typeof window.matchMedia === "function") {
    window.matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => {
      if (current === "system") applyTheme("system");
    });
  }
}

export function setThemePref(pref: ThemePref): void {
  current = pref;
  try {
    localStorage.setItem(KEY, pref);
  } catch {
    /* sem armazenamento: vale só nesta sessão */
  }
  applyTheme(pref);
  listeners.forEach((l) => l());
}

export function useThemePref(): ThemePref {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
    () => "system",
  );
}
