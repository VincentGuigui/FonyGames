import { POPCORN_KERNELS, POPCORN_POP_MS } from './protocol';

/**
 * Popcorn's pan. Spec: docs/specs/games/popcorn.md §2
 *
 * Built from the round's seed on every phone before the first pop, so everyone
 * sees the same kernel pop at the same moment and nothing about it crosses the
 * wire. Positions are fractions of the screen: `x` 0..1 across, `y` 0..1 down.
 */

export type Kernel = {
  /** Where it lies in the heap. */
  x: number;
  y: number;
  /** ms after the start that it pops. */
  at: number;
  /** Its flight: launch speed (screens a second) and spin (turns a second). */
  vx: number;
  vy: number;
  spin: number;
  /** How fast its flight plays: slow early in the round, full speed in the last third. */
  pace: number;
  /** Which popcorn photo it becomes, and how big. */
  look: number;
  size: number;
};

export const GRAVITY = 1.6;
/** Up to this share of the popping time, pops grow from `EARLY` of their full speed and lift to all of it (§2.2). */
export const RAMP_SHARE = 2 / 3;
export const EARLY = 0.6;
/** A popcorn is caught within this share of the width of its centre, and never less than `CATCH_MIN_PX`. */
export const CATCH_SHARE = 0.13;
export const CATCH_MIN_PX = 48;
/** Variants: the rows of the sprite sheet. */
export const LOOKS = 5;
/** A flight is over once the popcorn is this far past an edge. */
const OUT = 0.08;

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

/** The whole pan for a seed, in popping order. */
export function buildPan(seed: number): Kernel[] {
  const r = rng(seed);
  const out: Kernel[] = [];
  for (let i = 0; i < POPCORN_KERNELS; i++) {
    // The mean of two draws bunches the pops in the middle, like a real pan.
    const at = Math.round(((r() + r()) / 2) * POPCORN_POP_MS);
    const x = 0.06 + r() * 0.88;
    const grown = EARLY + (1 - EARLY) * Math.min(1, at / (POPCORN_POP_MS * RAMP_SHARE));
    // Early pops leap less high (lift), and the whole flight plays slower (pace).
    const lift = 0.75 + 0.25 * (grown - EARLY) / (1 - EARLY);
    out.push({
      x,
      y: 0.86 + r() * 0.1,
      at,
      // Kernels near an edge lean towards the middle, so most flights cross the screen.
      vx: ((r() - 0.5) * 1.1 - (x - 0.5) * 0.5) * lift,
      vy: -(1.35 + r() * 0.6) * lift,
      spin: (r() - 0.5) * 3,
      pace: grown,
      look: Math.floor(r() * LOOKS),
      size: 0.85 + r() * 0.3,
    });
  }
  return out.sort((a, b) => a.at - b.at);
}

/** Where a popcorn is `ms` after the start, or null before it pops and once it has left the screen. */
export function flightAt(k: Kernel, ms: number): { x: number; y: number; turn: number } | null {
  if (ms < k.at) return null;
  const t = ((ms - k.at) / 1000) * k.pace;
  const x = k.x + k.vx * t;
  const y = k.y + k.vy * t + (GRAVITY * t * t) / 2;
  if (x < -OUT || x > 1 + OUT || y < -OUT || (y > 1 + OUT && t > 0.2)) return null;
  return { x, y, turn: k.spin * t };
}

/** When a popcorn has left the screen for good, ms after the start. */
export function goneAt(k: Kernel): number {
  for (let t = 0; t < 8; t += 0.01) if (!flightAt(k, k.at + t * 1000) && t > 0.4) return k.at + t * 1000;
  return k.at + 8000;
}

/** How long a round lasts: the last popcorn gone, rounded up to a second. */
export function roundLength(pan: readonly Kernel[]): number {
  return Math.ceil(Math.max(...pan.map(goneAt)) / 1000) * 1000;
}

/** How many kernels have popped `ms` after the start: the most anyone can have caught by then. */
export function poppedBy(pan: readonly Kernel[], ms: number): number {
  let n = 0;
  for (const k of pan) if (k.at <= ms) n++;
  return n;
}

/**
 * Which popcorn a tap at (`px`, `py`) on a `w` × `h` screen catches: the nearest
 * one in flight within reach and not caught yet, or -1.
 */
export function catchAt(pan: readonly Kernel[], caught: ReadonlySet<number>, ms: number, px: number, py: number, w: number, h: number): number {
  const reach = Math.max(CATCH_MIN_PX, w * CATCH_SHARE);
  let best = -1;
  let bestD = Infinity;
  pan.forEach((k, i) => {
    if (caught.has(i)) return;
    const f = flightAt(k, ms);
    if (!f) return;
    const d = Math.hypot(f.x * w - px, f.y * h - py);
    if (d <= reach * k.size && d < bestD) {
      best = i;
      bestD = d;
    }
  });
  return best;
}
