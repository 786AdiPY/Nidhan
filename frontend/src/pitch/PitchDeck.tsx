import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, LayoutGrid, Maximize2, Minimize2, StickyNote, X } from "lucide-react";
import { useFocusReturn } from "../hooks/motion";
import { useTheme } from "../hooks/theme";
import { createBackdrop, prefersReducedMotion, readPalette, type Backdrop } from "./gpu";
import { buildSlides, type DeckActions } from "./slides";
import { LiveContext, StepContext } from "./steps";

const DESIGN_W = 1920;
const DESIGN_H = 1080;
const TRANSITION_MS = 820;

function slideFromHash(max: number): number {
  const n = parseInt(window.location.hash.replace("#", ""), 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(0, n - 1)) : 0;
}

export function PitchDeck({ actions }: { actions: DeckActions }) {
  const slides = useMemo(() => buildSlides(actions), [actions]);
  const last = slides.length - 1;

  const [index, setIndex] = useState(() => slideFromHash(last));
  const [step, setStep] = useState(0);
  const [exiting, setExiting] = useState<{ index: number; dir: 1 | -1 } | null>(null);
  const [dir, setDir] = useState<1 | -1>(1);
  const [overview, setOverview] = useState(false);
  const [notes, setNotes] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [chromeVisible, setChromeVisible] = useState(true);
  const [gpuOk, setGpuOk] = useState(true);
  const [scale, setScale] = useState(1);
  const [announce, setAnnounce] = useState("");

  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const backdropRef = useRef<Backdrop | null>(null);
  const idleRef = useRef<number>(0);
  const exitTimer = useRef<number>(0);
  const indexRef = useRef(index);
  const stepRef = useRef(step);
  indexRef.current = index;
  stepRef.current = step;

  const theme = useTheme();
  useFocusReturn(true, rootRef);

  // Lock page scroll behind the deck.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  /* ----------------------------- navigation ----------------------------- */
  const goTo = useCallback(
    (next: number, nextStep = 0) => {
      const from = indexRef.current;
      const clamped = Math.min(last, Math.max(0, next));
      if (clamped === from) {
        setStep(nextStep);
        return;
      }
      const d: 1 | -1 = clamped > from ? 1 : -1;
      setDir(d);
      setExiting({ index: from, dir: d });
      window.clearTimeout(exitTimer.current);
      exitTimer.current = window.setTimeout(() => setExiting(null), TRANSITION_MS);
      setIndex(clamped);
      setStep(nextStep);
      backdropRef.current?.pulse(d);
    },
    [last],
  );

  const next = useCallback(() => {
    const s = slides[indexRef.current];
    if (stepRef.current < s.steps) setStep(stepRef.current + 1);
    else if (indexRef.current < last) goTo(indexRef.current + 1, 0);
  }, [slides, last, goTo]);

  const prev = useCallback(() => {
    if (stepRef.current > 0) setStep(stepRef.current - 1);
    else if (indexRef.current > 0) goTo(indexRef.current - 1, slides[indexRef.current - 1].steps);
  }, [slides, goTo]);

  useEffect(() => () => window.clearTimeout(exitTimer.current), []);

  // Keep the URL hash and the screen-reader announcement in step with the slide.
  useEffect(() => {
    window.history.replaceState(window.history.state, "", `${window.location.pathname}#${index + 1}`);
    setAnnounce(`Slide ${index + 1} of ${slides.length}: ${slides[index].title}`);
    backdropRef.current?.setLook(slides[index].look);
  }, [index, slides]);

  /* ------------------------------- keyboard ------------------------------ */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key;
      if (k === "ArrowRight" || k === "ArrowDown" || k === "PageDown" || k === " " || k === "Enter") {
        if ((k === " " || k === "Enter") && (e.target as HTMLElement)?.closest?.("button,a")) return;
        e.preventDefault();
        if (overview) return;
        next();
      } else if (k === "ArrowLeft" || k === "ArrowUp" || k === "PageUp" || k === "Backspace") {
        e.preventDefault();
        if (overview) return;
        prev();
      } else if (k === "Home") {
        e.preventDefault();
        goTo(0, 0);
      } else if (k === "End") {
        e.preventDefault();
        goTo(last, slides[last].steps);
      } else if (k === "o" || k === "O" || k === "g" || k === "G") {
        setOverview((v) => !v);
      } else if (k === "n" || k === "N") {
        setNotes((v) => !v);
      } else if (k === "f" || k === "F") {
        void toggleFullscreen();
      } else if (k === "Escape") {
        if (overview) setOverview(false);
        else if (notes) setNotes(false);
        else if (!document.fullscreenElement) actions.onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [next, prev, goTo, overview, notes, last, slides, actions]);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await rootRef.current?.requestFullscreen?.();
    } catch {
      /* fullscreen can be refused (iframes, some browsers) — the deck still works windowed */
    }
  }, []);

  useEffect(() => {
    const onFs = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  /* ----------------------------- stage scaling --------------------------- */
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const fit = () => setScale(Math.min(el.clientWidth / DESIGN_W, el.clientHeight / DESIGN_H));
    fit();
    const ro = new ResizeObserver(() => {
      fit();
      backdropRef.current?.resize();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /* --------------------------------- GPU --------------------------------- */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const b = createBackdrop(canvas, slides[indexRef.current].look, () => setGpuOk(false));
    if (!b) {
      setGpuOk(false);
      return;
    }
    backdropRef.current = b;
    return () => {
      b.dispose();
      backdropRef.current = null;
    };
    // The backdrop lives for the lifetime of the deck.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Theme switch → re-read the palette tokens (after the attribute has been applied).
  useEffect(() => {
    const id = requestAnimationFrame(() => backdropRef.current?.setPalette(readPalette()));
    return () => cancelAnimationFrame(id);
  }, [theme]);

  /* ------------------------- pointer, idle, touch ------------------------ */
  const wake = useCallback(() => {
    setChromeVisible(true);
    window.clearTimeout(idleRef.current);
    idleRef.current = window.setTimeout(() => setChromeVisible(false), 3200);
  }, []);
  useEffect(() => {
    wake();
    return () => window.clearTimeout(idleRef.current);
  }, [wake]);

  const touch = useRef<{ x: number; y: number } | null>(null);
  const onPointerMove = (e: React.PointerEvent) => {
    wake();
    const r = rootRef.current?.getBoundingClientRect();
    if (r) backdropRef.current?.setPointer((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  };
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse") touch.current = { x: e.clientX, y: e.clientY };
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const t = touch.current;
    touch.current = null;
    if (!t) return;
    const dx = e.clientX - t.x;
    const dy = e.clientY - t.y;
    if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.4) (dx < 0 ? next : prev)();
  };
  // Click anywhere on the slide advances, like a real slideshow — except on controls and selections.
  const onStageClick = (e: React.MouseEvent) => {
    if (overview) return;
    if ((e.target as HTMLElement).closest("button,a,input,[data-noadvance]")) return;
    if (window.getSelection()?.toString()) return;
    next();
  };

  const active = slides[index];
  const reduced = prefersReducedMotion();

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-roledescription="presentation"
      aria-label="NIRNAY product pitch"
      tabIndex={-1}
      className="pitch-root fixed inset-0 z-[80] overflow-hidden bg-canvas text-ink outline-none select-none"
      data-idle={chromeVisible ? "false" : "true"}
      data-reduced={reduced ? "true" : "false"}
      onPointerMove={onPointerMove}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
    >
      {/* GPU layer (or static contour fallback) */}
      <canvas ref={canvasRef} aria-hidden="true" className={`absolute inset-0 size-full ${gpuOk ? "" : "hidden"}`} />
      {!gpuOk && <div aria-hidden="true" className="pitch-fallback absolute inset-0" />}

      {/* Stage */}
      <div
        className="pitch-stage"
        style={{ transform: `translate(-50%, -50%) scale(${scale})` }}
        onClick={onStageClick}
      >
        {exiting && (
          <section
            key={`out-${exiting.index}`}
            className="pitch-slide"
            data-state="exit"
            style={{ "--dir": exiting.dir } as React.CSSProperties}
            aria-hidden="true"
          >
            <StepContext.Provider value={slides[exiting.index].steps}>{slides[exiting.index].render()}</StepContext.Provider>
          </section>
        )}
        <section
          key={`in-${index}`}
          className="pitch-slide"
          data-state={exiting ? "enter" : "idle"}
          style={{ "--dir": dir } as React.CSSProperties}
          aria-label={`Slide ${index + 1}: ${active.title}`}
        >
          <LiveContext.Provider value={true}>
            <StepContext.Provider value={step}>{active.render()}</StepContext.Provider>
          </LiveContext.Provider>
        </section>
      </div>

      {/* Chrome */}
      <header className="pitch-chrome pitch-chrome-top">
        <div className="flex items-center gap-3 font-mono text-[11px] uppercase tracking-[0.22em] text-mute">
          <span className="size-1.5 rounded-full bg-accent" />
          NIRNAY <span className="text-faint">/ Pitch</span>
        </div>
        <div className="flex items-center gap-1">
          <span className="mr-3 font-mono text-[11px] tabular-nums tracking-widest text-mute" aria-hidden="true">
            {String(index + 1).padStart(2, "0")} <span className="text-faint">/ {String(slides.length).padStart(2, "0")}</span>
          </span>
          <ChromeButton label="Speaker notes (N)" pressed={notes} onClick={() => setNotes((v) => !v)}>
            <StickyNote className="size-4" />
          </ChromeButton>
          <ChromeButton label="Slide overview (O)" pressed={overview} onClick={() => setOverview((v) => !v)}>
            <LayoutGrid className="size-4" />
          </ChromeButton>
          <ChromeButton label={fullscreen ? "Exit full screen (F)" : "Full screen (F)"} onClick={() => void toggleFullscreen()}>
            {fullscreen ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
          </ChromeButton>
          <ChromeButton label="Close pitch (Esc)" onClick={actions.onClose}>
            <X className="size-4" />
          </ChromeButton>
        </div>
      </header>

      <button
        type="button"
        aria-label="Previous"
        disabled={index === 0 && step === 0}
        onClick={prev}
        className="pitch-chrome pitch-edge left-3 disabled:opacity-0"
      >
        <ChevronLeft className="size-6" />
      </button>
      <button
        type="button"
        aria-label="Next"
        disabled={index === last && step === active.steps}
        onClick={next}
        className="pitch-chrome pitch-edge right-3 disabled:opacity-0"
      >
        <ChevronRight className="size-6" />
      </button>

      <footer className="pitch-chrome pitch-chrome-bottom">
        <nav aria-label="Slides" className="flex w-full max-w-[720px] items-center gap-1.5">
          {slides.map((s, i) => (
            <button
              key={s.id}
              type="button"
              title={`${i + 1}. ${s.title}`}
              aria-label={`Go to slide ${i + 1}: ${s.title}`}
              aria-current={i === index ? "true" : undefined}
              onClick={() => goTo(i, 0)}
              className="group relative h-5 flex-1 cursor-pointer"
            >
              <span
                className={`absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full transition-all duration-300 ${
                  i < index ? "bg-accent/70" : i === index ? "bg-accent" : "bg-line-strong group-hover:bg-mute-3"
                } ${i === index ? "scale-y-[1.6]" : ""}`}
              />
            </button>
          ))}
        </nav>
      </footer>

      {/* Speaker notes */}
      <aside className="pitch-notes" data-open={notes ? "true" : "false"} aria-hidden={!notes} data-noadvance>
        <div className="mx-auto flex max-w-[980px] items-start gap-5 px-6 py-4">
          <span className="mt-0.5 shrink-0 font-mono text-[10px] uppercase tracking-[0.22em] text-accent">Notes · {String(index + 1).padStart(2, "0")}</span>
          <p className="text-[14px] leading-6 text-ink-2">{active.notes}</p>
        </div>
      </aside>

      {/* Overview grid */}
      {overview && (
        <div className="pitch-overview absolute inset-0 z-10 overflow-y-auto bg-scrim p-8 pt-20" data-noadvance onClick={() => setOverview(false)}>
          <div className="mx-auto grid max-w-[1400px] grid-cols-2 gap-5 md:grid-cols-3 xl:grid-cols-4">
            {slides.map((s, i) => (
              <button
                key={s.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  goTo(i, 0);
                  setOverview(false);
                }}
                className={`group relative aspect-video cursor-pointer overflow-hidden rounded-xl border bg-canvas text-left transition-all hover:-translate-y-0.5 hover:border-accent ${
                  i === index ? "border-accent shadow-[0_0_0_1px_var(--color-accent)]" : "border-line"
                }`}
                aria-label={`Slide ${i + 1}: ${s.title}`}
              >
                <Thumb>{s.render()}</Thumb>
                <span className="absolute left-2.5 top-2.5 rounded-full border border-line bg-canvas/90 px-2 py-0.5 font-mono text-[10px] tabular-nums text-mute">
                  {String(i + 1).padStart(2, "0")}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="sr-only" role="status" aria-live="polite">
        {announce}
      </div>
    </div>
  );
}

/** A live, scaled-down copy of a slide at its fully built state. */
function Thumb({ children }: { children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [k, setK] = useState(0.2);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setK(el.clientWidth / DESIGN_W);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={box} className="absolute inset-0" aria-hidden="true">
      <div className="pitch-thumb" style={{ transform: `scale(${k})` }}>
        <StepContext.Provider value={99}>{children}</StepContext.Provider>
      </div>
    </div>
  );
}

function ChromeButton({
  label,
  onClick,
  pressed,
  children,
}: {
  label: string;
  onClick: () => void;
  pressed?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      onClick={onClick}
      className={`grid size-9 cursor-pointer place-items-center rounded-full border transition-colors ${
        pressed ? "border-accent text-accent" : "border-transparent text-mute hover:border-line-strong hover:text-strong"
      }`}
    >
      {children}
    </button>
  );
}

export default PitchDeck;
