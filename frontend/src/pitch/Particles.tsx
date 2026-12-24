import React, { useEffect, useMemo, useRef, useState } from "react";
import { layout, PixelText } from "../components/PixelText";
import { prefersReducedMotion, readPalette } from "./gpu";
import { useLive } from "./steps";

/**
 * The wordmark as a GPU particle system: every point starts somewhere in a
 * noise cloud and flies to its cell; the cursor pushes points aside. All motion
 * is computed in the vertex shader, so JS only updates time and pointer.
 * Falls back to the static SVG wordmark (thumbnails, exits, no WebGL, reduced motion).
 */
const ROWS = 9;

const VERT = `
attribute vec2 aHome;
attribute vec4 aSeed;
uniform vec2 uSize;
uniform float uTime;
uniform vec2 uPointer;
uniform float uDpr;
varying float vGlow;
void main() {
  float t = clamp((uTime - 0.15 - aSeed.z * 0.9 - aHome.x / uSize.x * 0.5) / 1.5, 0.0, 1.0);
  float e = 1.0 - pow(1.0 - t, 4.0);
  vec2 from = vec2(aSeed.x * uSize.x * 1.3 - uSize.x * 0.15, aSeed.y * uSize.y * 2.6 - uSize.y * 0.8);
  vec2 p = mix(from, aHome, e);
  // swirl while travelling
  float sw = (1.0 - e) * 160.0;
  p += sw * vec2(sin(uTime * 2.1 + aSeed.w * 6.28), cos(uTime * 1.7 + aSeed.x * 6.28));
  // breathing
  p += 0.7 * vec2(sin(uTime * 1.3 + aSeed.w * 40.0), cos(uTime * 1.1 + aSeed.y * 40.0));
  // pointer repulsion
  vec2 d = p - uPointer;
  float r = length(d);
  float push = exp(-r * r / 9000.0);
  p += normalize(d + 0.001) * push * (70.0 + aSeed.z * 90.0);
  // travelling scan band
  float band = fract(uTime * 0.16) * 1.8 - 0.4;
  float scan = exp(-pow((p.y / uSize.y - band) * 9.0, 2.0));
  vGlow = clamp(scan + push + (1.0 - e), 0.0, 1.0);
  vec2 clip = p / uSize * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y * (uSize.y / (uSize.y + 2.0 * PAD)), 0.0, 1.0);
  gl_PointSize = (5.4 + scan * 1.2 - (1.0 - e) * 2.0) * uDpr;
}
`;

const FRAG = `
precision mediump float;
uniform vec3 uInk;
uniform vec3 uAccent;
varying float vGlow;
void main() {
  gl_FragColor = vec4(mix(uInk, uAccent, vGlow), 1.0);
}
`;

const PAD = 110;

export function ParticleWordmark({ width = 1680 }: { width?: number }) {
  const live = useLive();
  const ref = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  // Memoised: a new array each render would restart the particle animation.
  const { runs, width: cols } = useMemo(() => layout("NIRNAY"), []);
  const cell = width / cols;
  const height = cell * ROWS;
  const use = live && !failed && !prefersReducedMotion();

  useEffect(() => {
    const canvas = ref.current;
    if (!use || !canvas) return;
    const gl = canvas.getContext("webgl", { alpha: true, antialias: false, premultipliedAlpha: false });
    if (!gl) {
      setFailed(true);
      return;
    }
    const make = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, make(gl.VERTEX_SHADER, `#define PAD ${PAD.toFixed(1)}\n${VERT}`));
    gl.attachShader(prog, make(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      setFailed(true);
      return;
    }
    gl.useProgram(prog);

    // 8 × 8 points per cell
    const PER = 8;
    const data: number[] = [];
    let n = 7;
    const rand = () => {
      n = (n * 16807) % 2147483647;
      return n / 2147483647;
    };
    for (const r of runs) {
      for (let i = 0; i < r.w * PER; i++) {
        for (let j = 0; j < PER; j++) {
          data.push((r.x + (i + 0.5) / PER) * cell, (r.y + (j + 0.5) / PER) * cell, rand(), rand(), rand(), rand());
        }
      }
    }
    const count = data.length / 6;
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    const aHome = gl.getAttribLocation(prog, "aHome");
    const aSeed = gl.getAttribLocation(prog, "aSeed");
    gl.enableVertexAttribArray(aHome);
    gl.vertexAttribPointer(aHome, 2, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(aSeed);
    gl.vertexAttribPointer(aSeed, 4, gl.FLOAT, false, 24, 8);

    const U = (name: string) => gl.getUniformLocation(prog, name);
    const uTime = U("uTime");
    const uPointer = U("uPointer");
    const uDpr = U("uDpr");
    const uInk = U("uInk");
    const uAccent = U("uAccent");
    gl.uniform2f(U("uSize"), width, height);

    let palette = readPalette();
    const theme = new MutationObserver(() => (palette = readPalette()));
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

    const pointer = { x: -9999, y: -9999 };
    const onMove = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      if (!r.width) return;
      pointer.x = ((e.clientX - r.left) / r.width) * width;
      pointer.y = ((e.clientY - r.top) / r.height) * (height + PAD * 2) - PAD;
    };
    window.addEventListener("pointermove", onMove);

    let raf = 0;
    const start = performance.now();
    const frame = (now: number) => {
      // canvas is backed at on-screen resolution, so points stay crisp at any stage scale
      const shown = canvas.getBoundingClientRect().width / width || 1;
      const dpr = shown * Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(width * dpr);
      const h = Math.round((height + PAD * 2) * dpr);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, w, h);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(uTime, (now - start) / 1000);
      gl.uniform2f(uPointer, pointer.x, pointer.y);
      gl.uniform1f(uDpr, dpr);
      gl.uniform3f(uInk, ...(palette.light ? palette.ink : ([1, 1, 1] as [number, number, number])));
      gl.uniform3f(uAccent, ...palette.accent);
      gl.drawArrays(gl.POINTS, 0, count);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      theme.disconnect();
      window.removeEventListener("pointermove", onMove);
      gl.deleteBuffer(buf);
      gl.deleteProgram(prog);
    };
  }, [use, runs, cell, height, width]);

  if (!use) return <PixelText text="NIRNAY" className="block h-auto w-[1680px] text-strong" />;
  return (
    <div className="relative" style={{ width, height }} role="img" aria-label="NIRNAY">
      <canvas ref={ref} className="absolute left-0" style={{ top: -PAD, width, height: height + PAD * 2 }} />
    </div>
  );
}
