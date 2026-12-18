/**
 * Puff Up's balloons and scoring. Spec: docs/specs/games/puff-up.md §2
 *
 * Pure, shared by the phones and the referee: the twelve balloons a seed builds
 * (a colour and a hidden burst size each), how big a balloon is after a hold,
 * how fast it warns as it nears bursting, and what letting go at a size is worth.
 */

export type Kind = 'green' | 'yellow' | 'red' | 'gold';
export type Balloon = { kind: Kind; burst: number };

export const BALLOONS = 12;
/** How fast a held balloon grows, size units a second. */
export const GROWTH = 22;
/** The biggest a balloon can be: every one bursts before. */
export const MAX_SIZE = 100;

/** Each colour: how often it comes up, the lowest it can burst at, and what a size is worth. */
export const KINDS: Record<Kind, { share: number; low: number; times: number }> = {
  green: { share: 0.45, low: 55, times: 1 },
  yellow: { share: 0.35, low: 30, times: 1 },
  red: { share: 0.15, low: 12, times: 1 },
  gold: { share: 0.05, low: 40, times: 3 },
};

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

export function buildBalloons(seed: number): Balloon[] {
  const r = rng(seed);
  return Array.from({ length: BALLOONS }, () => {
    const pick = r();
    let acc = 0;
    let kind: Kind = 'green';
    for (const k of Object.keys(KINDS) as Kind[]) {
      acc += KINDS[k].share;
      if (pick < acc) {
        kind = k;
        break;
      }
    }
    const low = KINDS[kind].low;
    return { kind, burst: low + Math.floor(r() * (MAX_SIZE - low)) };
  });
}

/** The warning pulse while held: this long apart far from the burst, down to the shortest right at it. */
export const PULSE_SLOW_MS = 650;
export const PULSE_FAST_MS = 70;

/** How long until the next pulse, for a balloon of `size` that bursts at `burst`: it speeds up as it nears. */
export const pulseGap = (size: number, burst: number): number => PULSE_FAST_MS + (PULSE_SLOW_MS - PULSE_FAST_MS) * Math.max(0, Math.min(1, (burst - size) / burst));

/** A balloon's size after being held `ms`. */
export const sizeAfter = (ms: number): number => Math.min(MAX_SIZE, (Math.max(0, ms) * GROWTH) / 1000);

/** Let go at `size`: the points it banks, or null if it burst first. */
export function resultOf(b: Balloon, size: number): number | null {
  if (size >= b.burst) return null;
  return Math.floor(size) * KINDS[b.kind].times;
}

/** A player's results: points per balloon, -1 for a burst. Their total. */
export const totalOf = (results: readonly number[]): number => results.reduce((s, n) => s + Math.max(0, n), 0);
