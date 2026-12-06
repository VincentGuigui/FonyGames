import podSheet from './art/pod.png?url&no-inline';
import boostIcon from './art/icon-boost.png?url&no-inline';
import jumpIcon from './art/icon-jump.png?url&no-inline';
import { bend, irisSpan, twistAt, type Obstacle, type Tunnel } from '../../../../shared/vortex';

/**
 * Vortex's renderer: hand-written WebGL2, no library (spec §12).
 *
 * Two programs. The tube is a grid of rings whose shape is computed in the
 * vertex shader; everything else — rings, fins, walls, pods, the gauge, the core —
 * is a quad whose shape is drawn by the fragment shader. World units are
 * metres, the pod's own `s` is z = 0 and the tunnel runs towards −z.
 */

/** The pod's sheet (`art/pod.png`, cut from the asteroid game's ship): four poses top to bottom — the first on the wall, the last in the safe zone, the ones between as it lifts off or comes back. */
const POD_ROWS = 4;
const podRow = (depth: number): number => Math.round(depth * (POD_ROWS - 1));

export const R = 4;
const SPACING = 5;
const RINGS = 64;
const SEGMENTS = 48;
const BEHIND = 12;
const AHEAD = RINGS * SPACING - BEHIND - SPACING;

export type Sprite = 'ring' | 'fin' | 'wall' | 'pod' | 'core' | 'gauge' | 'burst' | 'icon' | 'speed';
const KIND: Record<Sprite, number> = { ring: 0, fin: 1, wall: 2, pod: 4, core: 5, gauge: 6, burst: 7, icon: 8, speed: 9 };

/** The two bonus icons (`art/icon-*.png`): boost, then the jump to the safe zone. They are glows on black, so black is see-through. */
const ICONS = [boostIcon, jumpIcon];

/** How long a touched ring takes to blow apart, ms. */
export const BURST_MS = 550;

/** What names a ring: nothing else shares its place. */
export const ringKey = (o: { s: number; theta: number }): string => `${o.s}|${o.theta}`;

/** A ring the pod has touched: where it was, and how long ago. */
export type Burst = { s: number; theta: number; age: number };

export type PodView = {
  s: number;
  theta: number;
  /** How far from the wall to the eye the pod is: 0 on the wall, 1 in the centre. */
  depth: number;
  tint: [number, number, number];
  wobble: boolean;
};

export type Frame = {
  /** Device pixels. */
  width: number;
  height: number;
  /** ms since the start. */
  ms: number;
  seed: number;
  tunnel: Tunnel;
  me: PodView;
  /** The speed gauge above my pod, 0..1: 0.5 is the normal speed, 1 is twice that. */
  gauge: number;
  /** The speed written above the gauge, in km/h as the game shows them. */
  kmh: number;
  /** How far sideways the pod is pulled, 0..1: the camera backs off so a pod on a side wall stays in view. */
  pull: number;
  rivals: PodView[];
  /** Drag mode: the camera rolls so the pod sits at the bottom of the screen. */
  roll: boolean;
  /** 0..1, how fast the pod is going, for the field of view. */
  speed: number;
  /** Rings just touched, drawn exploding; and every ring touched this round, which stay gone. */
  bursts: Burst[];
  gone: ReadonlySet<string>;
  /** The bonuses are charged: an icon for each shows either side of the ship. */
  ready: boolean;
  /** 0..1, how close to top speed: the camera pulls back and shakes as it rises. */
  rush: number;
  reduced: boolean;
};

/** Where the two bonus icons are on screen, as fractions of the canvas (0..1, y down). */
export type IconSpots = { boost: { x: number; y: number }; jump: { x: number; y: number } };

/** `draw` says where the icons ended up, or null when there are none: that is what a tap is tested against. */
export type Renderer = { draw: (f: Frame) => IconSpots | null; dispose: () => void };

const TUBE_VS = `#version 300 es
precision highp float;
in vec2 aGrid;
uniform mat4 uVP;
uniform float uS0;
uniform float uMeS;
uniform vec2 uBend[${RINGS}];
uniform float uTwist[${RINGS}];
out float vS;
out float vTh;
out float vDepth;
out float vTwist;
void main() {
  int i = int(aGrid.x);
  float s = uS0 + aGrid.x * ${SPACING.toFixed(1)};
  float th = aGrid.y / ${SEGMENTS.toFixed(1)} * 6.2831853;
  vec2 b = uBend[i];
  vec3 p = vec3(${R.toFixed(1)} * sin(th) + b.x, -${R.toFixed(1)} * cos(th) + b.y, -(s - uMeS));
  vS = s;
  vTh = th;
  vDepth = s - uMeS;
  vTwist = uTwist[i];
  gl_Position = uVP * vec4(p, 1.0);
}`;

const TUBE_FS = `#version 300 es
precision highp float;
in float vS;
in float vTh;
in float vDepth;
in float vTwist;
uniform float uTime;
out vec4 outColor;
void main() {
  float swirl = vS * 0.02 + uTime * (0.25 + 1.5 * abs(vTwist)) * sign(vTwist + 0.0001);
  vec3 a = vec3(0.85, 0.28, 0.94);
  vec3 b = vec3(0.13, 0.83, 0.93);
  vec3 base = mix(a, b, 0.5 + 0.5 * sin(vTh * 2.0 + swirl));
  if (abs(vTwist) > 0.0) base = mix(base, vec3(1.0, 0.6, 0.2), 0.45);
  float band = step(0.5, fract(vS / 10.0));
  float lines = smoothstep(0.96, 1.0, abs(cos(vTh * 6.0 + swirl)));
  vec3 col = base * (0.28 + 0.12 * band) + lines * 0.55 * base;
  float fog = clamp(vDepth / ${AHEAD.toFixed(1)}, 0.0, 1.0);
  col = mix(col, vec3(0.04, 0.0, 0.09), fog * fog);
  outColor = vec4(col, 1.0);
}`;

const SPRITE_VS = `#version 300 es
precision highp float;
in vec2 aCorner;
uniform mat4 uVP;
uniform vec3 uCentre;
uniform vec3 uU;
uniform vec3 uV;
out vec2 vUv;
void main() {
  vUv = aCorner;
  gl_Position = uVP * vec4(uCentre + aCorner.x * uU + aCorner.y * uV, 1.0);
}`;

const SPRITE_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform int uKind;
uniform vec4 uColor;
uniform vec4 uParam;
uniform float uFog;
uniform sampler2D uTex;
uniform sampler2D uIcons;
out vec4 outColor;
float gap(float a, float b) { return abs(mod(a - b + 3.14159265, 6.2831853) - 3.14159265); }
// Neon, along the gauge: red (slow), orange, lime (normal), cyan (1.5×), violet (2×).
vec3 gaugeColor(float x) {
  vec3 c0 = vec3(1.0, 0.08, 0.32);
  vec3 c1 = vec3(1.0, 0.45, 0.0);
  vec3 c2 = vec3(0.62, 1.0, 0.0);
  vec3 c3 = vec3(0.0, 1.0, 0.92);
  vec3 c4 = vec3(0.78, 0.15, 1.0);
  return x < 0.25 ? mix(c0, c1, x / 0.25) : x < 0.5 ? mix(c1, c2, (x - 0.25) / 0.25) : x < 0.75 ? mix(c2, c3, (x - 0.5) / 0.25) : mix(c3, c4, (x - 0.75) / 0.25);
}
// One LCD segment from a to b: its sharp body and its glow.
vec2 seg(vec2 q, vec2 a, vec2 b) {
  vec2 pa = q - a, ba = b - a;
  float d = length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
  return vec2(1.0 - smoothstep(0.045, 0.07, d), 1.0 - smoothstep(0.0, 0.2, d));
}
// A thinner stroke, for the unit.
vec2 segw(vec2 q, vec2 a, vec2 b) {
  vec2 pa = q - a, ba = b - a;
  float d = length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
  return vec2(1.0 - smoothstep(0.025, 0.045, d), 1.0 - smoothstep(0.0, 0.14, d));
}
// A seven-segment digit in a 0..1 cell (y up): x = lit, y = glow, z = the unlit ghost of every segment.
vec3 digit(vec2 q, int n) {
  int m = n == 0 ? 0x3F : n == 1 ? 0x06 : n == 2 ? 0x5B : n == 3 ? 0x4F : n == 4 ? 0x66 : n == 5 ? 0x6D : n == 6 ? 0x7D : n == 7 ? 0x07 : n == 8 ? 0x7F : 0x6F;
  q.x -= (q.y - 0.5) * 0.18;
  vec2 s[7] = vec2[7](seg(q, vec2(0.28, 0.9), vec2(0.72, 0.9)), seg(q, vec2(0.8, 0.83), vec2(0.8, 0.57)), seg(q, vec2(0.8, 0.43), vec2(0.8, 0.17)),
    seg(q, vec2(0.28, 0.1), vec2(0.72, 0.1)), seg(q, vec2(0.2, 0.43), vec2(0.2, 0.17)), seg(q, vec2(0.2, 0.83), vec2(0.2, 0.57)), seg(q, vec2(0.28, 0.5), vec2(0.72, 0.5)));
  vec3 o = vec3(0.0);
  for (int i = 0; i < 7; i++) {
    float on = float((m >> i) & 1);
    o = max(o, vec3(s[i].x * on, s[i].y * on, s[i].x));
  }
  return o;
}
void main() {
  vec2 p = vUv;
  float r = length(p);
  vec4 c = uColor;
  if (uKind == 0) {
    float band = 1.0 - smoothstep(0.0, 0.18, abs(r - 0.78));
    c.a *= band;
  } else if (uKind == 1) {
    float half_ = (1.0 - p.y) * 0.5;
    float inside = step(abs(p.x), half_);
    float edge = step(half_ - 0.12, abs(p.x));
    c.rgb = mix(c.rgb, vec3(1.0), edge * 0.6);
    c.a *= inside;
  } else if (uKind == 2) {
    float a = atan(p.x, -p.y);
    float inside = step(uParam.y, r) * step(r, 1.0) * step(gap(a, uParam.x), uParam.z);
    float rim = step(gap(a, uParam.x), uParam.z) * (1.0 - smoothstep(0.0, 0.04, abs(r - uParam.y)));
    c.rgb = mix(c.rgb * (0.7 + 0.3 * r), vec3(1.0, 0.9, 0.9), rim);
    c.a *= max(inside, rim);
  } else if (uKind == 4) {
    // The ship, from its sheet of poses stacked top to bottom: the quad is one pose, nose towards the middle of the tunnel.
    vec2 uv = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5);
    uv = clamp(uv, 0.004, 0.996);
    vec4 t = texture(uTex, vec2(uv.x, (uParam.z + uv.y) * uParam.w));
    vec3 tinted = t.rgb * mix(vec3(1.0), c.rgb * 1.6, uParam.x);
    c = vec4(tinted, t.a * c.a);
  } else if (uKind == 5) {
    c.a *= pow(clamp(1.0 - r, 0.0, 1.0), 1.5);
  } else if (uKind == 8) {
    // A bonus icon, from its cell of the icon strip.
    vec2 uv = vec2((uParam.y + p.x * 0.5 + 0.5) / 2.0, 0.5 - p.y * 0.5);
    vec4 t = texture(uIcons, uv);
    // The badge is solid; the glow round it is as bright as it is opaque, and everything fades before the quad's edge, so nothing is cut off.
    float badge = 1.0 - smoothstep(0.8, 0.86, r);
    float glow = smoothstep(0.04, 0.4, max(t.r, max(t.g, t.b)));
    c = vec4(t.rgb, max(badge, glow) * (1.0 - smoothstep(0.86, 1.0, r)) * c.a);
  } else if (uKind == 7) {
    // A ring blowing apart: a shock ring racing out, and sparks flying from where it was.
    float k = uParam.x;
    float a = atan(p.x, p.y);
    float shock = (1.0 - smoothstep(0.0, 0.1, abs(r - (0.3 + 0.65 * k)))) * (1.0 - k);
    float spark = step(0.55, fract(a * 1.9098593 + 0.13)) * step(0.3 + 0.55 * k, r) * step(r, 0.42 + 0.58 * k) * (1.0 - k);
    float flash = (1.0 - smoothstep(0.0, 0.6, r)) * pow(1.0 - k, 3.0);
    c.rgb = mix(c.rgb, vec3(1.0, 0.97, 0.8), flash + 0.3 * spark);
    c.a *= clamp(shock + spark + flash, 0.0, 1.0);
  } else if (uKind == 9) {
    // My speed above the gauge, LCD style: three digits and "km/h", in the gauge's colour at that speed.
    float u = (p.x * 0.5 + 0.5) * 4.6;
    vec2 q = vec2(u, p.y * 0.5 + 0.5);
    int n = int(uParam.y + 0.5);
    vec3 o;
    if (u < 3.0) {
      int cell = int(floor(u));
      int d = cell == 0 ? n / 100 : cell == 1 ? (n / 10) - (n / 100) * 10 : n - (n / 10) * 10;
      o = digit(vec2(fract(u), q.y), d);
      // A leading zero stays unlit.
      if ((cell == 0 && n < 100) || (cell == 1 && n < 10)) o.xy = vec2(0.0);
    } else {
      vec2 k = q - vec2(3.0, 0.0);
      vec2 g = segw(k, vec2(0.05, 0.1), vec2(0.05, 0.72));
      g = max(g, segw(k, vec2(0.05, 0.3), vec2(0.28, 0.52)));
      g = max(g, segw(k, vec2(0.12, 0.36), vec2(0.28, 0.1)));
      g = max(g, segw(k, vec2(0.4, 0.1), vec2(0.4, 0.52)));
      g = max(g, segw(k, vec2(0.4, 0.52), vec2(0.72, 0.52)));
      g = max(g, segw(k, vec2(0.56, 0.1), vec2(0.56, 0.52)));
      g = max(g, segw(k, vec2(0.72, 0.1), vec2(0.72, 0.52)));
      g = max(g, segw(k, vec2(0.84, 0.1), vec2(1.02, 0.72)));
      g = max(g, segw(k, vec2(1.14, 0.1), vec2(1.14, 0.72)));
      g = max(g, segw(k, vec2(1.14, 0.48), vec2(1.38, 0.48)));
      g = max(g, segw(k, vec2(1.38, 0.48), vec2(1.38, 0.1)));
      o = vec3(g, 0.0);
    }
    vec3 col = gaugeColor(clamp(uParam.x, 0.0, 1.0));
    c.rgb = mix(col * 0.6, mix(col, vec3(1.0), 0.35), o.x);
    c.a = max(max(o.x, o.y * 0.45), o.z * 0.12);
  } else {
    // The gauge: a track filled left to right, its fill glowing hottest along the middle.
    float x = p.x * 0.5 + 0.5;
    vec3 g = gaugeColor(x) * (1.0 + 0.5 * (1.0 - abs(p.y)));
    float fill = step(x, uParam.x);
    float tick = 1.0 - smoothstep(0.0, 0.012, abs(x - 0.5));
    c.rgb = mix(vec3(0.1, 0.05, 0.15), g, fill);
    c.rgb = mix(c.rgb, vec3(1.0), tick * 0.8);
    c.a = 0.95;
  }
  if (c.a < 0.01) discard;
  c.rgb = mix(c.rgb, vec3(0.04, 0.0, 0.09), uFog * uFog);
  outColor = c;
}`;

type V3 = [number, number, number];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V3): V3 => scale(a, 1 / (Math.hypot(a[0], a[1], a[2]) || 1));

function perspective(fovy: number, aspect: number, near: number, far: number): Float32Array {
  const f = 1 / Math.tan(fovy / 2);
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0]);
}

function lookAt(eye: V3, target: V3, up: V3): Float32Array {
  const z = norm(sub(eye, target));
  const x = norm(cross(up, z));
  const y = cross(z, x);
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]);
}

function multiply(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let v = 0;
    for (let k = 0; k < 4; k++) v += (a[k * 4 + r] as number) * (b[c * 4 + k] as number);
    out[c * 4 + r] = v;
  }
  return out;
}

/** A world point on the canvas, as fractions of it (0..1, y down). */
function project(vp: Float32Array, p: V3): { x: number; y: number } {
  const x = (vp[0] as number) * p[0] + (vp[4] as number) * p[1] + (vp[8] as number) * p[2] + (vp[12] as number);
  const y = (vp[1] as number) * p[0] + (vp[5] as number) * p[1] + (vp[9] as number) * p[2] + (vp[13] as number);
  const w = (vp[3] as number) * p[0] + (vp[7] as number) * p[1] + (vp[11] as number) * p[2] + (vp[15] as number);
  return { x: (x / w + 1) / 2, y: (1 - y / w) / 2 };
}

function compile(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const shader = (type: number, src: string): WebGLShader => {
    const s = gl.createShader(type) as WebGLShader;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
    return s;
  };
  const p = gl.createProgram() as WebGLProgram;
  gl.attachShader(p, shader(gl.VERTEX_SHADER, vs));
  gl.attachShader(p, shader(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
  return p;
}

/** A point on (r = R) or inside the wall, in the frame where my pod's own `s` is z = 0. */
export function worldAt(s: number, theta: number, r: number, meS: number, seed: number): V3 {
  const b = bend(s, seed);
  const m = bend(meS, seed);
  return [r * Math.sin(theta) + b.x - m.x, -r * Math.cos(theta) + b.y - m.y, -(s - meS)];
}

/** Where a pod is drawn: on the wall, or out along its chord towards the eye mid-jump. */
function podPoint(p: PodView, meS: number, seed: number): { at: V3; inward: V3 } {
  const wall = worldAt(p.s, p.theta, R - 0.55, meS, seed);
  const centre = worldAt(p.s, 0, 0, meS, seed);
  return { at: add(wall, scale(sub(centre, wall), p.depth)), inward: [-Math.sin(p.theta), Math.cos(p.theta), 0] };
}

export function createRenderer(canvas: HTMLCanvasElement): Renderer | null {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false });
  if (!gl) return null;
  let tube: WebGLProgram;
  let sprite: WebGLProgram;
  let tubeVao: WebGLVertexArrayObject;
  let quadVao: WebGLVertexArrayObject;
  let indexCount = 0;
  let lost = false;
  let podTex: WebGLTexture | null = null;
  let iconTex: WebGLTexture | null = null;
  let podUploaded = false;
  const podImage = new Image();
  podImage.src = podSheet;

  const build = (): void => {
    tube = compile(gl, TUBE_VS, TUBE_FS);
    sprite = compile(gl, SPRITE_VS, SPRITE_FS);
    const grid: number[] = [];
    for (let i = 0; i < RINGS; i++) for (let j = 0; j <= SEGMENTS; j++) grid.push(i, j);
    const idx: number[] = [];
    for (let i = 0; i < RINGS - 1; i++) {
      for (let j = 0; j < SEGMENTS; j++) {
        const a = i * (SEGMENTS + 1) + j;
        const b = a + SEGMENTS + 1;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    indexCount = idx.length;
    tubeVao = gl.createVertexArray() as WebGLVertexArrayObject;
    gl.bindVertexArray(tubeVao);
    const gb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, gb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(grid), gl.STATIC_DRAW);
    const ga = gl.getAttribLocation(tube, 'aGrid');
    gl.enableVertexAttribArray(ga);
    gl.vertexAttribPointer(ga, 2, gl.FLOAT, false, 0, 0);
    const ib = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
    quadVao = gl.createVertexArray() as WebGLVertexArrayObject;
    gl.bindVertexArray(quadVao);
    const qb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, qb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const qa = gl.getAttribLocation(sprite, 'aCorner');
    gl.enableVertexAttribArray(qa);
    gl.vertexAttribPointer(qa, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  };
  build();

  const iconImages = ICONS.map((src) => {
    const img = new Image();
    img.src = src;
    return img;
  });

  /** The two icons go up side by side as one texture once both have decoded, and again if the context is rebuilt. */
  const uploadIcons = (): void => {
    if (iconTex || !iconImages.every((im) => im.complete && im.naturalWidth > 0)) return;
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 256;
    const x = c.getContext('2d');
    if (!x) return;
    iconImages.forEach((im, i) => x.drawImage(im, i * 256, 0, 256, 256));
    iconTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, iconTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  };

  /** The ship's sheet goes up as a texture once it has decoded, and again if the context is rebuilt. */
  const uploadPod = (): void => {
    if (podUploaded || !podImage.complete || podImage.naturalWidth === 0) return;
    podTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, podTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, podImage);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    podUploaded = true;
  };

  const onLost = (e: Event): void => {
    e.preventDefault();
    lost = true;
  };
  const onRestored = (): void => {
    podUploaded = false;
    iconTex = null;
    build();
    lost = false;
  };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);

  const draw = (f: Frame): IconSpots | null => {
    if (lost) return null;
    gl.viewport(0, 0, f.width, f.height);
    gl.clearColor(0.04, 0, 0.09, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const me = f.me;

    // The camera: behind the pod. Rolling, it rides above the pod with the pod's
    // wall as its floor; locked to the screen, it sits on the axis, up is up.
    const roll = f.roll;
    const th = me.theta;
    const radial: V3 = [Math.sin(th), -Math.cos(th), 0];
    const up: V3 = roll ? [-radial[0], -radial[1], 0] : [0, 1, 0];
    // Near top speed the view widens, backs off and shakes, as a car game does.
    const rush = f.reduced ? 0 : Math.max(0, Math.min(1, f.rush));
    const fov = ((f.reduced ? 70 : 66 + 14 * f.speed + 10 * rush) * Math.PI) / 180;
    const aspect = f.width / f.height;
    // Locked to the screen, a pod on a side wall can fall outside a narrow view (a phone held
    // sideways): the camera backs off, in step with how far sideways, until it fits.
    const sideways = (R - 0.55) / (Math.tan(fov / 2) * aspect * 0.8);
    const back = (roll ? 8 : 8 + Math.max(0, sideways - 8) * Math.max(0, Math.min(1, f.pull))) + 3.5 * rush;
    const eye0: V3 = roll ? worldAt(me.s - back, th, R * 0.42, me.s, f.seed) : worldAt(me.s - back, 0, 0, me.s, f.seed);
    const shake = 0.07 * rush * rush;
    const t = f.ms / 1000;
    const eye: V3 = add(eye0, [shake * (Math.sin(t * 47) + Math.sin(t * 83 + 1)), shake * (Math.sin(t * 61 + 2) + Math.sin(t * 97)), 0]);
    const target: V3 = roll ? worldAt(me.s + 18, th, R * 0.55, me.s, f.seed) : worldAt(me.s + 25, 0, 0, me.s, f.seed);
    const vp = multiply(perspective(fov, aspect, 0.1, AHEAD + AHEAD / 3), lookAt(eye, target, up));

    // The tube.
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.useProgram(tube);
    const s0 = Math.floor((me.s - BEHIND) / SPACING) * SPACING;
    const bends = new Float32Array(RINGS * 2);
    const twists = new Float32Array(RINGS);
    const m = bend(me.s, f.seed);
    for (let i = 0; i < RINGS; i++) {
      const b = bend(s0 + i * SPACING, f.seed);
      bends[i * 2] = b.x - m.x;
      bends[i * 2 + 1] = b.y - m.y;
      twists[i] = twistAt(f.tunnel, s0 + i * SPACING);
    }
    gl.uniformMatrix4fv(gl.getUniformLocation(tube, 'uVP'), false, vp);
    gl.uniform1f(gl.getUniformLocation(tube, 'uS0'), s0);
    gl.uniform1f(gl.getUniformLocation(tube, 'uMeS'), me.s);
    gl.uniform2fv(gl.getUniformLocation(tube, 'uBend'), bends);
    gl.uniform1fv(gl.getUniformLocation(tube, 'uTwist'), twists);
    gl.uniform1f(gl.getUniformLocation(tube, 'uTime'), f.reduced ? 0 : f.ms / 1000);
    gl.bindVertexArray(tubeVao);
    gl.drawElements(gl.TRIANGLES, indexCount, gl.UNSIGNED_SHORT, 0);

    // Everything else, far to near, blended, tested against the tube but not written.
    uploadPod();
    uploadIcons();
    gl.useProgram(sprite);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, iconTex);
    gl.uniform1i(gl.getUniformLocation(sprite, 'uIcons'), 1);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, podTex);
    gl.uniform1i(gl.getUniformLocation(sprite, 'uTex'), 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.bindVertexArray(quadVao);
    gl.uniformMatrix4fv(gl.getUniformLocation(sprite, 'uVP'), false, vp);
    const uCentre = gl.getUniformLocation(sprite, 'uCentre');
    const uU = gl.getUniformLocation(sprite, 'uU');
    const uV = gl.getUniformLocation(sprite, 'uV');
    const uKind = gl.getUniformLocation(sprite, 'uKind');
    const uColor = gl.getUniformLocation(sprite, 'uColor');
    const uParam = gl.getUniformLocation(sprite, 'uParam');
    const uFog = gl.getUniformLocation(sprite, 'uFog');
    type Quad = { depth: number; kind: Sprite; centre: V3; u: V3; v: V3; color: [number, number, number, number]; param?: [number, number, number, number] };
    const quads: Quad[] = [];
    let icons: IconSpots | null = null;

    if (f.tunnel.length - me.s < AHEAD) {
      quads.push({ depth: f.tunnel.length - me.s, kind: 'core', centre: worldAt(f.tunnel.length, 0, 0, me.s, f.seed), u: [R * 1.6, 0, 0], v: [0, R * 1.6, 0], color: [1, 0.95, 0.85, 1] });
    }
    for (const o of f.tunnel.obstacles) {
      const d = o.s - me.s;
      if (d < -BEHIND || d > AHEAD) continue;
      const burst = o.kind === 'ring' ? f.bursts.find((b) => b.s === o.s && b.theta === o.theta) : undefined;
      if (o.kind === 'ring' && !burst && f.gone.has(ringKey(o))) continue;
      if (burst) {
        // Touched: the hoop is gone, and what is left of it is the explosion (a calm view skips that).
        if (!f.reduced && burst.age < BURST_MS) {
          const k = burst.age / BURST_MS;
          const inward: V3 = [-Math.sin(o.theta), Math.cos(o.theta), 0];
          const size = 1.1 + 2.4 * k;
          quads.push({ depth: d - 0.03, kind: 'burst', centre: worldAt(o.s, o.theta, R - 0.95, me.s, f.seed), u: scale(tangentOf(inward), size), v: scale(inward, size), color: [1, 0.82, 0.25, 1], param: [k, 0, 0, 0] });
        }
        continue;
      }
      quads.push(obstacleQuad(o, d, me.s, f));
    }
    for (const p of [...f.rivals, me]) {
      const d = p.s - me.s;
      if (d < -BEHIND || d > AHEAD) continue;
      const { at, inward } = podPoint(p, me.s, f.seed);
      const tangent = tangentOf(inward);
      const wob = p.wobble && !f.reduced ? Math.sin(f.ms / 40) * 0.25 : 0;
      const tu = norm(add(tangent, scale(inward, wob)));
      // Rivals take their avatar's colour over the ship's own; mine keeps the ship as drawn.
      quads.push({ depth: d - (p === me ? 0.01 : 0), kind: 'pod', centre: at, u: scale(tu, 0.95), v: scale(inward, 0.95), color: [...p.tint, p === me ? 1 : 0.92], param: [p === me ? 0 : 0.45, 0, podRow(p.depth), 1 / POD_ROWS] });
      if (p === me && f.ready) {
        // Charged: the boost on one side of the ship, the safe-zone jump on the other.
        const size = 0.62 * (f.reduced ? 1 : 1 + 0.08 * Math.sin(f.ms / 160));
        const spots = ICONS.map((_, i) => {
          const side = i === 0 ? -1 : 1;
          const centre = add(at, add(scale(tangentOf(inward), side * 1.55), scale(inward, 0.2)));
          quads.push({ depth: d - 0.015, kind: 'icon', centre, u: scale(tangentOf(inward), size), v: scale(inward, size), color: [1, 1, 1, 1], param: [0, i, 0, 0] });
          return project(vp, centre);
        });
        icons = { boost: spots[0] as { x: number; y: number }, jump: spots[1] as { x: number; y: number } };
      }
      if (p === me) {
        // The speed gauge, a small bar standing above the pod.
        quads.push({ depth: d - 0.021, kind: 'speed', centre: add(at, scale(inward, 1.36)), u: scale(tangentOf(inward), 0.46), v: scale(inward, 0.17), color: [1, 1, 1, 1], param: [f.gauge, Math.max(0, Math.min(999, Math.round(f.kmh))), 0, 0] });
        quads.push({ depth: d - 0.02, kind: 'gauge', centre: add(at, scale(inward, 1.1)), u: scale(tangentOf(inward), 0.7), v: scale(inward, 0.07), color: [1, 1, 1, 1], param: [f.gauge, 0, 0, 0] });
      }
    }
    quads.sort((a, b) => b.depth - a.depth);
    for (const q of quads) {
      // The bonus icons are buttons: they stand in front of everything, and no part of the tunnel wall may cut them off.
      if (q.kind === 'icon') gl.disable(gl.DEPTH_TEST);
      else gl.enable(gl.DEPTH_TEST);
      gl.uniform3fv(uCentre, q.centre);
      gl.uniform3fv(uU, q.u);
      gl.uniform3fv(uV, q.v);
      gl.uniform1i(uKind, KIND[q.kind]);
      gl.uniform4fv(uColor, q.color);
      gl.uniform4fv(uParam, q.param ?? [0, 0, 0, 0]);
      gl.uniform1f(uFog, Math.max(0, Math.min(1, q.depth / AHEAD)));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.depthMask(true);
    gl.bindVertexArray(null);
    return icons;
  };

  return {
    draw,
    dispose: () => {
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
    },
  };
}

const tangentOf = (inward: V3): V3 => [inward[1], -inward[0], 0];

function obstacleQuad(o: Obstacle, depth: number, meS: number, f: Frame): {
  depth: number; kind: Sprite; centre: V3; u: V3; v: V3; color: [number, number, number, number]; param?: [number, number, number, number];
} {
  const inward: V3 = [-Math.sin(o.theta), Math.cos(o.theta), 0];
  const tangent: V3 = [Math.cos(o.theta), Math.sin(o.theta), 0];
  if (o.kind === 'ring') {
    const pulse = f.reduced ? 1 : 0.85 + 0.15 * Math.sin(f.ms / 120 + o.s);
    // A hoop standing on the wall, face-on down the tunnel: the pod flies through it.
    return { depth, kind: 'ring', centre: worldAt(o.s, o.theta, R - 0.95, meS, f.seed), u: scale(tangent, 1.05), v: scale(inward, 1.05), color: [1, 0.85, 0.25, pulse] };
  }
  if (o.kind === 'fin') {
    return { depth, kind: 'fin', centre: worldAt(o.s, o.theta, R - 0.9, meS, f.seed), u: scale(tangent, 0.8), v: scale(inward, 0.9), color: [1, 0.3, 0.32, 1] };
  }
  const span = o.kind === 'iris' ? irisSpan(o, f.ms) : o.span;
  return {
    depth,
    kind: 'wall',
    centre: worldAt(o.s, 0, 0, meS, f.seed),
    u: [R, 0, 0],
    v: [0, R, 0],
    color: o.kind === 'iris' ? [0.55, 0.35, 1, 0.92] : [0.95, 0.25, 0.45, 0.92],
    param: [o.theta, 0.18, span, 0],
  };
}

/** The angle a phone's gravity says is down, on a tunnel locked to its screen. */
export function downAngle(gx: number, gy: number): number | null {
  if (Math.hypot(gx, gy) < 0.25) return null;
  return Math.atan2(gx, gy);
}

/** A colour from a `#RRGGBB`, 0..1. */
export function rgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.replace('#', ''), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

