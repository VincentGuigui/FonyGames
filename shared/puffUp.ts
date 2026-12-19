/**
 * Puff Up's balloons and scoring. Spec: docs/specs/games/puff-up.md §2
 *
 * Pure, shared by the phones and the referee: the twelve balloons a seed builds
 * (a colour and a hidden burst level each), how much a pump stroke fills, how
 * fast it empties, how fast it warns, and what tying it off at a level is worth.
 *
 * A balloon's **level** runs 0..100: how full it is. Its burst level is below
 * 100, so every balloon bursts in the end.
 */

export type Kind = 'green' | 'yellow' | 'red' | 'violet';
export type Balloon = { kind: Kind; burst: number };

export const BALLOONS = 12;
export const MAX_LEVEL = 100;

/**
 * Each colour: how often it comes up, the lowest level it can burst at, the
 * points it would pay full and how big it is drawn full (share of the screen).
 * The richer, the bigger.
 */
export const KINDS: Record<Kind, { share: number; low: number; max: number; scale: number }> = {
  green: { share: 0.4, low: 55, max: 40, scale: 0.72 },
  yellow: { share: 0.3, low: 45, max: 70, scale: 0.82 },
  red: { share: 0.2, low: 35, max: 110, scale: 0.92 },
  violet: { share: 0.1, low: 30, max: 160, scale: 1 },
};
/** Within this many levels of its burst, a balloon trembles. */
export const NEAR = 12;
/** Not pumped for this long — time to reach the knot — a balloon empties at this many levels a second, until pumped again. */
export const DEFLATE_DELAY_MS = 350;
export const DEFLATE_SPEED = 18;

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
    return { kind, burst: low + Math.floor(r() * (MAX_LEVEL - low)) };
  });
}

/** How near the burst a balloon at `level` is: 0 far, 1 right at it. */
export const nearness = (level: number, burst: number): number => Math.max(0, Math.min(1, 1 - (burst - level) / NEAR));

/** A full stroke of the pump adds this many levels, whatever the colour. */
export const PUMP_CHARGE = 15;

/** The levels a pump stroke of `stroke` (a share of the full stroke, 0..1) adds: in proportion to its length. */
export const pumped = (stroke: number): number => Math.max(0, Math.min(1, stroke)) * PUMP_CHARGE;

/** The warning pulse while pressed: this long apart far from the burst, down to the shortest right at it. */
export const PULSE_SLOW_MS = 650;
export const PULSE_FAST_MS = 70;

/** How long until the next pulse, for a balloon at `level` that bursts at `burst`: it speeds up as it nears. */
export const pulseGap = (level: number, burst: number): number => PULSE_FAST_MS + (PULSE_SLOW_MS - PULSE_FAST_MS) * Math.max(0, Math.min(1, (burst - level) / burst));

/** What a balloon at `level` is worth: its colour's full points times the square of how full it is. */
export const pointsAt = (kind: Kind, level: number): number => Math.round(KINDS[kind].max * (Math.max(0, Math.min(MAX_LEVEL, level)) / MAX_LEVEL) ** 2);

/** The fullest a balloon can be tied at: the last whole level before its burst. Shown as its maximum. */
export const maxOf = (b: Balloon): number => b.burst - 1;
/** Tied at its maximum: a whole level of at least `maxOf`, still short of the burst. */
export const atMax = (b: Balloon, level: number): boolean => level < b.burst && Math.floor(level) >= maxOf(b);

/** Tied off at `level`: the points it banks, or null if it had burst. */
export const resultOf = (b: Balloon, level: number): number | null => (level >= b.burst ? null : pointsAt(b.kind, level));

/** A player's results: points per balloon, -1 for a burst. Their total. */
export const totalOf = (results: readonly number[]): number => results.reduce((s, n) => s + Math.max(0, n), 0);
