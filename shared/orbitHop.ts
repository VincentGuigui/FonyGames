/**
 * Orbit Hop's chain of planets and its ball. Spec: docs/specs/games/orbit-hop.md §2
 *
 * Pure, shared by the phones (which fly) and the tests. The chain comes from the
 * round's seed, the same on every phone. Units: `x` 0..1 across the screen, `y`
 * upwards, one unit being the screen's width; time in ms since the start.
 */

export type Planet = {
  x: number;
  y: number;
  /** The disc as drawn, and the orbit the ball circles at — also how close a flight must pass to be caught. */
  r: number;
  orbit: number;
  /** Radians a second, signed: the way the ball goes round. */
  omega: number;
  /** A drifting planet slides sideways on a sine. */
  drift: { amp: number; periodMs: number; phase: number } | null;
  /** Guard moons circling wide of the orbit — none, one, or two higher up: touching one loses the flight. */
  moons: Moon[];
  /** Its colour's hue, for the drawing. */
  hue: number;
};

export type Moon = { ring: number; omega: number; phase: number };

/** A guard moon's radius, and the ball's, for the hit. */
export const MOON_R = 0.022;
export const BALL_R = 0.02;

export const CHAIN_LENGTH = 300;
/** How fast the ball flies, units a second. */
export const BALL_SPEED = 1.6;
/** A flight that has caught nothing by then is lost. */
export const FLIGHT_MS = 2400;
/** G·M per unit of orbit radius: a wider planet pulls harder. */
export const GRAVITY = 0.8;
/** Planets within this height of the ball pull it: about the screen. */
const VIEW = 1.2;
/** How much faster the orbits spin by the end of the round, and over how long. */
const SPIN_UP = 0.7;
const SPIN_RAMP_MS = 120_000;
/** The flight's integration step. */
const STEP_MS = 4;
/** The planet just left cannot catch the ball back straight away. */
const HOME_MS = 300;
/** A lost ball is back on its planet after this. */
export const LOST_MS = 150;
/** The quickest honest hop: the referee's bound on a claimed height. */
export const MIN_HOP_MS = 250;
/** Planets past this one start to drift. */
const DRIFT_FROM = 25;
/** Planets past this one may have a guard moon; past the second, more of them; past the third, some have two. */
const MOONS_FROM = 15;
const MORE_MOONS_FROM = 50;
const TWO_MOONS_FROM = 60;
/** Difficulty reaches its top at this planet. */
const HARDEST = 40;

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

export function buildChain(seed: number, length = CHAIN_LENGTH): Planet[] {
  const r = rng(seed);
  const out: Planet[] = [];
  let y = 0;
  let x = 0.5;
  for (let n = 0; n < length; n++) {
    const d = Math.min(1, n / HARDEST);
    const orbit = 0.11 - 0.04 * d;
    if (n > 0) {
      y += 0.34 + 0.18 * d * (0.7 + 0.3 * r());
      // Sideways at random, but never off the screen, and never straight above.
      let nx = 0.18 + r() * 0.64;
      if (Math.abs(nx - x) < 0.12) nx = x + (nx < x ? -0.16 : 0.16);
      x = Math.min(0.82, Math.max(0.18, nx));
    }
    const drifts = n >= DRIFT_FROM && n % 3 === 0;
    const guarded = (n >= MOONS_FROM && n % 3 === 1) || (n >= MORE_MOONS_FROM && n % 3 === 2);
    out.push({
      x,
      y,
      r: orbit * 0.55,
      orbit,
      omega: (2.8 + 3.2 * d) * (r() < 0.5 ? -1 : 1),
      drift: drifts ? { amp: Math.min(0.14, x - 0.12, 0.88 - x), periodMs: 2600 + r() * 1800, phase: r() * Math.PI * 2 } : null,
      moons: guarded ? guards(r, orbit, n >= TWO_MOONS_FROM && n % 2 === 0) : [],
      hue: Math.floor(r() * 360),
    });
  }
  return out;
}

/** A planet's guard moons: one, or a pair — opposite on one ring, crossing on one ring, or on two rings. */
function guards(r: () => number, orbit: number, two: boolean): Moon[] {
  const first: Moon = { ring: orbit * 1.75, omega: (1.6 + 1.2 * r()) * (r() < 0.5 ? -1 : 1), phase: r() * Math.PI * 2 };
  if (!two) return [first];
  const kind = Math.floor(r() * 3);
  if (kind === 0) return [first, { ...first, phase: first.phase + Math.PI }];
  if (kind === 1) return [first, { ...first, omega: -first.omega, phase: r() * Math.PI * 2 }];
  return [first, { ring: orbit * 2.4, omega: (1.2 + 1.0 * r()) * (r() < 0.5 ? -1 : 1), phase: r() * Math.PI * 2 }];
}

/** Where a planet's guard moon is at `ms`. */
export function moonAt(p: Planet, m: Moon, ms: number): { x: number; y: number } {
  const c = centreAt(p, ms);
  const a = m.phase + (m.omega * ms) / 1000;
  return { x: c.x + m.ring * Math.cos(a), y: c.y + m.ring * Math.sin(a) };
}

/** Where a planet's centre is at `ms`. */
export function centreAt(p: Planet, ms: number): { x: number; y: number } {
  if (!p.drift) return { x: p.x, y: p.y };
  return { x: p.x + p.drift.amp * Math.sin((ms / p.drift.periodMs) * Math.PI * 2 + p.drift.phase), y: p.y };
}

export type Ball =
  /** Round planet `planet`, at angle `theta` at time `at`, turning `dir` (±1). */
  | { mode: 'orbit'; planet: number; theta: number; dir: number; at: number }
  /** Flying, at (`x`, `y`) with velocity (`vx`, `vy`) at `at`; left `from` at `left`, having turned `dir`. */
  | { mode: 'fly'; from: number; x: number; y: number; vx: number; vy: number; at: number; left: number; dir: number }
  /** Lost in space: back round `planet` at `until`, turning `dir`. */
  | { mode: 'lost'; planet: number; until: number; dir: number };

const finite = (...v: unknown[]): boolean => v.every((n) => typeof n === 'number' && Number.isFinite(n));

/** A ball from the wire, or null if it is not one on this chain. */
export function cleanBall(raw: unknown, chainLength = CHAIN_LENGTH): Ball | null {
  if (!raw || typeof raw !== 'object') return null;
  const b = raw as Record<string, unknown>;
  const onChain = (n: unknown): boolean => Number.isInteger(n) && (n as number) >= 0 && (n as number) < chainLength;
  const dir = b.dir === -1 ? -1 : 1;
  if (b.mode === 'orbit' && onChain(b.planet) && finite(b.theta, b.at)) return { mode: 'orbit', planet: b.planet as number, theta: b.theta as number, dir, at: b.at as number };
  if (b.mode === 'fly' && onChain(b.from) && finite(b.x, b.y, b.vx, b.vy, b.at, b.left)) {
    return { mode: 'fly', from: b.from as number, x: b.x as number, y: b.y as number, vx: b.vx as number, vy: b.vy as number, at: b.at as number, left: b.left as number, dir };
  }
  if (b.mode === 'lost' && onChain(b.planet) && finite(b.until)) return { mode: 'lost', planet: b.planet as number, until: b.until as number, dir };
  return null;
}

export const startBall = (): Ball => ({ mode: 'orbit', planet: 0, theta: -Math.PI / 2, dir: 1, at: 0 });

/** The planet the ball circles, or last left. */
export const planetOf = (b: Ball): number => (b.mode === 'fly' ? b.from : b.planet);

/**
 * Turning time: the round's clock, sped up as it runs — the orbits spin
 * `1 + SPIN_UP` times as fast at the end as at the start.
 */
const spinAt = (ms: number): number => ms + (SPIN_UP * ms * ms) / (2 * SPIN_RAMP_MS);

const angleAt = (p: Planet, b: { theta: number; dir: number; at: number }, ms: number): number =>
  b.theta + (b.dir * Math.abs(p.omega) * (spinAt(ms) - spinAt(b.at))) / 1000;

/** Where the ball is at `ms` (a flight: where it was at its last step). */
export function ballAt(chain: readonly Planet[], b: Ball, ms: number): { x: number; y: number } {
  if (b.mode === 'orbit') {
    const p = chain[b.planet] as Planet;
    const c = centreAt(p, ms);
    const a = angleAt(p, b, ms);
    return { x: c.x + p.orbit * Math.cos(a), y: c.y + p.orbit * Math.sin(a) };
  }
  if (b.mode === 'fly') return { x: b.x, y: b.y };
  const p = chain[b.planet] as Planet;
  return { x: p.x, y: p.y };
}

/** Let go at `ms`: off along the orbit's tangent. */
export function launch(chain: readonly Planet[], b: Ball, ms: number): Ball {
  if (b.mode !== 'orbit') return b;
  const p = chain[b.planet] as Planet;
  const a = angleAt(p, b, ms);
  const pos = ballAt(chain, b, ms);
  return { mode: 'fly', from: b.planet, x: pos.x, y: pos.y, vx: -Math.sin(a) * b.dir * BALL_SPEED, vy: Math.cos(a) * b.dir * BALL_SPEED, at: ms, left: ms, dir: b.dir };
}

/** A planet's pull, as G·M: heavier for a wider orbit. */
export const pullOf = (p: Planet): number => GRAVITY * p.orbit;

/** The planets that pull: every one on the screen around the ball. */
function inView(chain: readonly Planet[], y: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < chain.length; i++) {
    const p = chain[i] as Planet;
    if (p.y < y - VIEW) continue;
    if (p.y > y + VIEW) break;
    out.push(i);
  }
  return out;
}

export type Step = { ball: Ball; caught: boolean; lost: boolean };

/** The world's visible band, bottom to top: a flight leaving it is lost. */
export type View = { bottom: number; top: number };

/** The usual band round the planet left, for the tests and when no screen says otherwise. */
export const viewFrom = (p: Planet): View => ({ bottom: p.y - 0.45, top: p.y + 1.5 });

/**
 * Move the ball on to `ms`. A flight is integrated in fixed steps under the
 * pull of every planet in view; the first orbit it crosses catches it — any
 * planet, so a strong throw can skip one, and a weak one can fall back. A
 * guard moon touched loses it. Each
 * try turns the other way round from the last.
 */
export function advance(chain: readonly Planet[], b: Ball, ms: number, view?: View): Step {
  if (b.mode === 'orbit') return { ball: b, caught: false, lost: false };
  if (b.mode === 'lost') {
    if (ms < b.until) return { ball: b, caught: false, lost: false };
    return { ball: { mode: 'orbit', planet: b.planet, theta: -Math.PI / 2, dir: b.dir, at: ms }, caught: false, lost: false };
  }
  let { x, y, vx, vy, at } = b;
  const dt = STEP_MS / 1000;
  const { bottom, top } = view ?? viewFrom(chain[b.from] as Planet);
  while (at + STEP_MS <= ms) {
    at += STEP_MS;
    let ax = 0;
    let ay = 0;
    for (const i of inView(chain, y)) {
      const p = chain[i] as Planet;
      if (p.moons.some((moon) => { const m = moonAt(p, moon, at); return Math.hypot(m.x - x, m.y - y) <= MOON_R + BALL_R; })) {
        return { ball: { mode: 'lost', planet: b.from, until: at + LOST_MS, dir: -b.dir }, caught: false, lost: true };
      }
      const c = centreAt(p, at);
      const dx = c.x - x;
      const dy = c.y - y;
      const d2 = dx * dx + dy * dy;
      const d = Math.sqrt(d2);
      if (d <= p.orbit && (i !== b.from || at - b.left > HOME_MS)) {
        return { ball: { mode: 'orbit', planet: i, theta: Math.atan2(y - c.y, x - c.x), dir: -b.dir, at }, caught: true, lost: false };
      }
      const g = pullOf(p) / Math.max(d2, p.r * p.r) / d;
      ax += dx * g;
      ay += dy * g;
    }
    vx += ax * dt;
    vy += ay * dt;
    x += vx * dt;
    y += vy * dt;
    if (at - b.left > FLIGHT_MS || x < -0.05 || x > 1.05 || y < bottom || y > top) {
      return { ball: { mode: 'lost', planet: b.from, until: at + LOST_MS, dir: -b.dir }, caught: false, lost: true };
    }
  }
  return { ball: { ...b, x, y, vx, vy, at }, caught: false, lost: false };
}

/** Fly a launch out until it is caught or lost. */
export function flyOut(chain: readonly Planet[], b: Ball, from: number): Step {
  const s = advance(chain, b, from + FLIGHT_MS + STEP_MS * 2);
  return s.caught || s.lost ? s : { ball: { mode: 'lost', planet: planetOf(b), until: from + FLIGHT_MS + LOST_MS, dir: b.mode === 'fly' ? -b.dir : 1 }, caught: false, lost: true };
}
