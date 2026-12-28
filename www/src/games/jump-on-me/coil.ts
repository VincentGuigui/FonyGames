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

/** How tall each drawing is, in the sheet's pixels. */
const TALLS = COIL_FRAMES.map(([, top]) => COIL_FOOT - top);
export const COIL_MIN = TALLS[0]!;
export const COIL_MAX = TALLS.at(-1)!;
export const COIL_REST = TALLS[NEUTRAL]!;

/** When, in ms after a landing, the spring is squashed, then fully open, then at rest. */
const SQUASHED = 30;
const OPEN = 200;
const REST = 900;

/**
 * How tall the spring is `since` ms after a landing: squashed, flung open, then
 * back to rest. It closes slower than a jump loses speed, or the head would come
 * down before the top of the jump and go up again.
 */
export function coilTall(since: number): number {
  if (since <= 0 || since >= REST) return COIL_REST;
  if (since < SQUASHED) return COIL_REST + ((COIL_MIN - COIL_REST) * since) / SQUASHED;
  if (since < OPEN) {
    const k = 1 - (since - SQUASHED) / (OPEN - SQUASHED);
    return COIL_MAX + (COIL_MIN - COIL_MAX) * k * k;
  }
  const k = (since - OPEN) / (REST - OPEN);
  return COIL_MAX + (COIL_REST - COIL_MAX) * k * k * (3 - 2 * k);
}

/** The drawing nearest to that height. */
export const coilFrame = (tall: number): number => TALLS.reduce((best, h, i) => (Math.abs(h - tall) < Math.abs(TALLS[best]! - tall) ? i : best), 0);
