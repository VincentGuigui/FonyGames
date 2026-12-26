import type { Maker } from './worlds';

/**
 * Waterworld's sea and swimmer. Spec: docs/specs/games/waterworld.md §2
 *
 * Pure, shared by the phones, the referee and the world's own object. The seed
 * is not here: only the world knows where the treasures are.
 */

export const WATER_ROUND_MS = 90_000;
export const WATER_LIVES = 3;
/** Half the side of the sea, in cells; the home island is at 0, 0. */
export const HALF_SEA = 500_000;
/** The sea is read by squares of this many cells. */
export const CHUNK = 32;

export const SWIM_SPEED = 4;
export const WALK_SPEED = 6;
export const BREATH_MS = 5000;
/** Land gives a whole breath back in this long: less than it takes to cross an islet. */
export const REFILL_MS = 400;
/** How far one breath goes. */
export const BREATH_CELLS = (SWIM_SPEED * BREATH_MS) / 1000;
/** How near a treasure has to be to be picked up. */
export const REACH = 1.2;

export const HOME_RADIUS = 5;
export const LIGHT_RADIUS = 2.6;
export const ISLET_RADIUS = 1.3;

export const PEARL_POINTS = 1;
export const CHEST_POINTS = 10;

export const WATER_MODES = ['hunt', 'far'] as const;
export type WaterMode = (typeof WATER_MODES)[number];
/** Where a round starts: the emptiest waters, the home island, or a lighthouse. */
export type WaterStart = 'auto' | 'home' | [number, number];
export type WaterOptions = { mode: WaterMode; start: WaterStart };

export function normaliseWaterOptions(raw: unknown): WaterOptions {
  const o = (raw ?? {}) as { mode?: unknown; start?: unknown };
  const at = o.start;
  const start: WaterStart = at === 'home' ? 'home' : Array.isArray(at) && at.length === 2 && at.every((n) => Number.isInteger(n)) ? [at[0] as number, at[1] as number] : 'auto';
  return { mode: o.mode === 'far' ? 'far' : 'hunt', start };
}

export type Pearl = 0;
export type Chest = 1;
/** Where, and what: 0 a pearl, 1 a chest. */
export type Loot = [x: number, y: number, kind: Pearl | Chest];
export type Islet = [x: number, y: number, avatar?: string, name?: string];
export type Light = [x: number, y: number];
/** One square of the sea as it stands. `v` goes up with each change. */
export type SeaChunk = { cx: number; cy: number; v: number; islets: Islet[]; lights: Light[]; loot: Loot[] };
/** The week at a glance: `tiles` counts islets by squares of `TILE` cells. */
export type SeaChart = { islets: number; pearls: number; chests: number; far: number; lights: Light[]; tiles: [tx: number, ty: number, n: number][]; ends: number };
export const TILE = 64;

export const chunkOf = (n: number): number => Math.floor(n / CHUNK);
export const isletOf = (x: number, y: number, maker: Maker): Islet => (maker ? [x, y, maker.avatar, maker.name] : [x, y]);

/** Every land of some chunks as a disc: x, y, radius. */
export type Land = [x: number, y: number, r: number];
export function landsOf(chunks: Iterable<Pick<SeaChunk, 'islets' | 'lights'>>): Land[] {
  const out: Land[] = [[0, 0, HOME_RADIUS]];
  for (const c of chunks) {
    for (const [x, y] of c.lights) out.push([x, y, LIGHT_RADIUS]);
    for (const [x, y] of c.islets) out.push([x, y, ISLET_RADIUS]);
  }
  return out;
}
/** How far the nearest shore is; negative on land. */
export const shore = (x: number, y: number, lands: readonly Land[]): number => lands.reduce((d, [lx, ly, r]) => Math.min(d, Math.hypot(lx - x, ly - y) - r), Infinity);

export type Swimmer = { x: number; y: number; /** 1 full, 0 drowned. */ breath: number; dry: boolean };

/** `dt` seconds on, pushed by (`px`, `py`), at most one long. */
export function swim(s: Swimmer, px: number, py: number, dt: number, lands: readonly Land[]): Swimmer {
  const speed = s.dry ? WALK_SPEED : SWIM_SPEED;
  const clamp = (n: number): number => Math.max(-HALF_SEA, Math.min(HALF_SEA, n));
  const x = clamp(s.x + px * speed * dt);
  const y = clamp(s.y + py * speed * dt);
  const dry = shore(x, y, lands) <= 0;
  const breath = dry ? Math.min(1, s.breath + (dt * 1000) / REFILL_MS) : Math.max(0, s.breath - (dt * 1000) / BREATH_MS);
  return { x, y, breath, dry };
}
