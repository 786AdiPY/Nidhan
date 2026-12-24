/**
 * GPU backdrop for the pitch deck.
 *
 * One full-screen fragment shader draws a domain-warped noise field as blue
 * contour lines (the "hints of blue lines" from the Noir theme), with a halftone
 * dot layer, a pointer lens, and a transition ripple. Everything per-pixel runs
 * on the GPU; JS only tweens a handful of uniforms.
 *
 * - WebGL2 first, WebGL1 (+ OES_standard_derivatives) second, else `null`
 *   so the caller can show the static CSS fallback.
 * - Palette is read from the app's CSS tokens, so dark/light just work.
 * - Resolution scales down automatically when frames run long.
 * - `prefers-reduced-motion`: one still frame, redrawn on resize/theme only.
 */

export interface Palette {
  bg: [number, number, number];
  ink: [number, number, number];
  accent: [number, number, number];
  light: boolean;
}

export interface Look {
  /** Where on the noise field this slide "lives". Tweened, so the terrain morphs. */
  seed: [number, number];
  /** Contour visibility, 0 – 1. */
  lines: number;
  /** Halftone dot layer, 0 – 1. */
  dots: number;
  /** Contour density (levels across the field). */
  density: number;
}

export interface Backdrop {
  setLook(look: Look): void;
  /** Fire the transition ripple. dir: 1 = forward, -1 = back. */
  pulse(dir: 1 | -1): void;
  setPointer(x: number, y: number): void;
  setPalette(p: Palette): void;
  resize(): void;
  dispose(): void;
}

const VERT = `
attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

const FRAG_BODY = `
precision highp float;

uniform vec2  uRes;
uniform float uTime;
uniform vec2  uPointer;
uniform float uTrans;
uniform float uDir;
uniform vec2  uSeed;
uniform float uLines;
uniform float uDots;
uniform float uDensity;
uniform vec3  uBg;
uniform vec3  uInk;
uniform vec3  uAccent;
uniform float uLight;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  mat2 r = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 5; i++) {
    v += a * vnoise(p);
    p = r * p * 2.03 + 11.7;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 frag = gl_FragCoord.xy;
  vec2 uv = frag / uRes;
  float aspect = uRes.x / uRes.y;
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0);
  vec2 ptr = (uPointer - 0.5) * vec2(aspect, 1.0);

  float rip;
  float h;
  {
    vec2 sp = p;
    vec2 q = vec2(
      fbm(sp * 0.9 + uSeed + vec2(0.0, uTime * 0.020)),
      fbm(sp * 0.9 + uSeed + vec2(5.2, 1.3) - vec2(uTime * 0.016, 0.0))
    );
    h = fbm(sp * 0.8 + 1.7 * q + uSeed * 0.6);
    float dp = length(sp - ptr);
    h += 0.10 * exp(-dp * dp * 5.0);
    vec2 origin = vec2(-uDir * 0.9 * aspect, 0.0);
    float d = length(sp - origin);
    float front = uTrans * (aspect * 2.2);
    float env = exp(-abs(d - front) * 3.0) * (1.0 - smoothstep(0.55, 1.0, uTrans));
    rip = env;
    h += 0.20 * env * sin((d - front) * 13.0);
  }

  // Contour lines (anti-aliased with screen-space derivatives).
  float f = h * uDensity;
  float fw = max(fwidth(f), 1e-4);
  float dist = abs(fract(f - 0.5) - 0.5) / fw;          // pixels from nearest level
  float line = 1.0 - smoothstep(0.35, 1.25, dist);
  float idx = floor(f + 0.5);
  float major = step(abs(mod(idx, 5.0)), 0.5);           // every 5th level
  float lineMajor = line * major;

  // Keep the centre calm so slide copy stays legible; lines live toward the edges.
  vec2 c = (uv - 0.5) * vec2(1.0, 1.15);
  float edge = smoothstep(0.10, 0.78, length(c));
  float calm = mix(0.22, 1.0, edge);

  // Halftone dots.
  float cell = 18.0;
  vec2 g = frag / cell;
  vec2 gi = floor(g);
  vec2 gf = fract(g) - 0.5;
  float level = clamp(h * 1.5 - 0.35, 0.0, 1.0);
  float rad = level * 0.34;
  float dot_ = 1.0 - smoothstep(rad - 0.08, rad + 0.04, length(gf));
  dot_ *= step(0.02, level);

  vec3 col = uBg;
  float inkA = mix(0.16, 0.13, uLight);
  float majA = mix(0.55, 0.50, uLight);

  col = mix(col, uInk,    line * inkA * uLines * calm);
  col = mix(col, uAccent, lineMajor * majA * uLines * calm);
  col = mix(col, uAccent, dot_ * 0.22 * uDots * calm);

  // Ripple glow + soft aurora from the accent side.
  col += uAccent * rip * 0.10 * mix(1.0, 0.6, uLight);
  float aur = exp(-length(uv - vec2(0.88, 0.08)) * 2.6);
  col += uAccent * aur * mix(0.07, 0.05, uLight);

  // Vignette + a whisper of grain to kill banding.
  float vig = smoothstep(1.15, 0.35, length((uv - 0.5) * vec2(aspect * 0.8, 1.0)));
  col = mix(uBg, col, mix(0.55, 1.0, vig));
  col += (hash21(frag + fract(uTime)) - 0.5) * 0.012;

  gl_FragColor = vec4(col, 1.0);
}
`;

const FRAG_GL1 = `#extension GL_OES_standard_derivatives : enable\n${FRAG_BODY}`;
const FRAG_GL2 = `#version 300 es
${FRAG_BODY.replace("void main()", "out vec4 outColor;\nvoid main()").replace("gl_FragColor =", "outColor =")}`;
const VERT_GL2 = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

function compile(gl: WebGLRenderingContext | WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    if (import.meta.env.DEV) console.warn("[pitch gpu] shader:", gl.getShaderInfoLog(sh));
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Resolve a CSS colour token (hex, rgb(), color-mix …) to 0–1 RGB by letting the browser compute it. */
export function readPalette(): Palette {
  const probe = document.createElement("span");
  probe.style.cssText = "position:absolute;visibility:hidden;pointer-events:none";
  document.body.appendChild(probe);
  const rgb = (v: string): [number, number, number] => {
    probe.style.color = v;
    const m = getComputedStyle(probe).color.match(/[\d.]+/g) ?? ["0", "0", "0"];
    return [Number(m[0]) / 255, Number(m[1]) / 255, Number(m[2]) / 255];
  };
  const palette: Palette = {
    bg: rgb("var(--color-canvas)"),
    ink: rgb("var(--color-ink)"),
    accent: rgb("var(--color-accent)"),
    light: document.documentElement.dataset.theme === "light",
  };
  probe.remove();
  return palette;
}

const ease = (t: number) => 1 - Math.pow(1 - t, 3);

export function createBackdrop(canvas: HTMLCanvasElement, initialLook: Look, onContextLost?: () => void): Backdrop | null {
  const attrs: WebGLContextAttributes = { antialias: false, alpha: false, powerPreference: "high-performance", depth: false, stencil: false };
  let gl2 = canvas.getContext("webgl2", attrs) as WebGL2RenderingContext | null;
  let gl: WebGLRenderingContext | WebGL2RenderingContext | null = gl2;
  if (!gl) gl = (canvas.getContext("webgl", attrs) ?? canvas.getContext("experimental-webgl", attrs)) as WebGLRenderingContext | null;
  if (!gl) return null;
  if (!gl2) {
    if (!gl.getExtension("OES_standard_derivatives")) return null;
  }

  const vs = compile(gl, gl.VERTEX_SHADER, gl2 ? VERT_GL2 : VERT);
  const fs = compile(gl, gl.FRAGMENT_SHADER, gl2 ? FRAG_GL2 : FRAG_GL1);
  const prog = gl.createProgram();
  if (!vs || !fs || !prog) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, "aPos");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  const U = (n: string) => gl!.getUniformLocation(prog, n);
  const u = {
    res: U("uRes"), time: U("uTime"), pointer: U("uPointer"), trans: U("uTrans"), dir: U("uDir"),
    seed: U("uSeed"), lines: U("uLines"), dots: U("uDots"), density: U("uDensity"),
    bg: U("uBg"), ink: U("uInk"), accent: U("uAccent"), light: U("uLight"),
  };

  const still = prefersReducedMotion();
  let palette = readPalette();
  let cur: Look = { ...initialLook, seed: [...initialLook.seed] as [number, number] };
  let target: Look = cur;
  let pointer: [number, number] = [0.5, 0.5];
  let pointerTarget: [number, number] = [0.5, 0.5];
  let trans = 1;
  let transStart = 0;
  let dir: 1 | -1 = 1;
  // The contours drift slowly, so 1× resolution and 30 fps look the same and keep the GPU (and fans) quiet.
  let scale = Math.min(window.devicePixelRatio || 1, 1);
  const MIN_SCALE = 0.55;
  const FRAME_MS = 1000 / 30;
  let raf = 0;
  let last = performance.now();
  let slow = 0;
  let disposed = false;
  let lost = false;

  const fit = () => {
    const w = Math.max(2, Math.floor(canvas.clientWidth * scale));
    const h = Math.max(2, Math.floor(canvas.clientHeight * scale));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl!.viewport(0, 0, canvas.width, canvas.height);
  };

  const draw = (now: number) => {
    if (lost) return;
    const t = still ? 12 : now / 1000;
    gl!.uniform2f(u.res, canvas.width, canvas.height);
    gl!.uniform1f(u.time, t);
    gl!.uniform2f(u.pointer, pointer[0], pointer[1]);
    gl!.uniform1f(u.trans, trans);
    gl!.uniform1f(u.dir, dir);
    gl!.uniform2f(u.seed, cur.seed[0], cur.seed[1]);
    gl!.uniform1f(u.lines, cur.lines);
    gl!.uniform1f(u.dots, cur.dots);
    gl!.uniform1f(u.density, cur.density);
    gl!.uniform3f(u.bg, ...palette.bg);
    gl!.uniform3f(u.ink, ...palette.ink);
    gl!.uniform3f(u.accent, ...palette.accent);
    gl!.uniform1f(u.light, palette.light ? 1 : 0);
    gl!.drawArrays(gl!.TRIANGLES, 0, 3);
  };

  const frame = (now: number) => {
    if (disposed) return;
    // Full rate only while a transition ripple is running.
    if (trans >= 1 && now - last < FRAME_MS - 2) {
      raf = requestAnimationFrame(frame);
      return;
    }
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;

    // Ease the look toward the target (terrain morphs between slides).
    const k = 1 - Math.exp(-dt * 3.2);
    cur = {
      seed: [cur.seed[0] + (target.seed[0] - cur.seed[0]) * k, cur.seed[1] + (target.seed[1] - cur.seed[1]) * k],
      lines: cur.lines + (target.lines - cur.lines) * k,
      dots: cur.dots + (target.dots - cur.dots) * k,
      density: cur.density + (target.density - cur.density) * k,
    };
    const pk = 1 - Math.exp(-dt * 6);
    pointer = [pointer[0] + (pointerTarget[0] - pointer[0]) * pk, pointer[1] + (pointerTarget[1] - pointer[1]) * pk];
    if (trans < 1) trans = Math.min(1, ease((now - transStart) / 1500));

    // Adaptive resolution: if frames keep running long, drop the render scale.
    if (dt > 0.05) slow++;
    else slow = Math.max(0, slow - 1);
    if (slow > 24 && scale > MIN_SCALE) {
      scale = Math.max(MIN_SCALE, scale * 0.8);
      slow = 0;
      fit();
    }

    draw(now);
    raf = requestAnimationFrame(frame);
  };

  const handleLost = (e: Event) => {
    e.preventDefault();
    lost = true;
    cancelAnimationFrame(raf);
    onContextLost?.();
  };
  canvas.addEventListener("webglcontextlost", handleLost);

  fit();
  if (still) draw(performance.now());
  else raf = requestAnimationFrame(frame);

  return {
    setLook(look) {
      target = look;
      if (still) {
        cur = look;
        draw(performance.now());
      }
    },
    pulse(d) {
      if (still) return;
      dir = d;
      trans = 0;
      transStart = performance.now();
    },
    setPointer(x, y) {
      pointerTarget = [x, 1 - y];
    },
    setPalette(p) {
      palette = p;
      if (still) draw(performance.now());
    },
    resize() {
      fit();
      if (still) draw(performance.now());
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      canvas.removeEventListener("webglcontextlost", handleLost);
      gl!.deleteProgram(prog);
      gl!.deleteShader(vs);
      gl!.deleteShader(fs);
      gl!.deleteBuffer(buf);
      gl!.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
