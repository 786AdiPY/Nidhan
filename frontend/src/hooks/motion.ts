import { useEffect, useRef, useState } from "react";

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Keeps an overlay mounted long enough to play its exit animation.
 * `mounted` is true while open and during the exit; `state` drives `data-state` in CSS.
 */
export function usePresence(open: boolean, exitMs = 180): { mounted: boolean; state: "open" | "closed" } {
  const [mounted, setMounted] = useState(open);

  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    const t = window.setTimeout(() => setMounted(false), prefersReducedMotion() ? 0 : exitMs);
    return () => window.clearTimeout(t);
  }, [open, exitMs]);

  return { mounted: open || mounted, state: open ? "open" : "closed" };
}

/** Returns the last non-null value, so exit animations can keep rendering content after it clears. */
export function useRetained<T>(value: T | null): T | null {
  const ref = useRef<T | null>(value);
  if (value !== null) ref.current = value;
  return value ?? ref.current;
}

/** Moves focus into an overlay when it opens and restores it to the trigger when it closes. */
export function useFocusReturn(active: boolean, target: React.RefObject<HTMLElement | null>): void {
  useEffect(() => {
    if (!active) return;
    const previous = document.activeElement as HTMLElement | null;
    target.current?.focus({ preventScroll: true });
    return () => previous?.focus?.({ preventScroll: true });
  }, [active, target]);
}

const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

/** Animates an integer toward `target`, starting from whatever is currently displayed. */
export function useCountUp(target: number, duration = 650): number {
  const [display, setDisplay] = useState(prefersReducedMotion() ? target : 0);
  const shown = useRef(display);

  useEffect(() => {
    if (prefersReducedMotion() || shown.current === target) {
      shown.current = target;
      setDisplay(target);
      return;
    }
    const from = shown.current;
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const v = Math.round(from + (target - from) * easeOutCubic(t));
      shown.current = v;
      setDisplay(v);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);

  return display;
}
