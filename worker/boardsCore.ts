/** Boards' arithmetic, apart from the Durable Object so it can be tested. Module: worker/boards.ts */

/** A room silent this long is no longer counted live. */
export const LIVE_TTL_MS = 6000;

export type Live = Map<string, { places: number[]; at: number }>;

/** Every place reported, room by room, counted, leaving out one room. */
export function crowdOf(live: Live, except: string, now: number): [number, number][] {
  const counts = new Map<number, number>();
  for (const [room, { places, at }] of live) {
    if (room === except || now - at > LIVE_TTL_MS) continue;
    for (const p of places) counts.set(p, (counts.get(p) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => a[0] - b[0]);
}

/** Add the levels just reached to the tally. */
export function tally(milestones: Record<number, number>, reached: readonly number[]): Record<number, number> {
  const out = { ...milestones };
  for (const level of reached) out[level] = (out[level] ?? 0) + 1;
  return out;
}

export const cleanList = (raw: unknown, max: number): number[] =>
  Array.isArray(raw) ? raw.filter((n): n is number => Number.isInteger(n) && n >= 0 && n <= 1_000_000).slice(0, max) : [];
