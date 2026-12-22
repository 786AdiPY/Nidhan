import React, { useEffect, useId, useMemo, useRef } from "react";

const W = 1440;
const H = 120;
const STEP = 24;

export interface WaveLayer {
  fill: string;
  opacity?: number;
  height: string;
  dur: number;
  reverse?: boolean;
  shape?: number;
}

type LiveWave = { visible: boolean; draw: (t: number) => void };
const liveWaves = new Set<LiveWave>();
let rafId = 0;

function waveLoop(now: number) {
  const t = now / 1000;
  for (const w of liveWaves) {
    if (w.visible) w.draw(t);
  }
  rafId = liveWaves.size ? requestAnimationFrame(waveLoop) : 0;
}

function buildCrestPath(layer: WaveLayer, idx: number, t: number): string {
  const s = layer.shape ?? idx;
  const dir = layer.reverse ? -1 : 1;
  const speed = (Math.PI * 2) / layer.dur;
  const level = H * (1 - parseFloat(layer.height) / 100);
  const amp = 7 + (s % 3) * 2.5;
  const pts: [number, number][] = [];

  for (let x = 0; x <= W; x += STEP) {
    const u = x / W;
    const y =
      level +
      amp * Math.sin(u * Math.PI * (2 + (s % 2)) - dir * t * speed + s * 1.3) +
      amp * 0.45 * Math.sin(u * Math.PI * (5 + s) + dir * t * speed * 1.7 + s) +
      amp * 0.22 * Math.sin(u * Math.PI * 11 - t * speed * 2.6 + s * 2.1);
    pts.push([x, Math.max(1, y)]);
  }

  let d = `M0 ${H} L0 ${pts[0][1].toFixed(1)}`;
  for (let k = 1; k < pts.length; k++) {
    const [x0, y0] = pts[k - 1];
    const [x1, y1] = pts[k];
    d += ` Q${x0} ${y0.toFixed(1)} ${((x0 + x1) / 2).toFixed(1)} ${((y0 + y1) / 2).toFixed(1)}`;
  }
  const last = pts[pts.length - 1];
  return `${d} L${W} ${last[1].toFixed(1)} L${W} ${H} Z`;
}

export function Waves({
  layers,
  className = "",
  flip = false,
}: {
  layers: WaveLayer[];
  className?: string;
  flip?: boolean;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const pathsRef = useRef<(SVGPathElement | null)[]>([]);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const me: LiveWave = {
      visible: false,
      draw: (t) => {
        layers.forEach((l, i) => {
          pathsRef.current[i]?.setAttribute("d", buildCrestPath(l, i, t));
        });
      },
    };
    me.draw(0);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const io = new IntersectionObserver(
      ([entry]) => {
        me.visible = Boolean(entry?.isIntersecting);
      },
      { rootMargin: "100px" }
    );
    io.observe(el);
    liveWaves.add(me);
    if (!rafId) rafId = requestAnimationFrame(waveLoop);

    return () => {
      io.disconnect();
      liveWaves.delete(me);
    };
  }, [layers]);

  return (
    <div
      ref={boxRef}
      aria-hidden
      className={`sea-waves ${className}`}
      style={flip ? { transform: "scaleY(-1)" } : undefined}
    >
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
        {layers.map((l, i) => (
          <path
            key={i}
            ref={(p) => {
              pathsRef.current[i] = p;
            }}
            d={buildCrestPath(l, i, 0)}
            fill={l.fill}
            fillOpacity={l.opacity ?? 1}
          />
        ))}
      </svg>
    </div>
  );
}

export function WaveDivider({
  from,
  to,
  tint = "#84D8EB",
  className = "",
}: {
  from: string;
  to: string;
  tint?: string;
  className?: string;
}) {
  const layers = useMemo<WaveLayer[]>(
    () => [
      { fill: "#4489BE", opacity: 0.14, dur: 18, height: "90%", shape: 1 },
      { fill: tint, opacity: 0.35, dur: 13, height: "70%", reverse: true, shape: 2 },
      { fill: to, dur: 15, height: "46%", shape: 0 },
    ],
    [to, tint]
  );

  return (
    <div aria-hidden className={`relative h-20 md:h-28 ${className}`} style={{ background: from }}>
      <Waves className="inset-0 h-full" layers={layers} />
    </div>
  );
}

/* Isometric 3D Nidhan pipeline SVG modeled directly on Less Pipeline3D */
const COS = Math.cos(Math.PI / 6);
const SIN = 0.5;
const U = 22;
const OX = 150;
const OY = 92;

function iso(x: number, y: number, z: number): [number, number] {
  return [OX + (x - y) * COS * U, OY + (x + y) * SIN * U - z * U];
}

const pts = (p: [number, number][]) => p.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(" ");

function box(x: number, y: number, z: number, w: number, d: number, h: number) {
  const t = z + h;
  return {
    top: pts([iso(x, y, t), iso(x + w, y, t), iso(x + w, y + d, t), iso(x, y + d, t)]),
    left: pts([iso(x, y + d, t), iso(x + w, y + d, t), iso(x + w, y + d, z), iso(x, y + d, z)]),
    right: pts([iso(x + w, y, t), iso(x + w, y + d, t), iso(x + w, y + d, z), iso(x + w, y, z)]),
  };
}

function Box({
  b,
  top,
  left,
  right,
  stroke,
}: {
  b: ReturnType<typeof box>;
  top: string;
  left: string;
  right: string;
  stroke: string;
}) {
  return (
    <g strokeWidth={0.75} stroke={stroke} strokeLinejoin="round">
      <polygon points={b.left} fill={left} />
      <polygon points={b.right} fill={right} />
      <polygon points={b.top} fill={top} />
    </g>
  );
}

function pipe(a: [number, number], b: [number, number], z: number) {
  const p1 = iso(a[0], a[1], z);
  const mid = iso(b[0], a[1], z);
  const p2 = iso(b[0], b[1], z);
  return `M${p1[0].toFixed(1)} ${p1[1].toFixed(1)} L${mid[0].toFixed(1)} ${mid[1].toFixed(1)} L${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
}

const OUTPUT_TOWERS = [
  { y: -2.6, h: 2.3, top: "#84D8EB", label: "Root Cause" },
  { y: 0, h: 3.1, top: "#F0F0E1", label: "Patch Diff" },
  { y: 2.6, h: 2.0, top: "#4489BE", label: "Human Gate" },
];

export function Pipeline3D({ className = "" }: { className?: string }) {
  const rawId = useId();
  const id = rawId.replace(/:/g, "");
  const stroke = "rgb(255 255 255 / 0.22)";
  const face = { top: "#2C4A8F", left: "#162544", right: "#213A73" };
  const pipeBody = "rgb(255 255 255 / 0.14)";
  const pipes = [pipe([1.2, 0.5], [3.2, 0.5], 0.5), ...OUTPUT_TOWERS.map((t) => pipe([5.4, 0.5], [9, t.y + 0.5], 0.5))];

  return (
    <svg
      viewBox="0 0 470 250"
      className={`h-auto w-full ${className}`}
      role="img"
      aria-label="Incident signal flowing through Nidhan into Root Cause, Patch Diff, and Human Gate"
    >
      <defs>
        <linearGradient id={`${id}-g`} x1="0" y1="0" x2="470" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#84D8EB" />
          <stop offset="0.5" stopColor="#F0F0E1" />
          <stop offset="1" stopColor="#84D8EB" />
        </linearGradient>
        <radialGradient id={`${id}-core`}>
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.95" />
          <stop offset="0.55" stopColor="#84D8EB" stopOpacity="0.55" />
          <stop offset="1" stopColor="#4489BE" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* isometric floor grid */}
      <g stroke="rgb(255 255 255 / 0.08)" strokeWidth={0.75}>
        {Array.from({ length: 9 }, (_, i) => {
          const a = iso(-1 + i * 1.5, -3.5, 0);
          const b = iso(-1 + i * 1.5, 4.5, 0);
          return <line key={`a${i}`} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />;
        })}
        {Array.from({ length: 9 }, (_, i) => {
          const a = iso(-1, -3.5 + i, 0);
          const b = iso(11, -3.5 + i, 0);
          return <line key={`b${i}`} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />;
        })}
      </g>

      {/* pipes + travelling telemetry packets */}
      {pipes.map((d, i) => (
        <g key={i}>
          <path d={d} fill="none" stroke={pipeBody} strokeWidth={9} strokeLinecap="round" strokeLinejoin="round" />
          <path d={d} fill="none" stroke={`url(#${id}-g)`} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" className="lx-flow" />
          {[0, 1].map((k) => (
            <circle key={k} r={3.2} fill="#84D8EB">
              <animateMotion dur={`${2.4 + i * 0.3}s`} begin={`${k * 1.2 + i * 0.25}s`} repeatCount="indefinite" path={d} />
            </circle>
          ))}
        </g>
      ))}

      {/* signal stack */}
      <g className="lx-hover" style={{ animationDelay: "-1s" }}>
        {[0, 1, 2, 3].map((k) => (
          <Box
            key={k}
            b={box(-0.2, -0.3, 0.25 + k * 0.42, 1.6, 1.6, 0.3)}
            top={k === 3 ? "#F0F0E1" : face.top}
            left={face.left}
            right={face.right}
            stroke={stroke}
          />
        ))}
        {[0, 1, 2].map((k) => {
          const a = iso(0.15, -0.05 + k * 0.4, 2.0);
          const b = iso(1.05, -0.05 + k * 0.4, 2.0);
          return <line key={k} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="#4489BE" strokeWidth={1.3} strokeLinecap="round" />;
        })}
      </g>

      {/* central Nidhan verifier engine */}
      <g>
        <Box b={box(3.2, -0.5, 0, 2.2, 2, 2)} top={face.top} left={face.left} right={face.right} stroke={stroke} />
        <polygon points={box(3.45, -0.25, 2, 1.7, 1.5, 0).top} fill={`url(#${id}-g)`} className="lx-glow" />
        {(() => {
          const c = iso(4.3, 0.5, 2.7);
          return <circle cx={c[0]} cy={c[1]} r={24} fill={`url(#${id}-core)`} className="lx-glow" />;
        })()}
      </g>

      {/* output towers */}
      {OUTPUT_TOWERS.map((t, i) => {
        const b = box(9, t.y, 0, 1.1, 1.1, t.h);
        const lab = iso(9.55, t.y + 0.55, t.h + 0.9);
        return (
          <g key={t.label} className="lx-hover" style={{ animationDelay: `${-i * 1.1}s` }}>
            <Box b={b} top={t.top} left={face.left} right={face.right} stroke={stroke} />
            <text
              x={lab[0]}
              y={lab[1]}
              textAnchor="middle"
              fontSize="9.5"
              fontFamily="JetBrains Mono, ui-monospace, monospace"
              fill="#F0F0E1"
            >
              {t.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
