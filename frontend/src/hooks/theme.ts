import { useSyncExternalStore } from "react";

export type Theme = "dark" | "light";

const KEY = "nirnay-theme";
const THEME_COLOR: Record<Theme, string> = { dark: "#0a0a0a", light: "#f6f5f1" };
const listeners = new Set<() => void>();
let raf1 = 0;
let raf2 = 0;

export function getTheme(): Theme {
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

/** Applies + persists a theme atomically without per-component transition lag. */
export function setTheme(next: Theme): void {
  const el = document.documentElement;
  window.cancelAnimationFrame(raf1);
  window.cancelAnimationFrame(raf2);
  el.classList.add("no-theme-trans");
  el.dataset.theme = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* storage unavailable (private mode) — the choice just won't persist */
  }
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_COLOR[next]);
  listeners.forEach((l) => l());
  raf1 = window.requestAnimationFrame(() => {
    raf2 = window.requestAnimationFrame(() => {
      el.classList.remove("no-theme-trans");
    });
  });
}

export function toggleTheme(): void {
  setTheme(getTheme() === "dark" ? "light" : "dark");
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, getTheme, () => "dark");
}
