/**
 * Core Breaker's arena and ball physics. Spec: docs/specs/games/core-breaker.md §2
 *
 * Pure, shared by the phones and the referee: the five rings a seed builds, how
 * they turn with the round's clock, where the seats are, and how a ball moves,
 * bounces and breaks bricks. World coordinates: the rings fill the unit circle,
 * the arena's wall stands further out at `WALL_R`, y pointing down (as on a canvas), angles in radians.
 */

export type BrickKind = 'brick' | 'steel' | 'gold';
export type Bonus = 'triple' | 'fire' | 'long' | 'rapid';
export const BONUSES: readonly Bonus[] = ['triple', 'fire', 'long', 'rapid'];

export const RINGS = 5;
export const CORE_R = 0.1;
export const RING_W = 0.06;
const RING_FIRST = 0.16;
const RING_STEP = 0.14;
/** The hits the core takes: this many alone, and more for each player beyond, so a crowd does not end it in seconds. */
export const CORE_HITS = 40;
export const coreHits = (players: number): number => CORE_HITS * Math.max(1, players);
/** A broken brick grows back this long after, so the rings close up again behind a breach. */
export const REGROW_MS = 15_000;
/** In its last sixth, the core throbs red. */
export const inDanger = (left: number, target: number): boolean => left <= Math.max(5, Math.round(target / 6));

export const BALL_R = 0.022;
export const BALL_SPEED = 1.35;
export const BALL_LIFE_MS = 10_000;
export const LONG_LIFE_MS = 16_000;
export const LONG_FOR_MS = 10_000;
export const RAPID_FOR_MS = 8000;
export const SHOT_GAP_MS = 120;
export const RAPID_GAP_MS = 70;
/** Classic: the balls a player holds at most, and how long each takes to come back. */
export const MAG = 5;
export const RELOAD_MS = 900;
export const RAPID_RELOAD_MS = 200;
/** Avalanche: the balls each player has for the round, which never fade. */
export const AVALANCHE_BALLS = 50;
export const FOREVER_MS = 3_600_000;
/** The arena's outer wall, where a launcher stands, and how far from straight in it may aim. */
export const WALL_R = 1.6;
export const LAUNCH_R = 1.52;
export const AIM_SPREAD = (75 * Math.PI) / 180;
/** A triple shot's fan, either side of the aim. */
export const TRIPLE_FAN = (12 * Math.PI) / 180;

/** A mode from the lobby, or Classic. */
export const normaliseCoreMode = (raw: unknown): 'classic' | 'avalanche' => {
  const mode = raw && typeof raw === 'object' ? (raw as { mode?: unknown }).mode : raw;
  return mode === 'avalanche' ? 'avalanche' : 'classic';
};

/** Balls in hand: `n` (fractional while one reloads) at time `at`. */
export type Ammo = { n: number; at: number };
/** How many balls `a` holds at `now`, reloading one every `reload` ms up to a full stack. */
export const ammoNow = (a: Ammo, now: number, reload: number): number => Math.min(MAG, a.n + Math.max(0, now - a.at) / reload);

export type Ring = { inner: number; outer: number; kinds: BrickKind[]; phase: number; speed: number };
export type Arena = Ring[];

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

/**
 * Ring `k`'s turn, degrees a second: the innermost fastest, each one out a
 * little slower, along a curve — and the outermost turning the other way.
 */
export const ringSpeed = (k: number): number => (k === RINGS - 1 ? -20 : 36 * 0.67 ** k);

/** Ring `k` (0 inside) has this many bricks. */
export const bricksIn = (k: number): number => 10 + 4 * k;

/** The arena a seed builds; with no `gold` (Avalanche), gold bricks are plain ones. */
export function buildArena(seed: number, gold = true): Arena {
  const r = rng(seed);
  return Array.from({ length: RINGS }, (_, k) => {
    const steel = 0.7 * (0.32 - 0.04 * k);
    const kinds = Array.from({ length: bricksIn(k) }, (): BrickKind => {
      const p = r();
      return p < steel ? 'steel' : p < steel + 0.1 && gold ? 'gold' : 'brick';
    });
    // Never a ring of steel all round, nor one with no way through at all.
    if (!kinds.some((x) => x !== 'steel')) kinds[0] = 'brick';
    const degrees = ringSpeed(k);
    return {
      inner: RING_FIRST + k * RING_STEP,
      outer: RING_FIRST + k * RING_STEP + RING_W,
      kinds,
      phase: r() * Math.PI * 2,
      speed: (degrees * Math.PI) / 180,
    };
  });
}

/** Is any brick still standing that a ball can break? Once none is, balls are unlimited. */
export const breakableLeft = (arena: Arena, broken: readonly number[]): boolean =>
  arena.some((ring, k) => ring.kinds.some((kind, slot) => kind !== 'steel' && !isBroken(broken, k, slot)));

/** How far ring `ring` has turned `ms` into the round. */
export const ringAngle = (ring: Ring, ms: number): number => ring.phase + (ring.speed * ms) / 1000;

const TAU = Math.PI * 2;
const wrap = (a: number): number => ((a % TAU) + TAU) % TAU;

/** The brick of `ring` under world angle `a`, `ms` into the round. */
export const slotAt = (ring: Ring, a: number, ms: number): number => Math.floor((wrap(a - ringAngle(ring, ms)) / TAU) * ring.kinds.length) % ring.kinds.length;

/** Seat `i` of `n`: its angle on the edge. Seat 0 at the bottom. */
export const seatAngle = (i: number, n: number): number => Math.PI / 2 + (TAU * i) / Math.max(1, n);

export const isBroken = (broken: readonly number[], k: number, slot: number): boolean => ((broken[k] ?? 0) & (1 << slot)) !== 0;

/** The bricks broken at round time `t`, a bit per brick per ring, from when each grows back. */
export const brokenAt = (gone: readonly (readonly number[])[], t: number): number[] =>
  gone.map((ring) => ring.reduce((bits, until, slot) => (until > t ? bits | (1 << slot) : bits), 0));

/** Aim from seat angle `seat` towards `aim`, held within reach of straight in. */
export function clampAim(seat: number, aim: number): number {
  const inward = seat + Math.PI;
  let d = wrap(aim - inward);
  if (d > Math.PI) d -= TAU;
  return inward + Math.max(-AIM_SPREAD, Math.min(AIM_SPREAD, d));
}

export type Ball = { x: number; y: number; vx: number; vy: number; born: number; life: number; fire: boolean };

/** The balls one shot fires from seat angle `seat`, at round time `ms`. */
export function shoot(seat: number, aim: number, ms: number, opts: { triple: boolean; fire: boolean; life: number }): Ball[] {
  const a = clampAim(seat, aim);
  const x = Math.cos(seat) * LAUNCH_R;
  const y = Math.sin(seat) * LAUNCH_R;
  const fans = opts.triple ? [-TRIPLE_FAN, 0, TRIPLE_FAN] : [0];
  return fans.map((f, i) => ({
    x,
    y,
    vx: Math.cos(a + f) * BALL_SPEED,
    vy: Math.sin(a + f) * BALL_SPEED,
    born: ms,
    life: opts.life,
    fire: opts.fire && i === Math.floor(fans.length / 2),
  }));
}

export type Hit = { kind: 'brick'; ring: number; slot: number; brick: BrickKind } | { kind: 'core' } | { kind: 'wall' };

/** Steps no longer than this, so a ball never skips a ring. */
const SUB_MS = 4;

/**
 * Move a ball from round time `from` to `to` against the arena as `broken` has
 * it, bouncing. Returns what it touched, and whether it is still alive (it dies
 * on the core and at the end of its life). `broken` is updated for bricks it
 * breaks when `breaks` is set.
 */
export function advance(b: Ball, arena: Arena, broken: number[], from: number, to: number, breaks: boolean): { hits: Hit[]; alive: boolean } {
  const hits: Hit[] = [];
  let t = from;
  const end = Math.min(to, b.born + b.life);
  while (t < end) {
    const step = Math.min(SUB_MS, end - t);
    t += step;
    const px = b.x;
    const py = b.y;
    const pd = Math.hypot(px, py);
    b.x += (b.vx * step) / 1000;
    b.y += (b.vy * step) / 1000;
    const d = Math.hypot(b.x, b.y);
    if (d <= CORE_R + BALL_R) {
      hits.push({ kind: 'core' });
      return { hits, alive: false };
    }
    if (d + BALL_R >= WALL_R) {
      away(b, b.x / d, b.y / d, -1);
      b.x = px;
      b.y = py;
      hits.push({ kind: 'wall' });
      continue;
    }
    for (let k = 0; k < arena.length; k++) {
      const ring = arena[k] as Ring;
      if (d + BALL_R <= ring.inner || d - BALL_R >= ring.outer) continue;
      const slot = slotAt(ring, Math.atan2(b.y, b.x), t);
      if (isBroken(broken, k, slot)) continue;
      const brick = ring.kinds[slot] as BrickKind;
      hits.push({ kind: 'brick', ring: k, slot, brick });
      if (brick !== 'steel' && breaks) broken[k] = (broken[k] ?? 0) | (1 << slot);
      if (brick !== 'steel' && b.fire) break;
      // Came at it from outside or inside: bounce off its face; else off its side, away from the brick.
      if (pd - BALL_R >= ring.outer) away(b, b.x / d, b.y / d, 1);
      else if (pd + BALL_R <= ring.inner) away(b, b.x / d, b.y / d, -1);
      else {
        const centre = ringAngle(ring, t) + ((slot + 0.5) * TAU) / ring.kinds.length;
        let off = wrap(Math.atan2(b.y, b.x) - centre);
        if (off > Math.PI) off -= TAU;
        away(b, -b.y / d, b.x / d, off >= 0 ? 1 : -1);
      }
      b.x = px;
      b.y = py;
      break;
    }
  }
  return { hits, alive: t < b.born + b.life };
}

/** Make the ball's velocity along (nx, ny) point `sign` way, mirroring it if it does not. */
function away(b: Ball, nx: number, ny: number, sign: 1 | -1): void {
  const dot = b.vx * nx + b.vy * ny;
  if (dot * sign >= 0) return;
  b.vx -= 2 * dot * nx;
  b.vy -= 2 * dot * ny;
}
