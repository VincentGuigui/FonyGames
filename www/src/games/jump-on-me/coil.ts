/**
 * The climbers' spring, `art/coil.png`: ten drawings side by side, from the most
 * squashed to the most stretched. Spec: docs/specs/games/jump-on-me.md §4
 */

/** The middle and the top of each drawing, in the sheet's pixels; all are as wide, and stand on one line. */
export const COIL_FRAMES: readonly (readonly [x: number, top: number])[] = [
  [102, 537], [229, 510], [355, 473], [482, 433], [609, 392], [735, 338], [862, 289], [988, 230], [1115, 173], [1241, 117],
];
export const COIL_W = 108;
export const COIL_FOOT = 639;
/** At rest. */
export const NEUTRAL = 4;

/** Squashed by the landing, flung open by the jump, then back to rest: when, in ms, and which drawing. */
const BOUNCE = [[0, NEUTRAL], [30, 0], [200, 9], [480, NEUTRAL]] as const;

/** The drawing to show `since` ms after a landing. */
export function coilFrame(since: number): number {
  for (let i = 1; i < BOUNCE.length; i++) {
    const [from, a] = BOUNCE[i - 1]!;
    const [to, b] = BOUNCE[i]!;
    if (since < to) return Math.round(a + (b - a) * Math.max(0, (since - from) / (to - from)));
  }
  return NEUTRAL;
}
