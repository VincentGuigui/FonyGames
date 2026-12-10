import { BEACH_COLS, BEACH_ROWS, type BeachObject, type PlayerId } from './protocol';

/**
 * Beach Hunt's beach and its rules. Spec: docs/specs/games/beach-hunt.md §2
 *
 * Pure, and shared by the phones and the referee: the beach a seed builds, what
 * a dig does to the sand, and the rules engine — for an object in a state, what
 * a tool's action does. The referee applies them; the phones replay the same
 * digs in the same order, so every beach stays the same.
 *
 * Positions are fractions of the beach: `x` 0..1 across, `y` 0..1 down. The
 * sand is a grid of square cells, so a distance across is `BEACH_ROWS /
 * BEACH_COLS` times a distance down.
 */

export type Kind = BeachObject['kind'];
export type Tool = 'detector' | 'shovel' | 'screwdriver' | 'hammer' | 'hand';
export type Action = 'bag' | 'hit' | 'turn' | 'touch' | 'read';

/** A swipe segment: where, which way (a unit vector, in the beach's square units), with what. */
export type Dig = { x: number; y: number; dx: number; dy: number; shovel: boolean };

/** How much taller a beach is than wide, so distances can be measured in square units. */
export const ASPECT = BEACH_ROWS / BEACH_COLS;
export const HAMMER_TAPS = 30;
export const SCREW_TURNS = 10;
export const GOLD_COINS = 50;
export const HAND_COINS = 4;
export const SHOVEL_COINS = 8;
/** How close above an object's depth the sand must come before it shows through. */
export const HINT = 0.06;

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

/** The sand's height at the start: a smooth field of mounds and hollows round 0.5. */
export function buildSand(seed: number): number[] {
  const r = rng(seed ^ 0x5a17);
  const waves = Array.from({ length: 6 }, () => ({ fx: 1 + r() * 4, fy: 1 + r() * 6, p: r() * Math.PI * 2, q: r() * Math.PI * 2, a: 0.03 + r() * 0.05 }));
  const out: number[] = [];
  for (let row = 0; row < BEACH_ROWS; row++) {
    for (let col = 0; col < BEACH_COLS; col++) {
      const x = col / BEACH_COLS;
      const y = row / BEACH_ROWS;
      let h = 0.5;
      for (const w of waves) h += w.a * Math.sin(x * w.fx * Math.PI * 2 + w.p) * Math.cos(y * w.fy * Math.PI * 2 + w.q);
      out.push(Math.max(0.2, Math.min(0.8, h)));
    }
  }
  return out;
}

const cellOf = (x: number, y: number): number => {
  const col = Math.max(0, Math.min(BEACH_COLS - 1, Math.floor(x * BEACH_COLS)));
  const row = Math.max(0, Math.min(BEACH_ROWS - 1, Math.floor(y * BEACH_ROWS)));
  return row * BEACH_COLS + col;
};

export const heightAt = (sand: readonly number[], x: number, y: number): number => sand[cellOf(x, y)] ?? 0.5;

/** The objects a seed buries: kind, spot, size, depth. The gold chest waits, hidden, for the map. */
export const COUNTS: Record<Kind, number> = { jewel: 2, metalChest: 1, goldChest: 1, jewelChest: 1, ball: 2, screw: 4, shell: 4, coin: 3 };
export const RADIUS: Record<Kind, number> = { jewel: 0.035, metalChest: 0.075, goldChest: 0.08, jewelChest: 0.07, ball: 0.055, screw: 0.03, shell: 0.035, coin: 0.03 };
export const DETECTABLE: Record<Kind, boolean> = { jewel: true, metalChest: true, goldChest: false, jewelChest: true, ball: false, screw: true, shell: false, coin: true };

export function buildObjects(seed: number, sand: readonly number[]): BeachObject[] {
  const r = rng(seed ^ 0xbeac4);
  const out: BeachObject[] = [];
  let id = 0;
  for (const kind of Object.keys(COUNTS) as Kind[]) {
    for (let i = 0; i < COUNTS[kind]; i++) {
      const rad = RADIUS[kind];
      let x = 0;
      let y = 0;
      // Not on top of another, and clear of the edges.
      for (let tries = 0; tries < 40; tries++) {
        x = rad + 0.04 + r() * (1 - 2 * (rad + 0.04));
        y = 0.06 + r() * 0.88;
        const free = out.every((o) => Math.hypot(o.x - x, (o.y - y) * ASPECT) > o.r + rad + 0.02);
        if (free) break;
      }
      const big = kind.endsWith('Chest');
      out.push({
        id: id++,
        kind,
        x,
        y,
        r: rad,
        depth: heightAt(sand, x, y) - (big ? 0.18 : 0.08) - r() * 0.14,
        state: kind === 'goldChest' ? 'hidden' : kind === 'ball' ? 'full' : kind === 'jewel' || kind === 'shell' ? 'whole' : kind.endsWith('Chest') ? 'closed' : 'whole',
        hits: 0,
        turns: 0,
        coins: kind === 'goldChest' ? GOLD_COINS : 0,
        scattered: [],
        by: null,
        heldBy: null,
        heldAt: 0,
      });
    }
  }
  return out;
}

/** Dig strength: how far down the sand under the tool goes per segment, and over how wide. */
const DIG = { hand: { depth: 0.014, radius: 0.05 }, shovel: { depth: 0.045, radius: 0.07 } };
/** Thrown sand lands this far along the swipe, spread over this. */
const THROW = 0.13;
const LAND = 0.07;

/** One dig: the sand under it goes down, and as much lands further along the swipe. In place. */
export function applyDig(sand: number[], d: Dig): void {
  const { depth, radius } = d.shovel ? DIG.shovel : DIG.hand;
  let moved = 0;
  const lx = d.x + d.dx * THROW;
  const ly = d.y + (d.dy * THROW) / ASPECT;
  const landing: number[] = [];
  let weight = 0;
  // Only the cells near the dig or its landing can change.
  const reach = Math.max(radius, LAND) + 0.02;
  const colFrom = Math.max(0, Math.floor((Math.min(d.x, lx) - reach) * BEACH_COLS));
  const colTo = Math.min(BEACH_COLS - 1, Math.ceil((Math.max(d.x, lx) + reach) * BEACH_COLS));
  const rowFrom = Math.max(0, Math.floor((Math.min(d.y, ly) - reach / ASPECT) * BEACH_ROWS));
  const rowTo = Math.min(BEACH_ROWS - 1, Math.ceil((Math.max(d.y, ly) + reach / ASPECT) * BEACH_ROWS));
  for (let row = rowFrom; row <= rowTo; row++) {
    for (let col = colFrom; col <= colTo; col++) {
      const i = row * BEACH_COLS + col;
      const cx = (col + 0.5) / BEACH_COLS;
      const cy = (row + 0.5) / BEACH_ROWS;
      const dist = Math.hypot(cx - d.x, (cy - d.y) * ASPECT);
      if (dist < radius) {
        const take = Math.min(sand[i] as number, depth * (1 - dist / radius));
        sand[i] = (sand[i] as number) - take;
        moved += take;
      }
      const far = Math.hypot(cx - lx, (cy - ly) * ASPECT);
      if (far < LAND) {
        const w = 1 - far / LAND;
        landing.push(i, w);
        weight += w;
      }
    }
  }
  if (weight <= 0) return;
  for (let k = 0; k < landing.length; k += 2) {
    const i = landing[k] as number;
    sand[i] = Math.min(1.2, (sand[i] as number) + (moved * (landing[k + 1] as number)) / weight);
  }
}

/** Is an object out of the sand, so tools can reach it? */
export const uncovered = (sand: readonly number[], o: BeachObject): boolean => o.state !== 'hidden' && o.by === null && heightAt(sand, o.x, o.y) <= o.depth + 0.005;

/** The detector hears metal this far away (in square units), no further. */
export const DETECT_RANGE = 0.22;

/** The beeps' urgency: 0 far from any buried metal, 1 right on top of it. */
export function detect(sand: readonly number[], objects: readonly BeachObject[], x: number, y: number): number {
  let best = Infinity;
  for (const o of objects) {
    if (!DETECTABLE[o.kind] || o.by !== null || o.state === 'hidden' || uncovered(sand, o)) continue;
    best = Math.min(best, Math.hypot(o.x - x, (o.y - y) * ASPECT));
  }
  return best === Infinity ? 0 : Math.max(0, 1 - best / DETECT_RANGE);
}

/** The gold chest, once someone has read the map: it appears at its spot, under the sand as it is now. */
export function revealGold(sand: readonly number[], objects: BeachObject[]): void {
  for (const o of objects) {
    if (o.kind === 'goldChest' && o.state === 'hidden') {
      o.state = 'closed';
      o.depth = heightAt(sand, o.x, o.y) - 0.16;
    }
  }
}

/** Where the coins of a broken gold chest land: spread round it, the same on every phone. */
export function scatter(seed: number, o: BeachObject): [number, number][] {
  const r = rng(seed ^ (o.id * 7919));
  return Array.from({ length: o.coins }, () => {
    const a = r() * Math.PI * 2;
    const d = o.r + r() * 0.16;
    return [Math.min(0.98, Math.max(0.02, o.x + Math.cos(a) * d)), Math.min(0.98, Math.max(0.02, o.y + (Math.sin(a) * d) / ASPECT))];
  });
}

/** What an action did: points banked, and what the phones show and play. */
export type Outcome = { gain: number; event: 'none' | 'bag' | 'crack' | 'flat' | 'open' | 'break' | 'map' | 'coins' | 'nudge' | 'progress' };

const NONE: Outcome = { gain: 0, event: 'none' };

/**
 * The rules engine: what `action` with `tool` does to `o`, in place. Every
 * object, every state, every tool, in one place (spec §2.3). An action it has
 * no rule for does nothing.
 */
export function act(o: BeachObject, action: Action, tool: Tool, by: PlayerId, at?: { x: number; y: number }, seed = 0): Outcome {
  const bag = (gain: number): Outcome => {
    o.by = by;
    return { gain, event: 'bag' };
  };
  const counted = (): Outcome => {
    if (action === 'hit') o.hits++;
    else if (action === 'turn') o.turns++;
    else return NONE;
    if (o.hits >= HAMMER_TAPS || o.turns >= SCREW_TURNS) {
      o.state = 'open';
      return { gain: 0, event: 'open' };
    }
    return { gain: 0, event: 'progress' };
  };
  switch (o.kind) {
    case 'jewel':
      if (action === 'bag') return bag(o.state === 'broken' ? 10 : 30);
      if ((action === 'hit' || action === 'turn') && o.state === 'whole') {
        o.state = 'broken';
        return { gain: 0, event: 'crack' };
      }
      return NONE;
    case 'screw':
      return action === 'bag' ? bag(2) : NONE;
    case 'shell':
      if (action === 'bag') return bag(o.state === 'broken' ? 1 : 3);
      if (action === 'hit' && o.state === 'whole') {
        o.state = 'broken';
        return { gain: 0, event: 'crack' };
      }
      return NONE;
    case 'coin':
      if (action === 'bag') return bag(15);
      // The shovel flips it a little way off.
      if (action === 'touch' && tool === 'shovel') {
        o.x = Math.min(0.95, Math.max(0.05, o.x + (o.id % 2 === 0 ? 0.05 : -0.05)));
        return { gain: 0, event: 'nudge' };
      }
      return NONE;
    case 'ball':
      if (action === 'bag') return bag(o.state === 'flat' ? 1 : 10);
      if ((action === 'touch' || action === 'hit' || action === 'turn') && o.state === 'full' && tool !== 'hand') {
        o.state = 'flat';
        return { gain: 0, event: 'flat' };
      }
      return NONE;
    case 'metalChest':
      if (o.state === 'closed') return counted();
      return action === 'read' ? { gain: 0, event: 'map' } : NONE;
    case 'jewelChest':
      if (o.state === 'closed') return counted();
      if (action === 'bag') return bag(o.state === 'broken' ? 10 : 30);
      // Opened, one tap or one turn too many breaks the jewel inside.
      if ((action === 'hit' || action === 'turn') && o.state === 'open') {
        o.state = 'broken';
        return { gain: 0, event: 'crack' };
      }
      return NONE;
    case 'goldChest':
      if (o.state === 'closed') {
        if (action === 'turn') {
          o.turns++;
          if (o.turns >= SCREW_TURNS) {
            o.state = 'open';
            return { gain: 0, event: 'open' };
          }
          return { gain: 0, event: 'progress' };
        }
        if (action === 'hit') {
          o.state = 'broken';
          o.scattered = scatter(seed, o);
          o.coins = 0;
          return { gain: 0, event: 'break' };
        }
        return NONE;
      }
      if (o.state === 'open') {
        const take = action === 'bag' && tool === 'hand' ? HAND_COINS : action === 'touch' && tool === 'shovel' ? SHOVEL_COINS : 0;
        const n = Math.min(take, o.coins);
        if (n === 0) return NONE;
        o.coins -= n;
        if (o.coins === 0) o.state = 'empty';
        return { gain: n, event: 'coins' };
      }
      if (o.state === 'broken' && at && action === 'touch') {
        const reach = tool === 'shovel' ? 0.07 : 0.05;
        const keep = o.scattered.filter(([cx, cy]) => Math.hypot(cx - at.x, (cy - at.y) * ASPECT) > reach);
        const n = o.scattered.length - keep.length;
        o.scattered = keep;
        if (keep.length === 0) o.state = 'empty';
        return n > 0 ? { gain: n, event: 'coins' } : NONE;
      }
      return NONE;
  }
}

/** A broken gold chest's coins lie on the sand round it: reachable once the chest is out. */
export const coinsAt = (o: BeachObject): [number, number][] => (o.kind === 'goldChest' && o.state === 'broken' ? o.scattered : []);
