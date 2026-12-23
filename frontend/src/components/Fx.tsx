import React, { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { prefersReducedMotion } from "../hooks/motion";

/** True once the element has scrolled into view (and stays true). */
export function useInView<T extends Element>(rootMargin = "0px 0px -12% 0px"): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T | null>(null);
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    if (prefersReducedMotion() || typeof IntersectionObserver === "undefined") {
      setSeen(true);
      return;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setSeen(true);
          io.disconnect();
        }
      },
      { rootMargin, threshold: 0.08 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [rootMargin, seen]);

  return [ref, seen];
}

/** Blur-up reveal when scrolled into view. */
export function Reveal({
  children,
  delay = 0,
  className = "",
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  const [ref, seen] = useInView<HTMLDivElement>();
  return (
    <div
      ref={ref}
      className={`reveal ${seen ? "in" : ""} ${className}`}
      style={{ "--rd": `${delay}ms` } as CSSProperties}
    >
      {children}
    </div>
  );
}

/** Nudges its child toward the cursor, then springs back. No-op on touch / reduced motion. */
export function Magnetic({ children, strength = 0.3 }: { children: ReactNode; strength?: number }) {
  const ref = useRef<HTMLSpanElement | null>(null);

  const onMove = (e: React.PointerEvent<HTMLSpanElement>) => {
    const el = ref.current;
    if (!el || e.pointerType === "touch" || prefersReducedMotion()) return;
    const r = el.getBoundingClientRect();
    const dx = (e.clientX - (r.left + r.width / 2)) * strength;
    const dy = (e.clientY - (r.top + r.height / 2)) * strength;
    el.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
  };
  const reset = () => {
    if (ref.current) ref.current.style.transform = "";
  };

  return (
    <span ref={ref} className="magnetic inline-block" onPointerMove={onMove} onPointerLeave={reset}>
      {children}
    </span>
  );
}

/**
 * Publishes the pointer position inside an element as --px / --py in [-1, 1]
 * (rAF-throttled). Consumers read the vars in CSS for parallax and tilt.
 */
export function usePointerVars<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const raf = useRef(0);

  const onPointerMove = useCallback((e: React.PointerEvent<T>) => {
    if (e.pointerType === "touch" || prefersReducedMotion()) return;
    const el = ref.current;
    if (!el) return;
    const { clientX, clientY } = e;
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => {
      const r = el.getBoundingClientRect();
      el.style.setProperty("--px", (((clientX - r.left) / r.width) * 2 - 1).toFixed(3));
      el.style.setProperty("--py", (((clientY - r.top) / r.height) * 2 - 1).toFixed(3));
    });
  }, []);

  const onPointerLeave = useCallback(() => {
    cancelAnimationFrame(raf.current);
    ref.current?.style.setProperty("--px", "0");
    ref.current?.style.setProperty("--py", "0");
  }, []);

  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  return { ref, onPointerMove, onPointerLeave };
}

/** Event-delegated handler: feeds --mx / --my to the hovered `.spot` card. */
export function spotlightMove(e: React.PointerEvent<HTMLElement>): void {
  const el = (e.target as HTMLElement).closest<HTMLElement>(".spot");
  if (!el) return;
  const r = el.getBoundingClientRect();
  el.style.setProperty("--mx", `${e.clientX - r.left}px`);
  el.style.setProperty("--my", `${e.clientY - r.top}px`);
}

/** Splits a line into words that rise out of a mask, one after another. */
export function KineticWords({ text, start = 0 }: { text: string; start?: number }) {
  return (
    <>
      {text.split(" ").map((word, i) => (
        <React.Fragment key={`${word}-${i}`}>
          <span className="kw" aria-hidden="true">
            <span style={{ "--i": start + i } as CSSProperties}>{word}</span>
          </span>{" "}
        </React.Fragment>
      ))}
    </>
  );
}
