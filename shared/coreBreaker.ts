/**
 * Core Breaker's arena and ball physics. Spec: docs/specs/games/core-breaker.md §2
 *
 * Pure, shared by the phones and the referee: the five rings a seed builds, how
 * they turn with the round's clock, where the seats are, and how a ball moves,
 * bounces and breaks bricks. World coordinates: the rings fill the unit circle,
 * the arena's wall stands further out at `WALL_R`, y pointing down (as on a canvas), angles in radians.
 */

export type BrickKind = 'brick' | 'steel' | 'gold';
export type Bonus = 'triple' | 'fire' | 'long' | 'rapid' | 'magnet' | 'drill' | 'bomb';
export const BONUSES: readonly Bonus[] = ['triple', 'fire', 'long', 'rapid', 'magnet', 'drill', 'bomb'];

export const RINGS = 5;
export const CORE_R = 0.1;
export const RING_W = 0.06;
const RING_FIRST = 0.16;
const RING_STEP = 0.14;
/** The hits the core takes: this many alone, and more for each player beyond, so a crowd does not end it in seconds. */
export const CORE_HITS = 30;
export const CORE_HITS_EACH = 20;
export const coreHits = (players: number): number => CORE_HITS + CORE_HITS_EACH * Math.max(0, players - 1);
/** A ring with no breakable brick left standing is rebuilt, whole, this long after. */
export const REBUILD_MS = 5000;
/** In its last sixth, the core throbs red. */
export const inDanger = (left: number, target: number): boolean => left <= Math.max(5, Math.round(target / 6));

export const BALL_R = 0.022;
export const BALL_SPEED = 1.35;
export const BALL_LIFE_MS = 10_000;
export const LONG_LIFE_MS = 16_000;
export const LONG_FOR_MS = 10_000;
export const RAPID_FOR_MS = 8000;
export const MAGNET_FOR_MS = 8000;
export const DRILL_FOR_MS = 8000;
/** How fast a magnetised ball turns towards the core, radians a second. */
const MAGNET_TURN = 1.8;

/** At half its hits the core fights back, this long after the blow that got it there. */
export const RAGE_DELAY_MS = 1200;
/** The rings then spin this much faster. */
export const RAGE_SPIN = 1.7;
/** And the core sends shockwaves that throw balls back: the first, then one every… */
export const WAVE_FIRST_MS = 1500;
export const WAVE_EVERY_MS = 6000;
export const WAVE_SPEED = 0.9;
export const WAVE_REACH = 1.2;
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

/** How far ring `ring` has turned `ms` into the round, faster from `rageAt` on. */
export const ringAngle = (ring: Ring, ms: number, rageAt: number | null = null): number =>
  ring.phase + (ring.speed * (ms + (rageAt === null ? 0 : Math.max(0, ms - rageAt) * (RAGE_SPIN - 1)))) / 1000;

/** The radius of the core's shockwave `ms` into the round, or null between waves. */
export function waveAt(ms: number, rageAt: number | null): number | null {
  if (rageAt === null) return null;
  const since = ms - rageAt - WAVE_FIRST_MS;
  if (since < 0) return null;
  const r = CORE_R + ((since % WAVE_EVERY_MS) / 1000) * WAVE_SPEED;
  return r <= WAVE_REACH ? r : null;
}

/** How long until the next shockwave leaves the core, or null before the core fights back. */
export function waveIn(ms: number, rageAt: number | null): number | null {
  if (rageAt === null) return null;
  const since = ms - rageAt - WAVE_FIRST_MS;
  return since < 0 ? -since : WAVE_EVERY_MS - (since % WAVE_EVERY_MS);
}

/** Has every breakable brick of ring `k` been broken? */
export const ringFallen = (ring: Ring, k: number, broken: readonly number[]): boolean => ring.kinds.every((kind, slot) => kind === 'steel' || isBroken(broken, k, slot));

const TAU = Math.PI * 2;
const wrap = (a: number): number => ((a % TAU) + TAU) % TAU;

/** The brick of `ring` under world angle `a`, `ms` into the round. */
export const slotAt = (ring: Ring, a: number, ms: number, rageAt: number | null = null): number =>
  Math.floor((wrap(a - ringAngle(ring, ms, rageAt)) / TAU) * ring.kinds.length) % ring.kinds.length;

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

export type Ball = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  born: number;
  life: number;
  /** Goes through breakable bricks. */
  fire: boolean;
  /** Curves towards the core. */
  magnet?: boolean;
  /** Goes through steel. */
  drill?: boolean;
  /** Explodes on the first brick it meets. */
  bomb?: boolean;
};

export type ShotOptions = { triple: boolean; fire: boolean; life: number; magnet?: boolean; drill?: boolean; bomb?: boolean };

/** The balls one shot fires from seat angle `seat`, at round time `ms`. */
export function shoot(seat: number, aim: number, ms: number, opts: ShotOptions): Ball[] {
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
    magnet: !!opts.magnet,
    drill: !!opts.drill,
    bomb: !!opts.bomb && i === Math.floor(fans.length / 2),
  }));
}

export type Hit = { kind: 'brick'; ring: number; slot: number; brick: BrickKind } | { kind: 'core' } | { kind: 'wall' } | { kind: 'boom' };

/** A bomb going off on brick `slot` of ring `k`: its neighbours each side, and the bricks just inside and outside it. */
function blast(arena: Arena, broken: number[], k: number, slot: number, t: number, rageAt: number | null, breaks: boolean, hits: Hit[]): void {
  const ring = arena[k] as Ring;
  const n = ring.kinds.length;
  const angle = ringAngle(ring, t, rageAt) + ((slot + 0.5) * TAU) / n;
  const around: [number, number][] = [
    [k, (slot + n - 1) % n],
    [k, (slot + 1) % n],
  ];
  for (const j of [k - 1, k + 1]) if (arena[j]) around.push([j, slotAt(arena[j] as Ring, angle, t, rageAt)]);
  for (const [j, s] of around) {
    const brick = (arena[j] as Ring).kinds[s] as BrickKind;
    if (brick === 'steel' || isBroken(broken, j, s)) continue;
    hits.push({ kind: 'brick', ring: j, slot: s, brick });
    if (breaks) broken[j] = (broken[j] ?? 0) | (1 << s);
  }
  hits.push({ kind: 'boom' });
}

/** Steps no longer than this, so a ball never skips a ring. */
const SUB_MS = 4;

/**
 * Move a ball from round time `from` to `to` against the arena as `broken` has
 * it, bouncing. Returns what it touched, and whether it is still alive (it dies
 * on the core and at the end of its life). `broken` is updated for bricks it
 * breaks when `breaks` is set.
 */
export function advance(b: Ball, arena: Arena, broken: number[], from: number, to: number, breaks: boolean, rageAt: number | null = null): { hits: Hit[]; alive: boolean } {
  const hits: Hit[] = [];
  let t = from;
  const end = Math.min(to, b.born + b.life);
  while (t < end) {
    const step = Math.min(SUB_MS, end - t);
    t += step;
    const px = b.x;
    const py = b.y;
    const pd = Math.hypot(px, py);
    if (b.magnet) pull(b, (MAGNET_TURN * step) / 1000);
    b.x += (b.vx * step) / 1000;
    b.y += (b.vy * step) / 1000;
    const d = Math.hypot(b.x, b.y);
    if (d <= CORE_R + BALL_R) {
      hits.push({ kind: 'core' });
      return { hits, alive: false };
    }
    const wave = waveAt(t, rageAt);
    if (wave !== null && Math.abs(d - wave) < BALL_R + 0.02) away(b, b.x / d, b.y / d, 1);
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
      const slot = slotAt(ring, Math.atan2(b.y, b.x), t, rageAt);
      if (isBroken(broken, k, slot)) continue;
      const brick = ring.kinds[slot] as BrickKind;
      if (b.bomb) {
        b.bomb = false;
        blast(arena, broken, k, slot, t, rageAt, breaks, hits);
      }
      if (brick === 'steel' && b.drill) continue;
      hits.push({ kind: 'brick', ring: k, slot, brick });
      if (brick !== 'steel' && breaks) broken[k] = (broken[k] ?? 0) | (1 << slot);
      if (brick !== 'steel' && b.fire) break;
      // Came at it from outside or inside: bounce off its face; else off its side, away from the brick.
      if (pd - BALL_R >= ring.outer) away(b, b.x / d, b.y / d, 1);
      else if (pd + BALL_R <= ring.inner) away(b, b.x / d, b.y / d, -1);
      else {
        const centre = ringAngle(ring, t, rageAt) + ((slot + 0.5) * TAU) / ring.kinds.length;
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

/** Turn the ball's velocity towards the core by at most `max` radians, keeping its speed. */
function pull(b: Ball, max: number): void {
  const heading = Math.atan2(b.vy, b.vx);
  let off = wrap(Math.atan2(-b.y, -b.x) - heading);
  if (off > Math.PI) off -= TAU;
  const next = heading + Math.max(-max, Math.min(max, off));
  const speed = Math.hypot(b.vx, b.vy);
  b.vx = Math.cos(next) * speed;
  b.vy = Math.sin(next) * speed;
}

/** Make the ball's velocity along (nx, ny) point `sign` way, mirroring it if it does not. */
function away(b: Ball, nx: number, ny: number, sign: 1 | -1): void {
  const dot = b.vx * nx + b.vy * ny;
  if (dot * sign >= 0) return;
  b.vx -= 2 * dot * nx;
  b.vy -= 2 * dot * ny;
}
