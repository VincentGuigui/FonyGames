/**
 * What the worlds shared by every room have in common: a week, and a signature.
 * Specs: docs/specs/games/waterworld.md · docs/specs/games/jump-on-me.md
 */

const DAY = 86_400_000;

/** Weeks since Monday 5 January 1970, turning on Monday 00:00 UTC. */
export const weekOf = (now: number): number => Math.floor((now / DAY - 4) / 7);
export const weekEnd = (week: number): number => ((week + 1) * 7 + 4) * DAY;

/** Who left something in a world: only a player who chose a name signs. */
export type Maker = { avatar: string; name: string } | null;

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

/** The storage a world needs, as a Durable Object has it: apart, so its rules can be tested. */
export type Store = { get<T>(key: string): Promise<T | undefined>; put(key: string, value: unknown): Promise<void> };
