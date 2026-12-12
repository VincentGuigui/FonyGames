/**
 * Orbit Hop's chain of planets and its ball. Spec: docs/specs/games/orbit-hop.md §2
 *
 * Pure, shared by the phones (which fly) and the tests. The chain comes from the
 * round's seed (Infinite's is fixed), the same on every phone. Units: `x` 0..1 across the screen, `y`
 * upwards, one unit being the screen's width; time in ms since the start.
 */

import type { OrbitMode } from './protocol';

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
  /** A black hole off the path between this planet and the next: it pulls harder, and touching it loses the flight. */
  hole: Hole | null;
  /** Its colour's hue, for the drawing. */
  hue: number;
};

export type Hole = { x: number; y: number; drift: { amp: number; periodMs: number; phase: number } | null };

/** A black hole's reach (touching it loses the flight) and its pull, a bit above the strongest planet's. */
export const HOLE_R = 0.03;
export const HOLE_PULL = 0.11;

export type Moon = { ring: number; omega: number; phase: number };

/** A guard moon's radius, and the ball's, for the hit. */
export const MOON_R = 0.022;
export const BALL_R = 0.02;

/**
 * A course: how long the chain is, how slowly it hardens (every threshold, in
 * planets, multiplied by `pace`), how much faster the orbits spin by the end
 * of a timed round, and their spin (rad/s) from the first planet to the hardest.
 */
export type Course = { length: number; pace: number; spinUp: number; spin: [number, number] };
export const COURSES: Record<OrbitMode, Course> = {
  classic: { length: 300, pace: 1, spinUp: 0.7, spin: [2.8, 6] },
  // Endless in practice; hardens three times slower but starts spinning half as fast again; no clock to spin up with.
  infinite: { length: 5000, pace: 3, spinUp: 0, spin: [4.2, 6] },
};
/** Infinite's milestones: every this many planets, the tally of players who got there. */
export const MILESTONE = 50;
/** Infinite's one map: the same on every phone, in every room, every time. */
export const INFINITE_SEED = 20261212;
export const CHAIN_LENGTH = COURSES.classic.length;

/** A built chain, carrying its course's spin-up. */
export type Chain = readonly Planet[] & { readonly spinUp?: number };
/** How fast the ball flies, units a second. */
export const BALL_SPEED = 1.6;
/** A flight that has caught nothing by then is lost. */
export const FLIGHT_MS = 2400;
/** G·M per unit of orbit radius: a wider planet pulls harder. */
export const GRAVITY = 0.8;
/** Planets within this height of the ball pull it: about the screen. */
const VIEW = 1.2;
/** Over how long the orbits spin up, then hold that speed. */
const SPIN_RAMP_MS = 180_000;
/** The flight's integration step. */
const STEP_MS = 4;
/** The planet just left cannot catch the ball back straight away. */
const HOME_MS = 300;
/** A lost ball is back on its planet after this. */
export const LOST_MS = 150;
/** The quickest honest hop: the referee's bound on a claimed height. */
export const MIN_HOP_MS = 250;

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

export function buildChain(seed: number, course: Course = COURSES.classic): Chain {
  const { length, pace } = course;
  const [spinFrom, spinTo] = course.spin;
  // Where things start, in planets: drift, guard moons (more, then pairs), black
  // holes, and where the difficulty tops out.
  const DRIFT_FROM = 25 * pace;
  const MOONS_FROM = 15 * pace;
  const MORE_MOONS_FROM = 50 * pace;
  const TWO_MOONS_FROM = 60 * pace;
  const HOLES_FROM = 28 * pace;
  const HARDEST = 40 * pace;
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
      omega: (spinFrom + (spinTo - spinFrom) * d) * (r() < 0.5 ? -1 : 1),
      drift: drifts ? { amp: Math.min(0.14, x - 0.12, 0.88 - x), periodMs: 2600 + r() * 1800, phase: r() * Math.PI * 2 } : null,
      moons: guarded ? guards(r, orbit, n >= TWO_MOONS_FROM && n % 2 === 0) : [],
      hole: null,
      hue: Math.floor(r() * 360),
    });
  }
  // Black holes, from their own draw so the planets stay as they were: half-way
  // up to the next planet, on the far side of the screen from the straight path.
  const h = rng(seed ^ 0x5bd1e995);
  for (let n = HOLES_FROM; n < out.length - 1; n += 4) {
    const a = out[n] as Planet;
    const b = out[n + 1] as Planet;
    const mid = (a.x + b.x) / 2;
    const x = Math.min(0.88, Math.max(0.12, mid < 0.5 ? mid + 0.32 + h() * 0.08 : mid - 0.32 - h() * 0.08));
    const moving = h() < 0.5;
    a.hole = { x, y: (a.y + b.y) / 2, drift: moving ? { amp: Math.min(0.12, x - 0.08, 0.92 - x), periodMs: 3000 + h() * 2000, phase: h() * Math.PI * 2 } : null };
  }
  return Object.assign(out, { spinUp: course.spinUp });
}

/** Where a black hole is at `ms`. */
export function holeAt(hole: Hole, ms: number): { x: number; y: number } {
  if (!hole.drift) return { x: hole.x, y: hole.y };
  return { x: hole.x + hole.drift.amp * Math.sin((ms / hole.drift.periodMs) * Math.PI * 2 + hole.drift.phase), y: hole.y };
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
 * `1 + up` times as fast after `SPIN_RAMP_MS`, and hold there.
 */
function spinAt(ms: number, up: number): number {
  if (ms <= SPIN_RAMP_MS) return ms + (up * ms * ms) / (2 * SPIN_RAMP_MS);
  return SPIN_RAMP_MS * (1 + up / 2) + (1 + up) * (ms - SPIN_RAMP_MS);
}

const angleAt = (chain: Chain, p: Planet, b: { theta: number; dir: number; at: number }, ms: number): number => {
  const up = chain.spinUp ?? COURSES.classic.spinUp;
  return b.theta + (b.dir * Math.abs(p.omega) * (spinAt(ms, up) - spinAt(b.at, up))) / 1000;
};

/** Where the ball is at `ms` (a flight: where it was at its last step). */
export function ballAt(chain: Chain, b: Ball, ms: number): { x: number; y: number } {
  if (b.mode === 'orbit') {
    const p = chain[b.planet] as Planet;
    const c = centreAt(p, ms);
    const a = angleAt(chain, p, b, ms);
    return { x: c.x + p.orbit * Math.cos(a), y: c.y + p.orbit * Math.sin(a) };
  }
  if (b.mode === 'fly') return { x: b.x, y: b.y };
  const p = chain[b.planet] as Planet;
  return { x: p.x, y: p.y };
}

/** Let go at `ms`: off along the orbit's tangent. */
export function launch(chain: Chain, b: Ball, ms: number): Ball {
  if (b.mode !== 'orbit') return b;
  const p = chain[b.planet] as Planet;
  const a = angleAt(chain, p, b, ms);
  const pos = ballAt(chain, b, ms);
  return { mode: 'fly', from: b.planet, x: pos.x, y: pos.y, vx: -Math.sin(a) * b.dir * BALL_SPEED, vy: Math.cos(a) * b.dir * BALL_SPEED, at: ms, left: ms, dir: b.dir };
}

/** A planet's pull, as G·M: heavier for a wider orbit. */
export const pullOf = (p: Planet): number => GRAVITY * p.orbit;

/** The planets that pull: every one on the screen around the ball. */
function inView(chain: readonly Planet[], y: number): number[] {
  const out: number[] = [];
  // The chain climbs: find the first planet in view by halving, not by walking.
  let lo = 0;
  let hi = chain.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((chain[mid] as Planet).y < y - VIEW) lo = mid + 1;
    else hi = mid;
  }
  for (let i = lo; i < chain.length; i++) {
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
 * guard moon or a black hole touched loses it. Each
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
      if (p.hole) {
        const k = holeAt(p.hole, at);
        const hx = k.x - x;
        const hy = k.y - y;
        const hd = Math.hypot(hx, hy);
        if (hd <= HOLE_R + BALL_R) return { ball: { mode: 'lost', planet: b.from, until: at + LOST_MS, dir: -b.dir }, caught: false, lost: true };
        const hg = HOLE_PULL / (hd * hd) / hd;
        ax += hx * hg;
        ay += hy * hg;
      }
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

/** A mode from the lobby, or Normal. */
export const normaliseOrbitMode = (raw: unknown): OrbitMode => {
  const mode = raw && typeof raw === 'object' ? (raw as { mode?: unknown }).mode : raw;
  return mode === 'infinite' ? 'infinite' : 'classic';
};
