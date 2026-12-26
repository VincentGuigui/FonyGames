import { rng, type Maker, type Store } from '../shared/worlds';
import { FLOOR_H, LEDGE_HALF, SPRING_USES, TOWER_W, floorOf, footOf, signed, taken, trapAllowed, within, type Floor, type Ledge, type Pose, type Stone, type TowerChart } from '../shared/fossils';

/**
 * One week of Jump on Me's tower, shared by every room. Spec: docs/specs/games/jump-on-me.md §2.1
 *
 * A floor's own ledges come from the seed; only its fossils are stored. Runs in
 * `Boards` (worker/boards.ts).
 */

/** Past this many on a floor, the oldest crumbles. */
export const STONES_MAX = 60;

type Kept = { v: number; next: number; stones: Stone[] };
type Tower = { top: number; stones: number };

const kept = async (store: Store, n: number): Promise<Kept> => (await store.get<Kept>(`floor:${n}`)) ?? { v: 0, next: 1, stones: [] };
const towerOf = async (store: Store): Promise<Tower> => (await store.get<Tower>('tower')) ?? { top: 0, stones: 0 };

/** A floor's own ledges: fewer the higher, and never enough on their own. */
export function ledgesOf(seed: number, n: number): Ledge[] {
  const r = rng(seed ^ Math.imul(n + 1, 73_856_093));
  r();
  const count = Math.max(2, 6 - n);
  const apart = FLOOR_H / (count + 1);
  return Array.from({ length: count }, (_, i): Ledge => [
    Math.round((LEDGE_HALF + r() * (TOWER_W - 2 * LEDGE_HALF)) * 10) / 10,
    Math.round((footOf(n) + apart * (i + 0.7 + r() * 0.6)) * 10) / 10,
  ]);
}

const whole = (seed: number, n: number, k: Kept): Floor => ({ n, v: k.v, ledges: ledgesOf(seed, n), stones: k.stones });

/** Some floors as they stand, but those the caller already has at that version. */
export async function lookFloors(store: Store, seed: number, asked: readonly [n: number, v?: number][]): Promise<Floor[]> {
  const out: Floor[] = [];
  for (const [n, v] of asked) {
    const k = await kept(store, n);
    if (v !== k.v) out.push(whole(seed, n, k));
  }
  return out;
}

/** Somebody turns to stone: the floor as it then is, or null where there is no room. */
export async function setStone(store: Store, seed: number, at: number, y: number, asked: Pose, maker: Maker): Promise<Floor | null> {
  const n = floorOf(y);
  const tower = await towerOf(store);
  if (n > tower.top || y < footOf(n) + 0.5) return null;
  const k = await kept(store, n);
  const floor = whole(seed, n, k);
  const pose = asked === 'trap' && !trapAllowed(floor, y) ? 'step' : asked;
  const x = within(at, pose);
  if (taken(floor, x, y)) return null;
  const stone: Stone = { id: k.next, x, y, pose, left: pose === 'spring' ? SPRING_USES : 1, ...signed(maker) };
  const now: Kept = { v: k.v + 1, next: k.next + 1, stones: [...k.stones, stone].slice(-STONES_MAX) };
  await store.put(`floor:${n}`, now);
  await store.put('tower', { ...tower, stones: tower.stones + 1 });
  return whole(seed, n, now);
}

/** Somebody bounced off a springboard, or was caught by a trap and stands in its place as a step. */
export async function useStone(store: Store, seed: number, n: number, id: number, maker: Maker): Promise<Floor | null> {
  const k = await kept(store, n);
  const stone = k.stones.find((s) => s.id === id);
  if (!stone || stone.pose === 'step') return null;
  const { avatar: _avatar, name: _name, ...bare } = stone;
  const after: Stone[] = stone.pose === 'trap' ? [{ ...bare, id: k.next, pose: 'step', ...signed(maker) }] : stone.left > 1 ? [{ ...stone, left: stone.left - 1 }] : [];
  const now: Kept = { v: k.v + 1, next: k.next + 1, stones: k.stones.flatMap((s) => (s.id === id ? after : [s])) };
  await store.put(`floor:${n}`, now);
  return whole(seed, n, now);
}

/** A climber stands on floor `n`: open if it is the next. */
export async function openFloor(store: Store, n: number): Promise<number> {
  const tower = await towerOf(store);
  if (n !== tower.top + 1) return tower.top;
  await store.put('tower', { ...tower, top: n });
  return n;
}

export const towerChart = async (store: Store, ends: number): Promise<TowerChart> => ({ ...(await towerOf(store)), ends });
