import { GRAVITY_SHIP_MARGIN, type GravityPlanet } from './protocol';

/**
 * How a missile flies in Gravity Shooter. Spec: docs/specs/games/gravity-shooter.md §2.3
 *
 * Shared because the simultaneous mode is refereed: whether two missiles meet depends on
 * both shots, so no single phone can say how its own ends (§3.1). Turn by turn, only the
 * phones run it.
 */

export type Vec = { x: number; y: number };

/** Which of the two fixed seats a ship sits at (spec §2.2): 0 at world
 *  `y = 1`, 1 at world `y = 0` — `GravityShooterState.seats` says who is which. */
export type Seat = 0 | 1;

export function otherSeat(seat: Seat): Seat {
  return seat === 0 ? 1 : 0;
}

/** Straight-line world distance between the two ships (spec §2.2) — what a
 *  bottom-to-top flight actually covers, used below to turn a target
 *  flight DURATION into a speed rather than picking one by feel. */
const GRAVITY_BOARD_HEIGHT = 1 - 2 * GRAVITY_SHIP_MARGIN;

/**
 * How long a straight, ungravitated shot should take to cross the whole
 * board, weakest pull to strongest — a *display* choice, not a gravitational
 * one: rather than leaning on `GRAVITY_G` to slow a shot down, the launch
 * speed itself is shaped so a barely-dragged shot still reads as a (slow)
 * missile in flight, and a full-strength one still reads as fast.
 *
 * The slow end doubled from 6s when the minimum impulse was halved, so the
 * gentlest possible shot now crawls. In practice it rarely crosses anything
 * at all: with a planet over the centre and gravity at four times the
 * brief's value, a shot that weak is usually captured long before its own
 * 12 seconds are up — which is the point of a floor this low.
 */
const GRAVITY_MIN_FLIGHT_S = 3;
const GRAVITY_MAX_FLIGHT_S = 12;

/**
 * Launch speed at full strength, in world widths per second. Low on purpose:
 * the slower the missile, the more of its flight gravity gets to shape, and
 * that has to stay true at a full-strength pull too.
 *
 * Derived from `GRAVITY_MIN_FLIGHT_S` above rather than hand-picked, so the
 * "about 3 seconds, full strength" the UI promises is exactly what this
 * produces rather than a number that drifts away from it.
 */
export const GRAVITY_MAX_LAUNCH_SPEED = GRAVITY_BOARD_HEIGHT / GRAVITY_MIN_FLIGHT_S;

/**
 * Launch speed at the weakest possible pull — a floor, not zero. Strength
 * scales speed BETWEEN this and `GRAVITY_MAX_LAUNCH_SPEED` (see
 * `localAimToWorldVelocity`), so even a shot barely pulled off the ship
 * still reads as a slow missile in flight, capped at `GRAVITY_MAX_FLIGHT_S`,
 * rather than crawling for as long as the lifetime budgets below allow.
 * Halved once already: a gentler floor leaves a weak shot at gravity's
 * mercy, which is where the interesting shots are.
 */
export const GRAVITY_MIN_LAUNCH_SPEED = GRAVITY_BOARD_HEIGHT / GRAVITY_MAX_FLIGHT_S;

/** Fixed-timestep gravity integration (spec §2.3): 1/60s steps. */
export const GRAVITY_STEP_MS = 1000 / 60;

/**
 * How many simulated steps the animation walks per rendered frame (issue #35).
 * A **playback rate**, and nothing else: the simulation still integrates at
 * `GRAVITY_STEP_MS`, still visits exactly the same points, and still ends the
 * same way — every lifetime budget below stays in simulated time, so a missile
 * gets the same flight, watched twice as fast. Changing `GRAVITY_G` or the
 * launch speed to hurry it along would bend the path instead.
 */
export const GRAVITY_PLAYBACK_RATE = 2;

/** How long a simulated path takes to watch, in ms — the flight's own simulated
 *  length over the playback rate. The one place that division happens. */
export function flightDurationMs(path: readonly Vec[]): number {
  return Math.max(1, ((path.length - 1) * GRAVITY_STEP_MS) / GRAVITY_PLAYBACK_RATE);
}

/**
 * How long an unresolved shot is kept alive, in ms — not one flat cap, but
 * whichever of these three currently applies to where the missile actually
 * is (issue #16), re-evaluated every step and reset every time the missile
 * moves between them:
 *
 * - `ONSCREEN`: the missile is inside the visible `[0,1]x[0,1]` board.
 * - `OFFSCREEN`: it has left the visible board but not yet flown past the
 *   opponent's own ship — still worth watching loop back in (spec §2.3/§7:
 *   the wider `GRAVITY_SIM_BOUNDS_MIN/MAX` rectangle below is what makes
 *   that possible at all; this is a shorter leash on how long it gets to try).
 * - `PAST_OPPONENT`: it has already flown beyond the opponent's own ship
 *   without hitting — a shot this far past has clearly missed, so it gets
 *   only a token extra second rather than lingering off into space.
 *
 * A budget resets on zone entry rather than accumulating for the whole
 * flight: a shot that leaves the screen, curves back in, and leaves again
 * gets a fresh `OFFSCREEN` allowance each time, the same as the first.
 */
export const GRAVITY_ONSCREEN_LIFETIME_MS = 30_000;
export const GRAVITY_OFFSCREEN_LIFETIME_MS = 7_000;
export const GRAVITY_PAST_OPPONENT_LIFETIME_MS = 1_000;

/** The loop's own outer safety valve — the longest any zone above allows,
 *  so nothing can spin forever regardless of how the zones above change. */
export const GRAVITY_MAX_STEPS = Math.ceil(GRAVITY_ONSCREEN_LIFETIME_MS / GRAVITY_STEP_MS);

/**
 * Acceleration from a planet at distance `dist`: `G * planet.r² / max(dist²,
 * planet.r²)` — mass proportional to the planet's own area, so a bigger
 * planet pulls harder at any given distance, not just asymptotically far
 * from it. The radius doubles as both the softening distance near its
 * centre and its own missile-absorption radius (spec §2.3, §12). Doubled
 * from the original brief once the launch speed above dropped — a slower
 * missile alone still doesn't feel meaningfully pulled unless the pull
 * itself is also stronger — and doubled again after that, so four times the
 * brief's own value. A star also sits permanently in the middle of the board
 * (spec §2.1) and pulls exactly like a planet does, so every shot has to be
 * curved around something rather than merely nudged.
 */
export const GRAVITY_G = 0.24;

/** How wide the ship sprite is actually drawn, in world widths — the one place
 *  that number lives, so the hitbox below and `GravityCanvas`'s own `drawShip`
 *  cannot drift apart. */
export const GRAVITY_SHIP_WIDTH = 0.22;

/**
 * The board's own width over its height, on the portrait phone this game is
 * designed for (390 x 645 css px of canvas is 0.60). Needed because world x
 * and world y are fractions of DIFFERENT screen distances: a length quoted in
 * world-x units, drawn as a world-y one, comes out too long by exactly this
 * factor.
 */
const GRAVITY_BOARD_ASPECT = 0.6;

/**
 * How far the ship's tip sits from its base, in world **y**. The art is
 * 256x128 with no padding, so the sprite is drawn exactly
 * `GRAVITY_SHIP_WIDTH / 2` tall — but that is a fraction of the board's WIDTH,
 * and this offset is applied down its HEIGHT, so it has to be converted.
 *
 * Without the conversion the launch point floated a good 28px above the hull
 * on a real phone: 0.11 of the board's height is 71px where the hull is only
 * 43px tall. One constant, so the simulation stays the same on both phones
 * whatever they are holding; exact at the aspect above and out by a pixel or
 * two on anything else, which is the price of a deterministic launch point.
 */
export const GRAVITY_SHIP_HEIGHT = (GRAVITY_SHIP_WIDTH / 2) * GRAVITY_BOARD_ASPECT;

/**
 * A missile within this distance of the opponent's ship centre is a hit (spec
 * §2.3) — half the ship's own drawn width, so **the whole ship image is the
 * target** rather than a small dot at its middle. Derived from
 * `GRAVITY_SHIP_WIDTH` rather than restated, so redrawing the ship bigger or
 * smaller moves the hitbox with it.
 */
export const GRAVITY_HIT_RADIUS = GRAVITY_SHIP_WIDTH / 2;

/**
 * The simulation's own absolute termination bounds — deliberately wider than
 * the visible `[0,1]x[0,1]` board (spec §2.3, §7), so a shot that loops
 * off-screen and curves back in is never clipped mid-flight; the
 * `GRAVITY_OFFSCREEN_LIFETIME_MS` budget above is the thing that actually
 * ends a shot that leaves the visible board and does not come back, not
 * this rectangle — this is only the unconditional outer wall for a shot
 * that somehow gets flung far enough to leave even that generous margin.
 */
export const GRAVITY_SIM_BOUNDS_MIN = -0.5;
export const GRAVITY_SIM_BOUNDS_MAX = 1.5;

/** A ship's own fixed world position — centred, inset from its own edge. This
 *  is the sprite's BASE, which is where `drawShip` plants it and what the hit
 *  radius is measured from; a shot leaves from `launchPosition` instead. */
export function shipPosition(seat: Seat): Vec {
  return { x: 0.5, y: seat === 0 ? 1 - GRAVITY_SHIP_MARGIN : GRAVITY_SHIP_MARGIN };
}

/**
 * Where a shot actually leaves from: the **nose** of the ship, one hull height
 * toward the opponent. One point, used by the real simulation, by the dashed
 * preview and by the missile marker under the finger alike: three of them
 * would disagree, putting the marker a ship-height above a trajectory that
 * started inside the hull.
 *
 * A fixed world constant rather than the rasterised sprite's own height: both
 * phones have to simulate the same flight (spec §2.3), and only one of them
 * has the shooter's screen.
 */
export function launchPosition(seat: Seat): Vec {
  const ship = shipPosition(seat);
  return { x: ship.x, y: seat === 0 ? ship.y - GRAVITY_SHIP_HEIGHT : ship.y + GRAVITY_SHIP_HEIGHT };
}

/**
 * A local aim — angle from straight up (toward the opponent), positive
 * clockwise; strength 0..1 — turned into a world-frame launch velocity.
 * `viewTransform`'s own derivative is a negation (a translation drops out of
 * a direction), so seat 1's shot is just seat 0's, flipped. Speed scales
 * LINEARLY from `GRAVITY_MIN_LAUNCH_SPEED` (strength 0) up to
 * `GRAVITY_MAX_LAUNCH_SPEED` (strength 1) rather than from zero, so the
 * weakest possible pull is still a real, if slow, shot.
 */
export function localAimToWorldVelocity(angle: number, strength: number, seat: Seat): Vec {
  const speed = GRAVITY_MIN_LAUNCH_SPEED + strength * (GRAVITY_MAX_LAUNCH_SPEED - GRAVITY_MIN_LAUNCH_SPEED);
  const local = { x: Math.sin(angle) * speed, y: -Math.cos(angle) * speed };
  return seat === 0 ? local : { x: -local.x, y: -local.y };
}

export type SimResult = {
  /** World-frame points, start to finish — the caller draws these in its own view. */
  path: Vec[];
  hit: boolean;
  /** Where a planet swallowed the missile, world-frame — undefined for every
   *  other ending (a hit, a drift-off, a timeout). The planet's own
   *  absorption radius IS its drawn radius (unlike a ship's hit radius,
   *  which is larger than its sprite), so the point the simulation stops at
   *  is already the impact location — no `contactPoint` walk-back needed. */
  absorbedAt?: Vec;
  /** The missile came back and struck the ship that fired it. */
  self?: boolean;
};

type LifetimeZone = 'onscreen' | 'offscreen' | 'past';

const ZONE_LIFETIME_MS: Record<LifetimeZone, number> = {
  onscreen: GRAVITY_ONSCREEN_LIFETIME_MS,
  offscreen: GRAVITY_OFFSCREEN_LIFETIME_MS,
  past: GRAVITY_PAST_OPPONENT_LIFETIME_MS,
};

/**
 * Which of the three lifetime zones (`GRAVITY_ONSCREEN_LIFETIME_MS` and
 * friends, above) a point currently falls in, relative to a shot's own start
 * and target. `past` outranks `offscreen`: a shot that has already flown
 * beyond its own target's row without hitting has clearly missed, regardless
 * of whether that happens to still be inside `[0,1]x[0,1]` — the opponent's
 * ship sits close to that edge (spec §2.2), so "just past the ship" and
 * "off the visible board" are almost the same place.
 */
function lifetimeZone(p: Vec, start: Vec, target: Vec): LifetimeZone {
  const travelDirection = Math.sign(target.y - start.y);
  if (travelDirection !== 0 && Math.sign(p.y - target.y) === travelDirection) return 'past';
  if (p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1) return 'onscreen';
  return 'offscreen';
}

/**
 * The whole flight of one shot — a pure function of the match's own
 * immutable planets and the two numbers that cross the wire, so the shooter
 * (deciding `hit`) and the receiver (drawing a cosmetic replay, spec §2.3)
 * always draw the same picture.
 */
export function simulateShot(
  bodies: readonly GravityPlanet[],
  shooterSeat: Seat,
  angle: number,
  strength: number,
): SimResult {
  const start = launchPosition(shooterSeat);
  const target = shipPosition(otherSeat(shooterSeat));
  const own = shipPosition(shooterSeat);
  // The shooter's own ship only counts once the missile has left it: it starts at the nose.
  let clearedOwn = false;
  const v = localAimToWorldVelocity(angle, strength, shooterSeat);

  let x = start.x;
  let y = start.y;
  let vx = v.x;
  let vy = v.y;
  const path: Vec[] = [{ x, y }];
  const dt = GRAVITY_STEP_MS / 1000;

  // Starts `onscreen` by construction — a ship's own position is always
  // inside the visible board. Resets every time the missile crosses into a
  // different zone, rather than accumulating across the whole flight, so a
  // shot that leaves the screen, loops back in, and leaves again gets a
  // fresh budget each time (issue #16).
  let zone: LifetimeZone = 'onscreen';
  let zoneEnteredAtMs = 0;

  for (let i = 0; i < GRAVITY_MAX_STEPS; i++) {
    let ax = 0;
    let ay = 0;
    for (const p of bodies) {
      const dx = p.x - x;
      const dy = p.y - y;
      const distSq = dx * dx + dy * dy;
      const dist = Math.sqrt(distSq);
      if (dist <= p.r) return { path, hit: false, absorbedAt: { x, y } }; // swallowed by the planet
      const a = (GRAVITY_G * p.r * p.r) / Math.max(distSq, p.r * p.r);
      ax += (a * dx) / dist;
      ay += (a * dy) / dist;
    }
    vx += ax * dt;
    vy += ay * dt;
    x += vx * dt;
    y += vy * dt;
    path.push({ x, y });

    if (Math.hypot(x - target.x, y - target.y) <= GRAVITY_HIT_RADIUS) return { path, hit: true };
    const ownDist = Math.hypot(x - own.x, y - own.y);
    if (ownDist > GRAVITY_HIT_RADIUS) clearedOwn = true;
    else if (clearedOwn) return { path, hit: false, self: true };
    if (x < GRAVITY_SIM_BOUNDS_MIN || x > GRAVITY_SIM_BOUNDS_MAX || y < GRAVITY_SIM_BOUNDS_MIN || y > GRAVITY_SIM_BOUNDS_MAX) {
      return { path, hit: false };
    }

    const elapsedMs = (i + 1) * GRAVITY_STEP_MS;
    const nextZone = lifetimeZone({ x, y }, start, target);
    if (nextZone !== zone) {
      zone = nextZone;
      zoneEnteredAtMs = elapsedMs;
    }
    if (elapsedMs - zoneEnteredAtMs >= ZONE_LIFETIME_MS[zone]) return { path, hit: false };
  }
  return { path, hit: false };
}

export const GRAVITY_MODES = ['together', 'turns'] as const;
export type GravityMode = (typeof GRAVITY_MODES)[number];

/** A mode from the lobby, or both at once. */
export const normaliseGravityMode = (raw: unknown): GravityMode => {
  const mode = raw && typeof raw === 'object' ? (raw as { mode?: unknown }).mode : raw;
  return mode === 'turns' ? 'turns' : 'together';
};

/** How close two missiles come before both explode, in board widths: when they look like they touch. */
export const GRAVITY_CRASH_RADIUS = 0.07;

const WATCHED_STEP_MS = GRAVITY_STEP_MS / GRAVITY_PLAYBACK_RATE;

/** Where a missile is, this long after it left. */
export function pointAt(path: readonly Vec[], elapsedMs: number): Vec {
  const at = Math.max(0, Math.min(path.length - 1, elapsedMs / WATCHED_STEP_MS));
  const a = path[Math.floor(at)] ?? { x: 0, y: 0 };
  const b = path[Math.ceil(at)] ?? a;
  const t = at - Math.floor(at);
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

export type Flown = { path: readonly Vec[]; firedAt: number; endsAt: number };

/** When two missiles in the air meet, or null if they never do. */
export function meetingAt(a: Flown, b: Flown): number | null {
  const until = Math.min(a.endsAt, b.endsAt);
  for (let t = Math.max(a.firedAt, b.firedAt); t < until; t += WATCHED_STEP_MS) {
    const p = pointAt(a.path, t - a.firedAt);
    const q = pointAt(b.path, t - b.firedAt);
    // World y spans the board's height: brought back to widths, or the zone would be an ellipse.
    if (Math.hypot(p.x - q.x, (p.y - q.y) / GRAVITY_BOARD_ASPECT) <= GRAVITY_CRASH_RADIUS) return t;
  }
  return null;
}
