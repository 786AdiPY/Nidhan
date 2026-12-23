import React, { useMemo } from "react";

/**
 * Line-art lighthouse at night. White 1px linework on black with cobalt accent
 * lines: the beam is the investigation, the reticle is the root cause, the buoy
 * is the human gate. Everything is vector and animates with CSS only.
 */

const W = 1600;
const H = 600;
const HORIZON = 404;
const WAVE_LEN = 160;

const WHITE = "var(--scene-ink)";
const BLUE = "var(--color-accent)";
const BG = "var(--scene-bg)";

function wavePath(y: number, amp: number, phase: number): string {
  const step = WAVE_LEN / 8;
  const pts: string[] = [];
  const total = W + WAVE_LEN * 2;
  for (let x = -WAVE_LEN; x <= total - WAVE_LEN; x += step) {
    const yy = y + amp * Math.sin(((x / WAVE_LEN) * Math.PI * 2) + phase);
    pts.push(`${x.toFixed(1)} ${yy.toFixed(2)}`);
  }
  let d = `M${pts[0]}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1].split(" ").map(Number);
    const [x1, y1] = pts[i].split(" ").map(Number);
    d += ` Q${x0} ${y0} ${((x0 + x1) / 2).toFixed(1)} ${((y0 + y1) / 2).toFixed(2)}`;
  }
  return d;
}

/** Deterministic pseudo-random so stars never reshuffle between renders. */
function rnd(seed: number): number {
  const s = Math.sin(seed * 12.9898) * 43758.5453;
  return s - Math.floor(s);
}

export function NoirScene({ className = "" }: { className?: string }) {
  const waves = useMemo(
    () =>
      Array.from({ length: 17 }, (_, k) => {
        const t = k / 16;
        const y = HORIZON + 5 + Math.pow(t, 1.55) * 188;
        return {
          y,
          d: wavePath(y, 0.9 + t * 4.6, k * 1.7),
          o: 0.2 + t * 0.55,
          blue: k % 4 === 2,
          dur: 26 - t * 12,
          w: 0.8 + t * 0.6,
        };
      }),
    []
  );

  const stars = useMemo(
    () =>
      Array.from({ length: 70 }, (_, i) => ({
        x: 20 + rnd(i + 1) * (W - 40),
        y: 14 + rnd(i + 91) * (HORIZON - 70),
        r: 0.5 + rnd(i + 37) * 1.1,
        cross: i % 9 === 0,
        td: 2.6 + rnd(i + 5) * 3.4,
        tl: -rnd(i + 11) * 5,
      })),
    []
  );

  // constellation: the correlated alerts, drawn as a dotted blue polyline
  const constellation = "M870 58 L936 96 L1010 70 L1086 128 L1168 92";
  const ORIGIN = { x: 346, y: 136 };

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className={className}
      role="img"
      aria-label="Line illustration of a lighthouse beam investigating a sailboat at night"
      fill="none"
      stroke={WHITE}
      strokeWidth={1}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <defs>
        <pattern id="hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="5" stroke={WHITE} strokeOpacity="0.5" strokeWidth="0.9" />
        </pattern>
        <pattern id="hatch-fine" width="3.2" height="3.2" patternUnits="userSpaceOnUse" patternTransform="rotate(-35)">
          <line x1="0" y1="0" x2="0" y2="3.2" stroke={WHITE} strokeOpacity="0.38" strokeWidth="0.7" />
        </pattern>
        <linearGradient id="beam-line" gradientUnits="userSpaceOnUse" x1={ORIGIN.x} y1="0" x2="1560" y2="0">
          <stop offset="0" stopColor={BLUE} stopOpacity="1" />
          <stop offset="0.6" stopColor={BLUE} stopOpacity="0.55" />
          <stop offset="1" stopColor={BLUE} stopOpacity="0" />
        </linearGradient>
        <linearGradient id="beam-fill" gradientUnits="userSpaceOnUse" x1={ORIGIN.x} y1="0" x2="1560" y2="0">
          <stop offset="0" stopColor={BLUE} stopOpacity="0.3" />
          <stop offset="0.55" stopColor={BLUE} stopOpacity="0.07" />
          <stop offset="1" stopColor={BLUE} stopOpacity="0" />
        </linearGradient>
        <linearGradient id="sea-fade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={BG} stopOpacity="0" />
          <stop offset="1" stopColor={BG} stopOpacity="1" />
        </linearGradient>
        <clipPath id="sea-clip">
          <rect x="0" y={HORIZON} width={W} height={H - HORIZON} />
        </clipPath>
        <clipPath id="tower-shade">
          <path d="M342 392 L388 392 L364 176 L342 176 Z" />
        </clipPath>
      </defs>

      {/* ───────── sky ───────── */}
      <g stroke="none" fill={WHITE}>
        {stars.map((s, i) =>
          s.cross ? (
            <g key={i} stroke={WHITE} strokeWidth="0.8" className="twinkle" style={{ "--td": `${s.td}s`, "--tl": `${s.tl}s` } as React.CSSProperties}>
              <path d={`M${s.x - 4} ${s.y} H${s.x + 4} M${s.x} ${s.y - 4} V${s.y + 4}`} />
            </g>
          ) : (
            <circle key={i} cx={s.x} cy={s.y} r={s.r} className="twinkle" style={{ "--td": `${s.td}s`, "--tl": `${s.tl}s` } as React.CSSProperties} />
          )
        )}
      </g>

      {/* moon */}
      <g>
        <circle cx="1388" cy="118" r="44" />
        <path d="M1388 74 A44 44 0 0 0 1388 162 A32 44 0 0 1 1388 74 Z" fill="url(#hatch-fine)" stroke="none" />
        <circle cx="1388" cy="118" r="54" strokeOpacity="0.18" strokeDasharray="2 5" />
      </g>

      {/* constellation of correlated alerts */}
      <g stroke={BLUE} strokeOpacity="0.8" strokeDasharray="3 6">
        <path d={constellation} className="draw" style={{ "--len": 420, "--dl": "1.6s" } as React.CSSProperties} />
      </g>
      <g stroke={BLUE} fill={BG}>
        {[
          [870, 58],
          [936, 96],
          [1010, 70],
          [1086, 128],
          [1168, 92],
        ].map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r="3.2" className="twinkle" style={{ "--td": "3s", "--tl": `${-i * 0.6}s` } as React.CSSProperties} />
        ))}
      </g>

      {/* ───────── distant coast ───────── */}
      <g strokeOpacity="0.55">
        <path d="M600 404 C640 396 668 392 706 398 C740 384 774 382 812 396 C850 392 878 396 920 404" />
        <path d="M1280 404 C1320 392 1356 384 1402 392 C1440 380 1484 384 1530 400 L1600 404" />
        {[640, 664, 690, 760, 790, 1330, 1352, 1420, 1448, 1480].map((x, i) => (
          <path key={i} d={`M${x} ${398 - (i % 3) * 3} v-${5 + (i % 2) * 3}`} strokeOpacity="0.45" />
        ))}
      </g>

      {/* ───────── sea ───────── */}
      <g clipPath="url(#sea-clip)">
        <path d={`M0 ${HORIZON} H${W}`} strokeOpacity="0.9" />
        {waves.map((w, i) => (
          <g key={i} className="wave" style={{ "--wl": `-${WAVE_LEN}px`, "--wd": `${w.dur}s` } as React.CSSProperties}>
            <path
              d={w.d}
              stroke={w.blue ? BLUE : WHITE}
              strokeOpacity={w.blue ? Math.min(0.9, w.o + 0.25) : w.o}
              strokeWidth={w.w}
            />
          </g>
        ))}
        <rect x="0" y={HORIZON + 120} width={W} height={H - HORIZON - 120} fill="url(#sea-fade)" stroke="none" />
      </g>

      {/* ───────── beam ───────── */}
      <g className="beam" style={{ "--ox": `${ORIGIN.x}px`, "--oy": `${ORIGIN.y}px` } as React.CSSProperties}>
        <path d={`M${ORIGIN.x} ${ORIGIN.y} L1560 40 L1560 520 Z`} fill="url(#beam-fill)" stroke="none" />
        <path d={`M${ORIGIN.x} ${ORIGIN.y} L1560 40`} stroke="url(#beam-line)" strokeWidth="1.2" />
        <path d={`M${ORIGIN.x} ${ORIGIN.y} L1560 520`} stroke="url(#beam-line)" strokeWidth="1.2" />
        <path d={`M${ORIGIN.x} ${ORIGIN.y} L1560 280`} stroke="url(#beam-line)" strokeWidth="0.6" strokeDasharray="2 9" />
        {Array.from({ length: 18 }, (_, i) => {
          const t = 0.1 + rnd(i + 200) * 0.85;
          const x = ORIGIN.x + t * (1560 - ORIGIN.x);
          const spread = (520 - 40) * t * 0.5;
          const cy = ORIGIN.y + (280 - ORIGIN.y) * t;
          const y = cy + (rnd(i + 300) - 0.5) * spread * 1.6;
          return <circle key={i} cx={x} cy={y} r={0.9} fill={BLUE} stroke="none" className="twinkle" style={{ "--td": `${2 + rnd(i) * 3}s`, "--tl": `${-rnd(i + 9) * 4}s` } as React.CSSProperties} />;
        })}
      </g>
      {/* faint back-beam */}
      <path d={`M${ORIGIN.x} ${ORIGIN.y} L40 96 M${ORIGIN.x} ${ORIGIN.y} L40 176`} stroke={BLUE} strokeOpacity="0.28" strokeDasharray="2 7" />

      {/* ───────── island + lighthouse ───────── */}
      <g>
        {/* rock */}
        <path
          d="M96 414 L134 402 L168 406 L198 384 L236 392 L262 394 L394 394 L428 386 L458 398 L494 394 L528 410 L572 414 Z"
          fill={BG}
        />
        <path
          d="M96 414 L134 402 L168 406 L198 384 L236 392 L262 394 M394 394 L428 386 L458 398 L494 394 L528 410 L572 414"
        />
        <path d="M120 408 L150 404 M176 398 L210 394 M232 400 L258 398 M404 398 L440 392 M470 402 L506 400" strokeOpacity="0.5" />
        <path d="M110 412 L560 412" strokeOpacity="0.9" />
        <path d="M150 410 l30 -8 l8 8 M260 398 l-14 8 M400 400 l22 8 l24 -10 M486 402 l16 10" fill="url(#hatch)" strokeOpacity="0.65" />

        {/* tower */}
        <path d="M272 394 L388 394 L364 178 L296 178 Z" fill={BG} />
        <path d="M342 394 L388 394 L364 178 L342 178 Z" fill="url(#hatch)" stroke="none" />
        <path d="M272 394 L296 178 M388 394 L364 178" />
        {/* bands */}
        {[0.2, 0.4, 0.6, 0.8].map((t, i) => {
          const y = 394 - t * 216;
          const xl = 272 + (296 - 272) * t;
          const xr = 388 - (388 - 364) * t;
          return <path key={i} d={`M${xl} ${y} L${xr} ${y}`} strokeOpacity={i % 2 ? 0.9 : 0.5} />;
        })}
        {/* alternate black bands (solid) */}
        <path d="M279 351 L383 351 L379 308 L283 308 Z" fill={BLUE} fillOpacity="0.14" stroke="none" />
        <path d="M289 265 L371 265 L368 222 L292 222 Z" fill={BLUE} fillOpacity="0.14" stroke="none" />
        {/* door + windows */}
        <path d="M318 394 V372 a12 12 0 0 1 24 0 V394" fill={BG} />
        <path d="M318 372 h24" strokeOpacity="0.5" />
        <rect x="324" y="318" width="12" height="20" rx="6" fill={BG} />
        <rect x="326" y="252" width="9" height="16" rx="4.5" fill={BG} />
        <rect x="327" y="198" width="7" height="12" rx="3.5" fill={BG} />
        {/* gallery */}
        <path d="M284 178 H376 M280 170 H380 M284 178 L280 170 M376 178 L380 170" fill={BG} />
        {Array.from({ length: 11 }, (_, i) => (
          <path key={i} d={`M${284 + i * 9.2} 170 V158`} strokeOpacity="0.8" />
        ))}
        <path d="M284 158 H376" />
        {/* lantern room */}
        <path d="M300 158 V112 H362 V158" fill={BG} />
        <path d="M300 112 H362" />
        {[316, 331, 346].map((x) => (
          <path key={x} d={`M${x} 158 V112`} strokeOpacity="0.6" />
        ))}
        <path d="M296 112 C300 92 314 80 331 76 C348 80 362 92 366 112 Z" fill={BG} />
        <path d="M331 76 V58 M326 62 H336" />
        <path d="M324 98 C326 90 334 88 338 96" strokeOpacity="0.45" />
        {/* lamp glow */}
        <circle cx={ORIGIN.x - 15} cy={ORIGIN.y - 1} r="9" fill={BLUE} fillOpacity="0.25" stroke={BLUE} />
        <circle cx={ORIGIN.x - 15} cy={ORIGIN.y - 1} r="3" fill={WHITE} stroke="none" />
        <circle cx={ORIGIN.x - 15} cy={ORIGIN.y - 1} r="9" stroke={BLUE} className="sea-pulse" style={{ transformOrigin: `${ORIGIN.x - 15}px ${ORIGIN.y - 1}px` }} />
      </g>

      {/* foam at the base of the rock */}
      <g strokeOpacity="0.8">
        <path d="M70 418 q20 -5 40 0 t40 0 M486 420 q20 -5 40 0 t40 0 t40 0" className="wave" style={{ "--wl": "-80px", "--wd": "9s" } as React.CSSProperties} />
      </g>

      {/* reflection of the tower */}
      <g strokeOpacity="0.5">
        {Array.from({ length: 9 }, (_, i) => (
          <path key={i} d={`M${318 + (i % 3) * 8 - 6} ${424 + i * 11} h${34 - i * 2.5}`} strokeOpacity={0.55 - i * 0.05} />
        ))}
      </g>
      <g stroke={BLUE} strokeOpacity="0.7">
        {[0, 1, 2].map((i) => (
          <path key={i} d={`M${326 - i * 3} ${430 + i * 18} h${28 + i * 4}`} strokeOpacity={0.7 - i * 0.15} />
        ))}
      </g>

      {/* ───────── sailboat ───────── */}
      <g className="boat-bob" style={{ transformOrigin: "1180px 500px" } as React.CSSProperties}>
        <path d="M1182 376 V478" />
        <path d="M1186 384 V470 H1240 Z" fill={BG} />
        <path d="M1186 384 V470 H1240 Z" fill="url(#hatch-fine)" stroke="none" />
        <path d="M1178 392 V470 H1130 Z" fill={BG} />
        <path d="M1178 428 L1148 470 M1178 410 L1138 470" strokeOpacity="0.35" />
        <path d="M1122 478 H1250 C1240 496 1212 506 1170 506 C1148 506 1130 494 1122 478 Z" fill={BG} />
        <path d="M1126 484 H1244" strokeOpacity="0.5" />
        <path d="M1182 376 l16 4 l-16 5 Z" fill={BLUE} stroke={BLUE} />
      </g>
      <g strokeOpacity="0.5">
        {[0, 1, 2, 3].map((i) => (
          <path key={i} d={`M${1130 + i * 10} ${514 + i * 11} h${86 - i * 14}`} strokeOpacity={0.55 - i * 0.1} />
        ))}
      </g>

      {/* reticle on the boat: root cause */}
      <g stroke={BLUE} strokeWidth="1.3">
        {[
          "M1090 372 V354 H1108",
          "M1264 354 H1282 V372",
          "M1090 502 V520 H1108",
          "M1264 520 H1282 V502",
        ].map((d, i) => (
          <path key={i} d={d} className="draw" style={{ "--len": 60, "--dl": `${2.2 + i * 0.12}s` } as React.CSSProperties} />
        ))}
        <path d="M1186 437 m-14 0 h8 M1198 437 h8 M1186 425 v8 M1186 441 v8" strokeOpacity="0.75" strokeWidth="1" />
      </g>

      {/* human-gate buoy */}
      <g>
        <path d="M1478 412 L1490 412 L1487 396 L1481 396 Z" fill={BG} />
        <path d="M1484 396 V382" />
        <circle cx="1484" cy="379" r="2.4" fill={BLUE} stroke="none" className="twinkle" style={{ "--td": "1.6s" } as React.CSSProperties} />
        <rect x="1472" y="412" width="24" height="6" rx="3" fill={BG} />
        <path d="M1470 424 q14 -4 28 0" strokeOpacity="0.6" />
      </g>

      {/* ───────── callouts ───────── */}
      <g fontFamily="var(--font-mono)" fontSize="11" letterSpacing="1.4" stroke="none">
        {/* 01 signal */}
        <g>
          <path d="M331 56 V30 H236" stroke={WHITE} strokeOpacity="0.55" fill="none" />
          <circle cx="331" cy="56" r="2.2" fill={BLUE} stroke="none" />
          <text x="228" y="34" textAnchor="end" fill={BLUE}>01</text>
          <text x="198" y="34" textAnchor="end" fill={WHITE} fillOpacity="0.85">SIGNAL DETECTED</text>
        </g>
        {/* 02 investigate */}
        <g>
          <path d="M800 100 V70" stroke={WHITE} strokeOpacity="0.55" fill="none" />
          <circle cx="800" cy="100" r="2.2" fill={BLUE} stroke="none" />
          <text x="808" y="68" fill={BLUE}>02</text>
          <text x="832" y="68" fill={WHITE} fillOpacity="0.85">INVESTIGATE · 13 TOOL CALLS</text>
        </g>
        {/* 03 root cause */}
        <g>
          <path d="M1186 354 V316 H1092" stroke={WHITE} strokeOpacity="0.55" fill="none" />
          <text x="1084" y="320" textAnchor="end" fill={WHITE} fillOpacity="0.85">ROOT CAUSE · 68%</text>
          <text x="946" y="320" textAnchor="end" fill={BLUE}>03</text>
        </g>
        {/* 04 gate */}
        <g>
          <path d="M1484 372 V344" stroke={WHITE} strokeOpacity="0.55" fill="none" />
          <text x="1484" y="332" textAnchor="middle" fill={BLUE}>04</text>
          <text x="1484" y="316" textAnchor="middle" fill={WHITE} fillOpacity="0.85">HUMAN GATE</text>
        </g>
      </g>
    </svg>
  );
}

/** Footer wave field: the same sea, edge-to-edge, fading in from black. */
export function NoirWaves({ className = "" }: { className?: string }) {
  const lines = useMemo(
    () =>
      Array.from({ length: 11 }, (_, k) => {
        const t = k / 10;
        const y = 26 + Math.pow(t, 1.35) * 150;
        return { d: wavePath(y, 1.2 + t * 5, k * 2.1), o: 0.18 + t * 0.6, blue: k % 4 === 1, dur: 30 - t * 14 };
      }),
    []
  );
  return (
    <svg viewBox="0 0 1600 200" className={className} aria-hidden="true" fill="none" strokeLinecap="round" preserveAspectRatio="none">
      <defs>
        <linearGradient id="foot-fade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={BG} stopOpacity="1" />
          <stop offset="0.45" stopColor={BG} stopOpacity="0" />
        </linearGradient>
      </defs>
      {lines.map((l, i) => (
        <g key={i} className="wave" style={{ "--wl": `-${WAVE_LEN}px`, "--wd": `${l.dur}s` } as React.CSSProperties}>
          <path d={l.d} stroke={l.blue ? BLUE : WHITE} strokeOpacity={l.blue ? Math.min(0.9, l.o + 0.25) : l.o} strokeWidth={0.9} />
        </g>
      ))}
      <rect width="1600" height="200" fill="url(#foot-fade)" />
    </svg>
  );
}
