import { useSyncExternalStore } from "react";
import { prefersReducedMotion } from "./motion";

export type Theme = "dark" | "light";

const KEY = "nirnay-theme";
const THEME_COLOR: Record<Theme, string> = { dark: "#0a0a0a", light: "#f6f5f1" };
const listeners = new Set<() => void>();

export function getTheme(): Theme {
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

/** Applies + persists a theme. Colours cross-fade unless the user prefers reduced motion. */
export function setTheme(next: Theme): void {
  const el = document.documentElement;
  if (!prefersReducedMotion()) {
    el.classList.add("theme-anim");
    window.setTimeout(() => el.classList.remove("theme-anim"), 450);
  }
  el.dataset.theme = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* storage unavailable (private mode) — the choice just won't persist */
  }
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_COLOR[next]);
  listeners.forEach((l) => l());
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
