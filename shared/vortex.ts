import { VORTEX_COLLAPSE_LENGTH, VORTEX_MODES, VORTEX_RACE_LENGTH, type VortexMode } from './protocol';

/**
 * Vortex's tunnel. Spec: docs/specs/games/vortex.md §2.5
 *
 * Built from the round's seed on every phone, so everyone flies the same tunnel
 * and nothing about it crosses the wire. Gameplay is `s` (metres down the
 * tunnel) and `θ` (radians round its wall, 0 at the bottom of the screen,
 * growing towards the right); the tunnel's curves are only drawn.
 */

export type ObstacleKind = 'ring' | 'fin' | 'block' | 'iris' | 'orb';

export type Obstacle = {
  kind: ObstacleKind;
  s: number;
  /** Centre angle on the wall; unused for an orb, which floats on the axis. */
  theta: number;
  /** Half the angle a block or iris covers at its widest. */
  span: number;
  /** An iris breathes: its phase, in radians. */
  phase: number;
};

export type Twister = { s0: number; s1: number; rate: number };

export type Tunnel = { length: number; obstacles: Obstacle[]; twisters: Twister[] };

/** Half-widths, in radians, inside which the pod meets a ring or a fin. */
export const RING_HALF = 0.3;
export const FIN_HALF = 0.2;
/** An iris opens and closes over this period. */
export const IRIS_PERIOD_MS = 2000;
/** No obstacle before this, so the launch is clean. */
const LAUNCH_CLEAR = 120;

export const TAU = Math.PI * 2;

/** −π..π. */
export function wrapAngle(a: number): number {
  let d = (a + Math.PI) % TAU;
  if (d < 0) d += TAU;
  return d - Math.PI;
}

export function angleGap(a: number, b: number): number {
  return Math.abs(wrapAngle(a - b));
}

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function normaliseVortexMode(raw: unknown): VortexMode {
  const mode = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>)['mode'] : undefined;
  return (VORTEX_MODES as readonly unknown[]).includes(mode) ? (mode as VortexMode) : 'race';
}

export function lengthFor(mode: VortexMode): number {
  return mode === 'collapse' ? VORTEX_COLLAPSE_LENGTH : VORTEX_RACE_LENGTH;
}

const SECTIONS = ['rings', 'slalom', 'iris', 'twister', 'half', 'eye'] as const;

/** The tunnel for a seed: sections one after another, harder further in (`d` 0..1). */
export function buildTunnel(seed: number, length: number): Tunnel {
  const r = rng(seed);
  const obstacles: Obstacle[] = [];
  const twisters: Twister[] = [];
  const ob = (kind: ObstacleKind, s: number, theta: number, span = 0, phase = 0): void => {
    obstacles.push({ kind, s, theta: wrapAngle(theta), span, phase });
  };
  let s = LAUNCH_CLEAR;
  let last = '';
  while (s < length - 120) {
    const d = Math.min(1, s / VORTEX_RACE_LENGTH);
    let kind: (typeof SECTIONS)[number] = SECTIONS[Math.floor(r() * SECTIONS.length)] as (typeof SECTIONS)[number];
    if (kind === last) kind = SECTIONS[(SECTIONS.indexOf(kind) + 1) % SECTIONS.length] as (typeof SECTIONS)[number];
    // The first section is always a ring chain: learn the controls before anything bites.
    if (s === LAUNCH_CLEAR) kind = 'rings';
    last = kind;
    const at = r() * TAU;
    const dir = r() < 0.5 ? -1 : 1;
    let len = 160;
    if (kind === 'rings') {
      const n = 7 + Math.floor(r() * 4);
      for (let i = 0; i < n; i++) ob('ring', s + i * 18, at + dir * i * 0.4);
      len = n * 18 + 40;
    } else if (kind === 'slalom') {
      const gap = 32 - 10 * d;
      const n = 6;
      for (let i = 0; i < n; i++) {
        const side = i % 2 === 0 ? 1 : -1;
        ob('fin', s + i * gap, at + side * (0.6 + 0.5 * d));
        ob('fin', s + i * gap, at + side * (0.6 + 0.5 * d) + Math.PI);
        if (i % 2 === 1) ob('ring', s + i * gap + gap / 2, at);
      }
      len = n * gap + 40;
    } else if (kind === 'iris') {
      const n = 2 + (d > 0.5 ? 1 : 0);
      for (let i = 0; i < n; i++) ob('iris', s + i * 60, at + i * 1.3 * dir, 1.2 + 0.9 * d, r() * TAU);
      len = n * 60 + 40;
    } else if (kind === 'twister') {
      const span = 150;
      twisters.push({ s0: s, s1: s + span, rate: dir * (0.7 + 0.9 * d) });
      for (let i = 0; i < 5; i++) ob('ring', s + 20 + i * 25, at + dir * i * 0.9);
      if (d > 0.3) ob('fin', s + 75, at + Math.PI);
      len = span + 40;
    } else if (kind === 'half') {
      ob('block', s, at, Math.PI / 2);
      ob('block', s + 70, at + Math.PI, Math.PI / 2 + 0.25 * d);
      len = 120;
    } else {
      // An eye run: a wall to jump, and orbs in the middle for whoever does.
      ob('block', s, at, Math.PI * (0.6 + 0.25 * d));
      for (let i = 0; i < 3; i++) ob('orb', s - 6 + i * 6, 0);
      ob('ring', s + 40, at + Math.PI);
      len = 90;
    }
    s += len;
  }
  obstacles.sort((a, b) => a.s - b.s);
  return { length, obstacles, twisters };
}

/** How much of a half-angle an iris covers at time `ms` since the start: it breathes between 35 % and 100 %. */
export function irisSpan(o: Obstacle, ms: number): number {
  return o.span * (0.675 + 0.325 * Math.sin((ms / IRIS_PERIOD_MS) * TAU + o.phase));
}

/** Does a wall obstacle meet a pod at angle `theta`? (Orbs are for the air.) */
export function hits(o: Obstacle, theta: number, ms: number): boolean {
  const gap = angleGap(o.theta, theta);
  if (o.kind === 'ring') return gap <= RING_HALF;
  if (o.kind === 'fin') return gap <= FIN_HALF;
  if (o.kind === 'block') return gap <= o.span;
  if (o.kind === 'iris') return gap <= irisSpan(o, ms);
  return false;
}

/** The obstacles passed going from `s0` to `s1`: `s0 < o.s <= s1`. */
export function crossed(t: Tunnel, s0: number, s1: number): Obstacle[] {
  const out: Obstacle[] = [];
  for (const o of t.obstacles) {
    if (o.s > s1) break;
    if (o.s > s0) out.push(o);
  }
  return out;
}

/** The twister's drag at `s`, in rad/s; 0 outside one. */
export function twistAt(t: Tunnel, s: number): number {
  for (const z of t.twisters) if (s >= z.s0 && s < z.s1) return z.rate;
  return 0;
}

/** The tunnel's drawn centre line: a gentle cosmetic snake, in metres sideways and up. */
export function bend(s: number, seed: number): { x: number; y: number } {
  const a = (seed % 997) / 997;
  return {
    x: 6 * Math.sin(s / 140 + a * TAU) + 3 * Math.sin(s / 61 + a * 3),
    y: 5 * Math.sin(s / 170 + a * 5) + 2 * Math.cos(s / 53 + a * 7),
  };
}
