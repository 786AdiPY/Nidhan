import React, { useEffect, useRef } from "react";
import { prefersReducedMotion } from "../hooks/motion";
import { useTheme } from "../hooks/theme";

type Tone = "light" | "dark";

interface Node {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  hue: number;
  phase: number;
  /** 0 = ambient, 1 = alert (investigating), 2 = resolved */
  state: 0 | 1 | 2;
  t: number;
  /** nearest neighbours captured when the alert fires, drawn as "investigation" links */
  probes: number[];
}

const PALETTE: Record<Tone, { nodes: string[]; link: [number, number, number]; lens: string; alpha: number }> = {
  light: { nodes: ["#0b0b0b", "#1d4fc4", "#1f5fe6"], link: [29, 60, 140], lens: "31,95,230", alpha: 0.17 },
  dark: { nodes: ["#ffffff", "#8db8ff", "#4f94ff"], link: [150, 190, 255], lens: "79,148,255", alpha: 0.16 },
};

const ALERT = "#E11D48";
const RESOLVED = "#10B981";
const LINK_DIST = 118;
const LENS_RADIUS = 175;
const ALERT_MS = 1500;
const RESOLVE_MS = 1900;

/**
 * Ambient constellation of operational signals. The cursor acts as an
 * investigation lens, and every few seconds a signal raises an alert that
 * neighbouring signals converge on before it resolves — the product story as
 * a living background. Pauses off-screen and when the tab is hidden; renders a
 * single still frame under prefers-reduced-motion.
 */
export function SignalField({ className = "" }: { className?: string }) {
  const tone: Tone = useTheme();
  const toneRef = useRef<Tone>(tone);
  const redrawRef = useRef<(() => void) | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    toneRef.current = tone;
    redrawRef.current?.();
  }, [tone]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const reduced = prefersReducedMotion();
    let w = 0;
    let h = 0;
    let dpr = 1;
    let nodes: Node[] = [];
    let raf = 0;
    let last = 0;
    let nextAlert = 1200;
    let clock = 0;
    let visible = true;
    const pointer = { x: -9999, y: -9999, active: false };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      w = rect.width;
      h = rect.height;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.max(26, Math.min(88, Math.round((w * h) / 12000)));
      nodes = Array.from({ length: count }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        vx: (Math.random() - 0.5) * 0.28,
        vy: (Math.random() - 0.5) * 0.28,
        r: 1.3 + Math.random() * 1.9,
        hue: Math.floor(Math.random() * PALETTE[toneRef.current].nodes.length),
        phase: Math.random() * Math.PI * 2,
        state: 0,
        t: 0,
        probes: [],
      }));
      if (reduced) draw(0);
    };

    const fireAlert = () => {
      const idle = nodes.filter((n) => n.state === 0);
      if (!idle.length) return;
      const n = idle[Math.floor(Math.random() * idle.length)];
      n.state = 1;
      n.t = 0;
      n.probes = nodes
        .filter((o) => o !== n)
        .map((o) => ({ o, d: (o.x - n.x) ** 2 + (o.y - n.y) ** 2 }))
        .sort((a, b) => a.d - b.d)
        .slice(0, 4)
        .map((p) => nodes.indexOf(p.o));
    };

    const step = (dt: number) => {
      clock += dt;
      for (const n of nodes) {
        n.x += n.vx * dt * 0.06 + Math.sin(clock * 0.0004 + n.phase) * 0.05;
        n.y += n.vy * dt * 0.06 + Math.cos(clock * 0.0005 + n.phase) * 0.05;

        if (pointer.active) {
          const dx = pointer.x - n.x;
          const dy = pointer.y - n.y;
          const dist = Math.hypot(dx, dy);
          if (dist < LENS_RADIUS && dist > 1) {
            const f = (1 - dist / LENS_RADIUS) * 0.012 * dt * 0.06;
            n.vx += (dx / dist) * f;
            n.vy += (dy / dist) * f;
          }
        }
        n.vx *= 0.995;
        n.vy *= 0.995;
        const sp = Math.hypot(n.vx, n.vy);
        if (sp > 0.55) {
          n.vx = (n.vx / sp) * 0.55;
          n.vy = (n.vy / sp) * 0.55;
        }
        if (n.x < -10) n.x = w + 10;
        else if (n.x > w + 10) n.x = -10;
        if (n.y < -10) n.y = h + 10;
        else if (n.y > h + 10) n.y = -10;

        if (n.state) {
          n.t += dt;
          if (n.state === 1 && n.t > ALERT_MS) {
            n.state = 2;
            n.t = 0;
          } else if (n.state === 2 && n.t > RESOLVE_MS) {
            n.state = 0;
            n.probes = [];
          }
        }
      }
      nextAlert -= dt;
      if (nextAlert <= 0) {
        fireAlert();
        nextAlert = 2600 + Math.random() * 2200;
      }
    };

    const draw = (_t: number) => {
      const currentTone = toneRef.current;
      const pal = PALETTE[currentTone];
      ctx.clearRect(0, 0, w, h);
      const [lr, lg, lb] = pal.link;

      // ambient links
      ctx.lineWidth = 1;
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const d2 = dx * dx + dy * dy;
          if (d2 > LINK_DIST * LINK_DIST) continue;
          const alpha = (1 - Math.sqrt(d2) / LINK_DIST) * pal.alpha;
          ctx.strokeStyle = `rgba(${lr},${lg},${lb},${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }

      // investigation links: neighbours converge on the alerting signal
      for (const n of nodes) {
        if (!n.state) continue;
        const k =
          n.state === 1 ? Math.min(1, n.t / ALERT_MS) : Math.max(0, 1 - n.t / RESOLVE_MS);
        const col = n.state === 1 ? "225,29,72" : "16,185,129";
        ctx.lineWidth = 1.4;
        for (const idx of n.probes) {
          const o = nodes[idx];
          const ex = o.x + (n.x - o.x) * (n.state === 1 ? k : 1);
          const ey = o.y + (n.y - o.y) * (n.state === 1 ? k : 1);
          ctx.strokeStyle = `rgba(${col},${(0.12 + k * 0.5).toFixed(3)})`;
          ctx.beginPath();
          ctx.moveTo(o.x, o.y);
          ctx.lineTo(ex, ey);
          ctx.stroke();
        }
      }

      // cursor lens
      if (pointer.active) {
        const g = ctx.createRadialGradient(pointer.x, pointer.y, 0, pointer.x, pointer.y, LENS_RADIUS);
        g.addColorStop(0, `rgba(${pal.lens},${currentTone === "dark" ? 0.16 : 0.1})`);
        g.addColorStop(1, `rgba(${pal.lens},0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(pointer.x, pointer.y, LENS_RADIUS, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 1.1;
        for (const n of nodes) {
          const d = Math.hypot(n.x - pointer.x, n.y - pointer.y);
          if (d > LENS_RADIUS) continue;
          ctx.strokeStyle = `rgba(${lr},${lg},${lb},${((1 - d / LENS_RADIUS) * 0.55).toFixed(3)})`;
          ctx.beginPath();
          ctx.moveTo(pointer.x, pointer.y);
          ctx.lineTo(n.x, n.y);
          ctx.stroke();
        }
      }

      // nodes
      for (const n of nodes) {
        let color = pal.nodes[n.hue];
        let radius = n.r;
        if (n.state === 1) {
          color = ALERT;
          radius = n.r + 1.6 + Math.sin(n.t * 0.012) * 0.6;
          const ring = (n.t % 750) / 750;
          ctx.strokeStyle = `rgba(225,29,72,${(0.45 * (1 - ring)).toFixed(3)})`;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(n.x, n.y, 6 + ring * 34, 0, Math.PI * 2);
          ctx.stroke();
        } else if (n.state === 2) {
          color = RESOLVED;
          radius = n.r + 1.4;
          const fade = 1 - n.t / RESOLVE_MS;
          ctx.strokeStyle = `rgba(16,185,129,${(0.5 * fade).toFixed(3)})`;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(n.x, n.y, 7 + (1 - fade) * 18, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.fillStyle = color;
        ctx.globalAlpha = n.state ? 1 : 0.85;
        ctx.beginPath();
        ctx.arc(n.x, n.y, radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    };

    const frame = (now: number) => {
      const dt = Math.min(48, now - (last || now));
      last = now;
      step(dt);
      draw(now);
      raf = requestAnimationFrame(frame);
    };

    const start = () => {
      if (reduced || raf || !visible || document.hidden) return;
      last = 0;
      raf = requestAnimationFrame(frame);
    };
    const stop = () => {
      cancelAnimationFrame(raf);
      raf = 0;
    };

    const onMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      pointer.active = x >= 0 && y >= 0 && x <= rect.width && y <= rect.height && e.pointerType !== "touch";
      pointer.x = x;
      pointer.y = y;
    };
    const onLeave = () => {
      pointer.active = false;
    };
    const onVisibility = () => (document.hidden ? stop() : start());

    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) start();
      else stop();
    });
    const ro = new ResizeObserver(resize);

    redrawRef.current = () => draw(0);
    resize();
    io.observe(canvas);
    ro.observe(canvas);
    window.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    document.addEventListener("visibilitychange", onVisibility);
    start();

    return () => {
      redrawRef.current = null;
      stop();
      io.disconnect();
      ro.disconnect();
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden="true" className={`pointer-events-none h-full w-full ${className}`} />;
}
