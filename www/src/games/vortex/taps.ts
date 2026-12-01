/**
 * Which bonus a tap means. Spec: docs/specs/games/vortex.md §2.2
 *
 * A double tap is the jump and a single tap is the boost. They can only be told
 * apart by waiting a moment for a second tap, so the wait is paid only when it
 * decides something: with just one bonus ready, a tap needs no waiting for.
 */

export const DOUBLE_TAP_MS = 280;

export type Tapper = { at: number | null };
export type Tap = 'jump' | 'boost' | null;

export const noTaps: Tapper = { at: null };

export function onTap(state: Tapper, now: number, jump: boolean, boost: boolean): { state: Tapper; action: Tap } {
  if (state.at !== null && now - state.at <= DOUBLE_TAP_MS) {
    return { state: noTaps, action: jump ? 'jump' : boost ? 'boost' : null };
  }
  if (!jump) return { state: noTaps, action: boost ? 'boost' : null };
  return { state: { at: now }, action: null };
}

/** The wait for a second tap is over: a lone tap was a boost, if there is one to give. */
export function onWait(state: Tapper, now: number, boost: boolean): { state: Tapper; action: Tap } {
  if (state.at === null || now - state.at <= DOUBLE_TAP_MS) return { state, action: null };
  return { state: noTaps, action: boost ? 'boost' : null };
}
