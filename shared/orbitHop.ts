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
  /** Its colour's hue, for the drawing. */
  hue: number;
};

export const CHAIN_LENGTH = 300;
/** How fast the ball flies, units a second. */
export const BALL_SPEED = 1.6;
/** A flight that has caught nothing by then is lost. */
export const FLIGHT_MS = 1600;
/** A lost ball is back on its planet after this. */
export const LOST_MS = 1000;
/** The quickest honest hop: the referee's bound on a claimed height. */
export const MIN_HOP_MS = 250;
/** Planets past this one start to drift. */
const DRIFT_FROM = 25;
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
    out.push({
      x,
      y,
      r: orbit * 0.55,
      orbit,
      omega: (2.2 + 2.6 * d) * (r() < 0.5 ? -1 : 1),
      drift: drifts ? { amp: Math.min(0.14, x - 0.12, 0.88 - x), periodMs: 2600 + r() * 1800, phase: r() * Math.PI * 2 } : null,
      hue: Math.floor(r() * 360),
    });
  }
  return out;
}

/** Where a planet's centre is at `ms`. */
export function centreAt(p: Planet, ms: number): { x: number; y: number } {
  if (!p.drift) return { x: p.x, y: p.y };
  return { x: p.x + p.drift.amp * Math.sin((ms / p.drift.periodMs) * Math.PI * 2 + p.drift.phase), y: p.y };
}

export type Ball =
  /** Round planet `planet`, at angle `theta` at time `at`. */
  | { mode: 'orbit'; planet: number; theta: number; at: number }
  /** Flying straight from (`x`, `y`) at `at`, having left `from`. */
  | { mode: 'fly'; from: number; x: number; y: number; vx: number; vy: number; at: number }
  /** Lost in space: back round `planet` at `until`. */
  | { mode: 'lost'; planet: number; x: number; y: number; vx: number; vy: number; at: number; until: number };

export const startBall = (): Ball => ({ mode: 'orbit', planet: 0, theta: -Math.PI / 2, at: 0 });

/** The ball's height: the planet it last reached. */
export const heightOf = (b: Ball): number => (b.mode === 'fly' ? b.from : b.planet);

/** Where the ball is at `ms`. */
export function ballAt(chain: readonly Planet[], b: Ball, ms: number): { x: number; y: number } {
  if (b.mode === 'orbit') {
    const p = chain[b.planet] as Planet;
    const c = centreAt(p, ms);
    const a = b.theta + (p.omega * (ms - b.at)) / 1000;
    return { x: c.x + p.orbit * Math.cos(a), y: c.y + p.orbit * Math.sin(a) };
  }
  const t = (ms - b.at) / 1000;
  return { x: b.x + b.vx * t, y: b.y + b.vy * t };
}

/** Let go at `ms`: straight on along the orbit's tangent. */
export function launch(chain: readonly Planet[], b: Ball, ms: number): Ball {
  if (b.mode !== 'orbit') return b;
  const p = chain[b.planet] as Planet;
  const a = b.theta + (p.omega * (ms - b.at)) / 1000;
  const pos = ballAt(chain, b, ms);
  const s = Math.sign(p.omega);
  return { mode: 'fly', from: b.planet, x: pos.x, y: pos.y, vx: -Math.sin(a) * s * BALL_SPEED, vy: Math.cos(a) * s * BALL_SPEED, at: ms };
}

export type Step = { ball: Ball; caught: boolean; lost: boolean };

/** Move the ball on to `ms`: a flight may be caught by the next planet, or lost. */
export function advance(chain: readonly Planet[], b: Ball, ms: number): Step {
  if (b.mode === 'orbit') return { ball: b, caught: false, lost: false };
  if (b.mode === 'lost') {
    if (ms < b.until) return { ball: b, caught: false, lost: false };
    return { ball: { mode: 'orbit', planet: b.planet, theta: -Math.PI / 2, at: ms }, caught: false, lost: false };
  }
  const next = chain[b.from + 1];
  const pos = ballAt(chain, b, ms);
  if (next) {
    const c = centreAt(next, ms);
    const dx = pos.x - c.x;
    const dy = pos.y - c.y;
    if (Math.hypot(dx, dy) <= next.orbit) return { ball: { mode: 'orbit', planet: b.from + 1, theta: Math.atan2(dy, dx), at: ms }, caught: true, lost: false };
  }
  const from = chain[b.from] as Planet;
  const gone = ms - b.at > FLIGHT_MS || pos.x < -0.15 || pos.x > 1.15 || pos.y < from.y - 0.6;
  if (gone) return { ball: { mode: 'lost', planet: b.from, x: b.x, y: b.y, vx: b.vx, vy: b.vy, at: b.at, until: ms + LOST_MS }, caught: false, lost: true };
  return { ball: b, caught: false, lost: false };
}

/** Fly a launch out frame by frame (60 fps) until it is caught or lost. */
export function flyOut(chain: readonly Planet[], b: Ball, from: number): Step {
  let ball = b;
  for (let ms = from; ms < from + FLIGHT_MS + 100; ms += 1000 / 60) {
    const s = advance(chain, ball, ms);
    if (s.caught || s.lost) return s;
    ball = s.ball;
  }
  return { ball, caught: false, lost: true };
}
