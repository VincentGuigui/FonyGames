import { rng, type Maker, type Store } from '../shared/worlds';
import {
  BREATH_CELLS,
  CHUNK,
  HALF_SEA,
  HOME_RADIUS,
  TILE,
  chunkOf,
  isletOf,
  landsOf,
  shore,
  type Islet,
  type Light,
  type Loot,
  type SeaChart,
  type SeaChunk,
} from '../shared/waterworld';

/**
 * One week of Waterworld's sea, shared by every room. Spec: docs/specs/games/waterworld.md §2.1
 *
 * Treasures come from the seed, chunk by chunk, so only what was taken from a
 * chunk and what was added to it are stored. Runs in `Boards` (worker/boards.ts).
 */

const PEARLS = 3;
const CHEST_ODDS = 0.25;
/** No treasure this close to the home island: one has to get wet. */
const CLEAR = HOME_RADIUS + 3;
/** A body closer than this to a shore makes the land no bigger. */
const CROWDED = 0.6;
/** Leeway on how far from land one can have drowned: the wire's delays. */
const LEEWAY = 6;
/** The most of the chart sent to a phone. */
const CHART_LIGHTS = 120;
const CHART_TILES = 400;

type Kept = { v: number; islets: Islet[]; lights: Light[]; taken: number[] };
type Chart = Omit<SeaChart, 'tiles' | 'ends'> & { tiles: Record<string, number> };

const keyOf = (cx: number, cy: number): string => `sea:${cx},${cy}`;
const cellIn = (x: number, y: number): number => x - chunkOf(x) * CHUNK + (y - chunkOf(y) * CHUNK) * CHUNK;
const inSea = (x: number, y: number): boolean => Number.isInteger(x) && Number.isInteger(y) && Math.abs(x) <= HALF_SEA && Math.abs(y) <= HALF_SEA;

/** What a chunk held on Monday. */
export function lootIn(seed: number, cx: number, cy: number): Loot[] {
  const r = rng(seed ^ Math.imul(cx, 73_856_093) ^ Math.imul(cy, 19_349_663));
  r();
  const kinds: (0 | 1)[] = [0, 0, 0].slice(0, PEARLS) as (0 | 1)[];
  if (r() < CHEST_ODDS) kinds.push(1);
  const seen = new Set<number>();
  return kinds
    .map((kind): Loot => [cx * CHUNK + Math.floor(r() * CHUNK), cy * CHUNK + Math.floor(r() * CHUNK), kind])
    .filter(([x, y]) => {
      const cell = cellIn(x, y);
      if (seen.has(cell) || Math.hypot(x, y) < CLEAR) return false;
      seen.add(cell);
      return true;
    });
}

const kept = async (store: Store, cx: number, cy: number): Promise<Kept> => (await store.get<Kept>(keyOf(cx, cy))) ?? { v: 0, islets: [], lights: [], taken: [] };
const chartOf = async (store: Store): Promise<Chart> => (await store.get<Chart>('chart')) ?? { islets: 0, pearls: 0, chests: 0, far: 0, lights: [], tiles: {} };

/** Some chunks as they stand, but those the caller already has at that version. */
export async function look(store: Store, seed: number, asked: readonly [cx: number, cy: number, v?: number][]): Promise<SeaChunk[]> {
  const out: SeaChunk[] = [];
  for (const [cx, cy, v] of asked) {
    const k = await kept(store, cx, cy);
    if (v === k.v) continue;
    const taken = new Set(k.taken);
    out.push({ cx, cy, v: k.v, islets: k.islets, lights: k.lights, loot: lootIn(seed, cx, cy).filter(([x, y]) => !taken.has(cellIn(x, y))) });
  }
  return out;
}

/** The treasure at a cell goes to whoever asks first: its kind, or null. A chest leaves a lighthouse. */
export async function take(store: Store, seed: number, x: number, y: number): Promise<0 | 1 | null> {
  if (!inSea(x, y)) return null;
  const [cx, cy] = [chunkOf(x), chunkOf(y)];
  const found = lootIn(seed, cx, cy).find((l) => l[0] === x && l[1] === y);
  const k = await kept(store, cx, cy);
  if (!found || k.taken.includes(cellIn(x, y))) return null;
  const chest = found[2] === 1;
  await store.put(keyOf(cx, cy), { ...k, v: k.v + 1, taken: [...k.taken, cellIn(x, y)], lights: chest ? [...k.lights, [x, y]] : k.lights });
  const chart = await chartOf(store);
  if (chest) {
    chart.chests++;
    chart.lights.push([x, y]);
  } else chart.pearls++;
  await store.put('chart', chart);
  return found[2];
}

/** A body becomes an islet: the islet, or null where land is that close already, or too far for a breath. */
export async function drown(store: Store, x: number, y: number, maker: Maker): Promise<Islet | null> {
  if (!inSea(x, y)) return null;
  const [cx, cy] = [chunkOf(x), chunkOf(y)];
  const around = await Promise.all([-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => kept(store, cx + i, cy + j))));
  const off = shore(x, y, landsOf(around));
  if (off < CROWDED || off > BREATH_CELLS + LEEWAY) return null;
  const islet = isletOf(x, y, maker);
  const k = await kept(store, cx, cy);
  await store.put(keyOf(cx, cy), { ...k, v: k.v + 1, islets: [...k.islets, islet] });
  const chart = await chartOf(store);
  const tile = `${Math.floor(x / TILE)},${Math.floor(y / TILE)}`;
  chart.islets++;
  chart.far = Math.max(chart.far, Math.round(Math.hypot(x, y)));
  chart.tiles[tile] = (chart.tiles[tile] ?? 0) + 1;
  await store.put('chart', chart);
  return islet;
}

/** The chart for the lobby: the latest lighthouses, the busiest squares. */
export async function chart(store: Store, ends: number): Promise<SeaChart> {
  const c = await chartOf(store);
  const tiles = Object.entries(c.tiles)
    .sort((a, b) => b[1] - a[1])
    .slice(0, CHART_TILES)
    .map(([key, n]): [number, number, number] => {
      const [tx, ty] = key.split(',').map(Number) as [number, number];
      return [tx, ty, n];
    });
  return { ...c, lights: c.lights.slice(-CHART_LIGHTS), tiles, ends };
}

/** The start with the fewest islets around it, the latest lighthouse among equals: the most is left there. */
export function emptiest(c: Pick<SeaChart, 'lights' | 'tiles'>): Light {
  const at = new Map(c.tiles.map(([x, y, n]) => [`${x},${y}`, n]));
  const crowd = ([x, y]: Light): number => [-1, 0, 1].reduce((sum, i) => sum + [-1, 0, 1].reduce((s, j) => s + (at.get(`${Math.floor(x / TILE) + i},${Math.floor(y / TILE) + j}`) ?? 0), 0), 0);
  return ([[0, 0], ...c.lights] as Light[]).reduce((best, l) => (crowd(l) <= crowd(best) ? l : best));
}
