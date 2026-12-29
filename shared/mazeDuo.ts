/**
 * Maze Duo: the maze, what hides in it, and moving through it.
 * Spec: docs/specs/games/maze-duo.md §2, §6
 *
 * Lengths are in cells, `y` growing towards the bottom of the map. A direction is
 * in radians from the top of the map, clockwise.
 */

import { rng } from './beachHunt';
import { duosOf } from './climbDuo';

export const SIDE = 9;
export const CELLS = SIDE * SIDE;
/** Which of a cell's four sides are open. */
const [UP, RIGHT, DOWN, LEFT] = [1, 2, 4, 8] as const;
const WAYS = [[0, -1, UP, DOWN], [1, 0, RIGHT, LEFT], [0, 1, DOWN, UP], [-1, 0, LEFT, RIGHT]] as const;
export type Grid = readonly number[];
export type Spot = { x: number; y: number };

export const START = CELLS - SIDE;
export const EXIT = SIDE - 1;
export const middle = (cell: number): Spot => ({ x: (cell % SIDE) + 0.5, y: Math.floor(cell / SIDE) + 0.5 });
export const cellAt = (p: Spot): number => Math.floor(p.y) * SIDE + Math.floor(p.x);

/** Half a player, and half a wall. */
export const GIRTH = 0.24;
export const WALL = 0.05;
/** Cells a second, thumb all the way up; backwards is slower. */
export const PACE = 1.7;
/** How far a monster hits, and is hit from; how near it lets anybody come. */
export const GRASP = 1.1;
export const REACH = 1.35;
export const BULK = 0.5;
export const MONSTER_HP = 10;
export const STRIKE_FIRST_MS = 1000;
export const STRIKE_MS = 2000;
export const SAFE_MS = 1500;
/** How far the light carries on the ground, and what is seen without it. */
export const LIGHT = 3.2;
export const GLOW = 1.25;
export const FAR = 8;
export const GHOST_PACE = 1.1;
export const FIRST_BONUS = 5;
export const LAND_MS = 500;

export type Kind = 'coin' | 'spikes' | 'trap' | 'monster' | 'ghost';
export type Thing = Spot & { id: number; kind: Kind; /** The other end of a ghost's way. */ to?: Spot };
export type Maze = { grid: Grid; things: Thing[] };

const COUNTS = { coins: 18, spikes: 5, traps: 3, monsters: 3, ghosts: 2, loops: 10 } as const;

type Roll = (n: number) => number;
function dice(seed: number): Roll {
  const next = rng(seed);
  return (n) => Math.floor(next() * n);
}

const beside = (cell: number, dx: number, dy: number): number => {
  const [x, y] = [(cell % SIDE) + dx, Math.floor(cell / SIDE) + dy];
  return x < 0 || y < 0 || x >= SIDE || y >= SIDE ? -1 : y * SIDE + x;
};
export const waysFrom = (grid: Grid, cell: number): number[] => WAYS.filter(([, , bit]) => (grid[cell]! & bit) !== 0).map(([dx, dy]) => beside(cell, dx, dy));

/** Steps from a cell to every other, -1 where there is no way round what is `shut`. */
export function steps(grid: Grid, from: number, shut: ReadonlySet<number> = new Set()): number[] {
  const far = new Array<number>(CELLS).fill(-1);
  far[from] = 0;
  const queue = [from];
  for (const cell of queue) {
    for (const to of waysFrom(grid, cell)) {
      if (far[to]! >= 0 || shut.has(to)) continue;
      far[to] = far[cell]! + 1;
      queue.push(to);
    }
  }
  return far;
}

function carve(roll: Roll): number[] {
  const grid = new Array<number>(CELLS).fill(0);
  const open = (cell: number, way: (typeof WAYS)[number]): void => {
    grid[cell]! |= way[2];
    grid[beside(cell, way[0], way[1])]! |= way[3];
  };
  const been = new Set([START]);
  const trail = [START];
  while (trail.length > 0) {
    const cell = trail.at(-1)!;
    const next = WAYS.filter(([dx, dy]) => {
      const to = beside(cell, dx, dy);
      return to >= 0 && !been.has(to);
    });
    // The exit is a dead end: nobody walks through it by chance.
    if (next.length === 0 || cell === EXIT) {
      trail.pop();
      continue;
    }
    const way = next[roll(next.length)]!;
    open(cell, way);
    const to = beside(cell, way[0], way[1]);
    been.add(to);
    trail.push(to);
  }
  for (let left = COUNTS.loops, tries = 0; left > 0 && tries < 400; tries++) {
    const cell = roll(CELLS);
    const way = WAYS[roll(4)]!;
    const to = beside(cell, way[0], way[1]);
    if (to < 0 || (grid[cell]! & way[2]) !== 0 || [cell, to].some((c) => c === EXIT || c === START)) continue;
    open(cell, way);
    left--;
  }
  return grid;
}

/** The straight corridors a ghost could haunt, of three cells or more. */
function halls(grid: Grid): [number, number][] {
  const out: [number, number][] = [];
  for (let cell = 0; cell < CELLS; cell++) {
    for (const [dx, dy, bit, back] of [WAYS[1], WAYS[2]]) {
      if ((grid[cell]! & back) !== 0 || (grid[cell]! & bit) === 0) continue;
      let end = cell;
      while ((grid[end]! & bit) !== 0) end = beside(end, dx, dy);
      const long = dx ? end - cell : (end - cell) / SIDE;
      if (long >= 2) out.push([cell, end]);
    }
  }
  return out;
}

function furnish(grid: Grid, roll: Roll): Thing[] | null {
  const things: Omit<Thing, 'id'>[] = [];
  const near = steps(grid, START);
  const free = new Set(Array.from({ length: CELLS }, (_, i) => i).filter((c) => near[c]! > 1 && c !== EXIT));
  const pick = (from: number[]): number | undefined => from[roll(from.length)];
  const put = (kind: Kind, cell: number): void => {
    things.push({ kind, ...middle(cell) });
    free.delete(cell);
  };
  const ends = [...free].filter((c) => waysFrom(grid, c).length === 1);

  const shut = new Set<number>();
  for (let i = 0; i < COUNTS.traps; i++) {
    // Never on the only way to anywhere, or what lies behind could not be had.
    const cell = pick([...free].filter((c) => {
      if (ends.includes(c)) return false;
      const all = steps(grid, START, new Set([...shut, c]));
      return all.every((far, k) => far >= 0 || k === c || shut.has(k));
    }));
    if (cell === undefined) return null;
    shut.add(cell);
    put('trap', cell);
  }
  for (let i = 0; i < COUNTS.spikes; i++) {
    const cell = pick([...free].filter((c) => !ends.includes(c) && steps(grid, START, new Set([...shut, c]))[EXIT]! >= 0));
    if (cell === undefined) return null;
    shut.add(cell);
    put('spikes', cell);
  }
  // One monster on the way out, the others wherever a corridor can be barred.
  const out = steps(grid, EXIT, shut);
  const way: number[] = [];
  for (let c = START; c !== EXIT; ) way.push((c = waysFrom(grid, c).find((n) => !shut.has(n) && out[n] === out[c]! - 1)!));
  for (let i = 0; i < COUNTS.monsters; i++) {
    const cell = pick((i === 0 ? way : [...free]).filter((c) => free.has(c) && near[c]! > 3 && !ends.includes(c)));
    if (cell === undefined) return null;
    put('monster', cell);
  }
  const haunts = halls(grid).filter(([a, b]) => near[a]! > 2 && near[b]! > 2 && a !== EXIT && b !== EXIT);
  for (let i = 0; i < COUNTS.ghosts; i++) {
    const hall = haunts.splice(roll(haunts.length), 1)[0];
    if (!hall) return null;
    things.push({ kind: 'ghost', ...middle(hall[0]), to: middle(hall[1]) });
  }
  for (let i = 0; i < COUNTS.coins; i++) {
    const inEnds = ends.filter((c) => free.has(c));
    const cell = pick(inEnds.length > 0 ? inEnds : [...free]);
    if (cell === undefined) return null;
    put('coin', cell);
  }
  return things.map((t, id) => ({ id, ...t }));
}

/** The same maze on every machine for one seed. */
export function mazeOf(seed: number): Maze {
  const roll = dice(seed);
  for (;;) {
    const grid = carve(roll);
    const things = furnish(grid, roll);
    if (things) return { grid, things };
  }
}

/** Where a thing is `ms` into the round: only a ghost moves. */
export function whereIs(t: Thing, ms: number): Spot {
  if (!t.to) return t;
  const long = Math.hypot(t.to.x - t.x, t.to.y - t.y);
  const gone = ((Math.max(0, ms) / 1000) * GHOST_PACE) % (2 * long);
  const k = (gone > long ? 2 * long - gone : gone) / long;
  return { x: t.x + (t.to.x - t.x) * k, y: t.y + (t.to.y - t.y) * k };
}

/** Whether nothing stands between two places. */
export function clear(grid: Grid, a: Spot, b: Spot): boolean {
  let [cx, cy] = [Math.floor(a.x), Math.floor(a.y)];
  const [ex, ey] = [Math.floor(b.x), Math.floor(b.y)];
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const [sx, sy] = [Math.sign(dx), Math.sign(dy)];
  let tx = sx === 0 ? Infinity : (cx + (sx > 0 ? 1 : 0) - a.x) / dx;
  let ty = sy === 0 ? Infinity : (cy + (sy > 0 ? 1 : 0) - a.y) / dy;
  for (let i = 0; (cx !== ex || cy !== ey) && i < 4 * SIDE; i++) {
    const across = tx < ty;
    const bit = across ? (sx > 0 ? RIGHT : LEFT) : sy > 0 ? DOWN : UP;
    if (((grid[cy * SIDE + cx] ?? 0) & bit) === 0) return false;
    if (across) {
      cx += sx;
      tx += 1 / Math.abs(dx);
    } else {
      cy += sy;
      ty += 1 / Math.abs(dy);
    }
  }
  return cx === ex && cy === ey;
}

export const inside = (p: Spot): boolean => Number.isFinite(p.x) && Number.isFinite(p.y) && p.x >= 0 && p.y >= 0 && p.x < SIDE && p.y < SIDE;

/** A walk that slides along walls, posts and monsters. */
export function walk(grid: Grid, from: Spot, dx: number, dy: number, monsters: readonly Spot[] = []): Spot {
  const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 0.08));
  let { x, y } = from;
  for (let i = 0; i < n; i++) {
    const [cx, cy] = [Math.floor(x), Math.floor(y)];
    const within = (kx: number, ky: number): void => {
      const cell = grid[ky * SIDE + kx] ?? 0;
      if (!(cell & LEFT)) x = Math.max(x, kx + GIRTH);
      if (!(cell & RIGHT)) x = Math.min(x, kx + 1 - GIRTH);
      if (!(cell & UP)) y = Math.max(y, ky + GIRTH);
      if (!(cell & DOWN)) y = Math.min(y, ky + 1 - GIRTH);
    };
    x += dx / n;
    y += dy / n;
    within(cx, cy);
    const off = (px: number, py: number, r: number): void => {
      const d = Math.hypot(x - px, y - py);
      if (d >= r || d === 0) return;
      x = px + ((x - px) / d) * r;
      y = py + ((y - py) / d) * r;
    };
    for (const m of monsters) off(m.x, m.y, BULK);
    for (const [px, py] of [[cx, cy], [cx + 1, cy], [cx, cy + 1], [cx + 1, cy + 1]] as const) off(px, py, GIRTH);
    within(Math.floor(x), Math.floor(y));
  }
  // Pushed off one thing into another: stay.
  return clear(grid, from, { x, y }) && monsters.every((m) => Math.hypot(m.x - x, m.y - y) > BULK - 0.02) ? { x, y } : from;
}

/** The way a corridor leads out of a cell. */
export function facing(grid: Grid, cell: number): number {
  const at = WAYS.findIndex(([, , bit]) => (grid[cell]! & bit) !== 0);
  return (Math.max(0, at) * Math.PI) / 2;
}

/** A light, on the ground or carried through the sky. */
export type Lamp = Spot & { up: boolean };

/** Whether a place can be made out from another: near, or lit; and nothing between. */
export function shows(grid: Grid, from: Spot, at: Spot, lamp: Lamp | null): boolean {
  const far = Math.hypot(at.x - from.x, at.y - from.y);
  if (far > FAR || !clear(grid, from, at)) return false;
  return far <= GLOW || (lamp !== null && !lamp.up && Math.hypot(at.x - lamp.x, at.y - lamp.y) <= LIGHT && clear(grid, lamp, at));
}

/** What a ghost leaves: half, and one at least. */
export const haunted = (coins: number): number => coins - Math.floor(coins / 2);

/** Cells still to walk, for whoever is not out. */
export const wayLeft = (grid: Grid, at: Spot): number => steps(grid, EXIT)[cellAt(at)] ?? CELLS;

/** The duos, Lost first. */
export const crews = <T>(ids: readonly T[], { turn, swapped }: Setup): T[][] => duosOf(ids, turn).map((p) => (swapped ? [...p].reverse() : p));

export type Setup = { turn: number; swapped: boolean };
export function normaliseSetup(raw: unknown): Setup {
  const { turn, swapped } = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  return { turn: typeof turn === 'number' && Number.isInteger(turn) && turn >= 0 && turn < 1000 ? turn : 0, swapped: swapped === true };
}
