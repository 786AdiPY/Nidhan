import React, { useMemo } from "react";
import { useCountUp } from "../hooks/motion";

/**
 * 5×9 bitmap display face, drawn cell by cell as SVG. Strokes are one cell wide,
 * so at wordmark scale every corner steps like the reference. Only the glyphs the
 * product needs are defined; unknown characters render as a gap.
 */
const GLYPHS: Record<string, string[]> = {
  N: ["#...#", "##..#", "##..#", "#.#.#", "#.#.#", "#.#.#", "#..##", "#..##", "#...#"],
  I: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#..", "..#..", "#####"],
  R: ["####.", "#...#", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#", "#...#"],
  A: ["..#..", ".#.#.", "#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  Y: ["#...#", "#...#", ".#.#.", ".#.#.", "..#..", "..#..", "..#..", "..#..", "..#.."],
  "0": [".###.", "#...#", "#...#", "#..##", "#.#.#", "##..#", "#...#", "#...#", ".###."],
  "1": ["..#..", ".##..", "..#..", "..#..", "..#..", "..#..", "..#..", "..#..", ".###."],
  "2": [".###.", "#...#", "....#", "....#", "...#.", "..#..", ".#...", "#....", "#####"],
  "3": [".###.", "#...#", "....#", "....#", "..##.", "....#", "....#", "#...#", ".###."],
  "4": ["...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#.", "...#.", "...#."],
  "5": ["#####", "#....", "#....", "####.", "....#", "....#", "....#", "#...#", ".###."],
  "6": [".###.", "#....", "#....", "####.", "#...#", "#...#", "#...#", "#...#", ".###."],
  "7": ["#####", "....#", "....#", "...#.", "..#..", "..#..", ".#...", ".#...", ".#..."],
  "8": [".###.", "#...#", "#...#", ".###.", "#...#", "#...#", "#...#", "#...#", ".###."],
  "9": [".###.", "#...#", "#...#", "#...#", ".####", "....#", "....#", "....#", ".###."],
  "%": ["##..#", "##..#", "...#.", "...#.", "..#..", ".#...", ".#...", "#..##", "#..##"],
  "+": [".....", ".....", "..#..", "..#..", "#####", "..#..", "..#..", ".....", "....."],
  ".": [".", ".", ".", ".", ".", ".", ".", "##", "##"],
};

const ROWS = 9;
const GAP = 1;

interface Run {
  x: number;
  y: number;
  w: number;
}

export function layout(text: string): { runs: Run[]; width: number } {
  const runs: Run[] = [];
  let cursor = 0;
  for (const ch of text.toUpperCase()) {
    const g = GLYPHS[ch];
    if (!g) {
      cursor += 3 + GAP;
      continue;
    }
    const cols = g[0].length;
    g.forEach((row, y) => {
      let x = 0;
      while (x < cols) {
        if (row[x] !== "#") {
          x++;
          continue;
        }
        let w = 1;
        while (x + w < cols && row[x + w] === "#") w++;
        runs.push({ x: cursor + x, y, w });
        x += w;
      }
    });
    cursor += cols + GAP;
  }
  return { runs, width: Math.max(1, cursor - GAP) };
}

/** Cheap deterministic hash → [0,1) so the dissolve-in order is stable across renders. */
function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

export function PixelText({
  text,
  className = "",
  animate = false,
  scan = false,
  label,
  ...rest
}: {
  text: string;
  className?: string;
  /** Cells assemble in a scattered order on mount. */
  animate?: boolean;
  /** A thin blue scan-line sweeps over the glyphs. */
  scan?: boolean;
  label?: string;
} & Pick<React.SVGAttributes<SVGSVGElement>, "aria-hidden">) {
  const { runs, width } = useMemo(() => layout(text), [text]);

  return (
    <svg
      role={rest["aria-hidden"] ? undefined : "img"}
      aria-label={rest["aria-hidden"] ? undefined : label ?? text}
      aria-hidden={rest["aria-hidden"]}
      viewBox={`0 0 ${width} ${ROWS}`}
      className={className}
      fill="currentColor"
      shapeRendering="crispEdges"
      preserveAspectRatio="xMidYMid meet"
    >
      {runs.map((r, i) => (
        <rect
          key={i}
          x={r.x}
          y={r.y}
          width={r.w}
          height={1}
          className={animate ? "px-cell" : undefined}
          style={animate ? ({ "--pd": Math.round(hash(i + 1) * 900 + r.x * 12) } as React.CSSProperties) : undefined}
        />
      ))}
      {scan && (
        <g aria-hidden="true" className="px-scan" style={{ mixBlendMode: "normal" }}>
          <rect x={-1} y={0} width={width + 2} height={0.07} fill="var(--color-accent)" />
          <rect x={-1} y={-0.25} width={width + 2} height={0.45} fill="url(#px-glow)" opacity={0.28} />
        </g>
      )}
      <defs>
        <linearGradient id="px-glow" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--color-accent)" stopOpacity="0" />
          <stop offset="0.5" stopColor="var(--color-accent)" stopOpacity="0.9" />
          <stop offset="1" stopColor="var(--color-accent)" stopOpacity="0" />
        </linearGradient>
      </defs>
    </svg>
  );
}

/** Pixel-face integer that counts up to `value`. */
export function PixelNumber({ value, suffix = "", className = "" }: { value: number; suffix?: string; className?: string }) {
  const v = useCountUp(value);
  return <PixelText text={`${v}${suffix}`} label={`${value}${suffix}`} className={className} />;
}
