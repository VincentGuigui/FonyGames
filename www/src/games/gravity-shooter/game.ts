import {
  GRAVITY_MAX_STRENGTH,
  GRAVITY_MIN_AIM_DISTANCE,
  GRAVITY_MAX_AIM_DISTANCE,
  GRAVITY_SHIP_MARGIN,
  GRAVITY_SHOT_TIMEOUT_MS,
  gravityBodies,
  type GravityPlanet,
  type GravityPlanetTrio,
  type GravityShot,
  type PlayerId,
  type ServerMessage,
  type GravityShooterState,
} from '../../../../shared/protocol';

/**
 * Gravity Shooter, client side. Spec: docs/specs/games/gravity-shooter.md
 *
 * The referee never runs this game's physics (spec §8, by direct
 * instruction) — a shot's own trajectory is computed here, by both the
 * shooter (to decide `hit`) and the receiver (purely for its own cosmetic
 * replay), from nothing but the match's own immutable planets and the two
 * numbers a `gravity-shot` carries. `simulateShot` is that one function,
 * shared by both call sites so the two phones can never draw a different
 * picture of the same shot — only ever disagree, harmlessly, on where the
 * *pixels* land after a float rounds differently.
 *
 * ## Client-only tuning
 *
 * Every constant below stays out of `shared/protocol.ts` for the same
 * reason Sling Puck's own physics does (`www/src/games/sling-puck/physics.ts`):
 * the referee never touches any of it and never needs to agree with it.
 */

export type Vec = { x: number; y: number };

/** Which of the two fixed seats a ship sits at (spec §2.2): 0 at world
 *  `y = 1`, 1 at world `y = 0` — `GravityShooterState.seats` says who is which. */
export type Seat = 0 | 1;

export function otherSeat(seat: Seat): Seat {
  return seat === 0 ? 1 : 0;
}

/**
 * The aim ramp — the drag is anchored at the ship's nose (`launchPosition`),
 * because the base of the sprite is under the thumb and would put the weakest
 * shot inside the hull. A **floor band** first: anywhere inside
 * `GRAVITY_MIN_AIM_DISTANCE` of the nose is the weakest shot there is, a pad
 * the thumb can actually land on rather than a few pixels against the hull;
 * strength ramps from there out to `GRAVITY_MAX_AIM_DISTANCE` (issue #36).
 *
 * Both constants live in `shared/protocol.ts` rather than here, unlike the
 * rest of this file's tuning: the referee samples a fresh board's shots in
 * finger space to measure how much room for error it leaves
 * (`GRAVITY_AIM_TOLERANCE`), so this is one piece of aim geometry both sides
 * genuinely have to agree on. Re-exported so this module stays the one import
 * for everything about aiming.
 */
export { GRAVITY_MIN_AIM_DISTANCE, GRAVITY_MAX_AIM_DISTANCE };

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
 * The two impact GIFs' own durations, in ms, measured off the files rather
 * than estimated: `impact_missile.gif` is 6 frames at 90ms, `explosion.gif`
 * 16 at 60ms. The match-ending sequence plays the missile impact, then a
 * ship-centred explosion, and the results screen has to wait out both of them
 * (spec §4) — so these are a timing contract, not decoration. Re-measure if
 * either file is ever replaced.
 */
export const GRAVITY_IMPACT_GIF_MS = 540;
export const GRAVITY_EXPLOSION_GIF_MS = 960;

/**
 * The shot clock's own visible warning (spec §2.4): the shooter's ship starts
 * blinking once this much of `GRAVITY_SHOT_TIMEOUT_MS` has elapsed, at a slow
 * pulse that speeds up as the deadline gets closer — `shotClockPulseAlpha`
 * below turns "how long into this turn" into the ship's own opacity. Purely
 * cosmetic, so — same reasoning as every other constant in this section —
 * it stays out of `shared/protocol.ts` even though the timeout itself lives
 * there.
 */
export const GRAVITY_SHOT_BLINK_START_MS = 9_000;
/** Pulses per second at the moment blinking starts. */
export const GRAVITY_SHOT_BLINK_MIN_HZ = 2;
/** Pulses per second right at the deadline itself. */
export const GRAVITY_SHOT_BLINK_MAX_HZ = 5;

/**
 * The shooter's own ship opacity for this instant of its turn: solid until
 * `GRAVITY_SHOT_BLINK_START_MS`, then a sine pulse whose rate ramps linearly
 * from `GRAVITY_SHOT_BLINK_MIN_HZ` up to `GRAVITY_SHOT_BLINK_MAX_HZ` by the
 * time `elapsedMs` reaches `GRAVITY_SHOT_TIMEOUT_MS`. Never fully invisible —
 * a blinking ship is still a ship. Driven entirely by `elapsedMs` (time since
 * the turn opened, from the referee's own `resolvesAt`) rather than wall-clock
 * time, so two phones watching the same shooter blink in step without needing
 * to agree on anything but that one number.
 */
export function shotClockPulseAlpha(elapsedMs: number): number {
  if (elapsedMs < GRAVITY_SHOT_BLINK_START_MS) return 1;
  const span = GRAVITY_SHOT_TIMEOUT_MS - GRAVITY_SHOT_BLINK_START_MS;
  const t = Math.min(1, (elapsedMs - GRAVITY_SHOT_BLINK_START_MS) / span);
  const hz = GRAVITY_SHOT_BLINK_MIN_HZ + t * (GRAVITY_SHOT_BLINK_MAX_HZ - GRAVITY_SHOT_BLINK_MIN_HZ);
  const wave = 0.5 + 0.5 * Math.sin(2 * Math.PI * hz * (elapsedMs / 1000));
  return 0.35 + 0.65 * wave;
}

/** How long a re-rolled board takes to slide and resize into place, once the
 *  shot that changed it has finished flying (`displayedPlanets`). Short
 *  enough to be over before the next player has finished taking aim. */
export const GRAVITY_PLANET_TWEEN_MS = 450;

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
 * The one render-time transform in the whole game (spec §2.2): the seat NOT
 * at world `y = 1` flips every point so its own phone always draws itself at
 * the bottom. Self-inverse — a viewer's own local point maps back to world
 * the same way — so one function does both directions.
 */
export function viewTransform(seat: Seat, p: Vec): Vec {
  return seat === 0 ? p : { x: 1 - p.x, y: 1 - p.y };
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

/**
 * The finger's own position, relative to the ship, turned into an
 * angle/strength pair — the shot fires TOWARD the finger, like a targeting
 * reticle held above the ship, not away from it like a slingshot. `(0, 0)`
 * is "no finger offset yet", not a valid shot. The offset is measured from the
 * nose and the first `GRAVITY_MIN_AIM_DISTANCE` of it is all one strength —
 * the floor — so aiming close in still gives an angle, at the weakest shot.
 */
export function aimFromFinger(dx: number, dy: number): { angle: number; strength: number } {
  const distance = Math.hypot(dx, dy);
  if (distance === 0) return { angle: 0, strength: 0 };
  const reach = GRAVITY_MAX_AIM_DISTANCE - GRAVITY_MIN_AIM_DISTANCE;
  const ramped = (distance - GRAVITY_MIN_AIM_DISTANCE) / reach;
  const strength = Math.min(GRAVITY_MAX_STRENGTH, Math.max(0, ramped));
  return { angle: Math.atan2(dx, -dy), strength };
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

/** Heading from one point to the next, in `drawMissile`'s own convention:
 *  0 is straight up the screen, growing clockwise. */
export function headingBetween(from: Vec, to: Vec): number {
  return Math.atan2(to.x - from.x, from.y - to.y);
}

/**
 * Where the missile's own flight actually meets the ship it hit, in pixels.
 * The simulation stops as soon as the missile is within `GRAVITY_HIT_RADIUS`
 * of the ship's CENTRE, and that circle is far taller than the ship art (the
 * sprite is twice as wide as it is high, and the board is taller than it is
 * wide), so the last simulated point floats above the ship rather than
 * touching it. Walking from there toward the centre and stopping at the
 * sprite's own ellipse puts the burst on the hull.
 */
export function contactPoint(from: Vec, shipCentre: Vec, shipW: number, shipH: number): Vec {
  const dx = shipCentre.x - from.x;
  const dy = shipCentre.y - from.y;
  const a = shipW / 2;
  const b = shipH / 2;
  // Solve for the smallest t in [0,1] with the point on the ship's ellipse.
  const qa = (dx * dx) / (a * a) + (dy * dy) / (b * b);
  if (qa <= 0) return shipCentre;
  const start = ((from.x - shipCentre.x) ** 2) / (a * a) + ((from.y - shipCentre.y) ** 2) / (b * b);
  if (start <= 1) return from; // already touching the hull
  const t = 1 - 1 / Math.sqrt(start);
  return { x: from.x + dx * t, y: from.y + dy * t };
}

/** A shot in flight (or just resolved), for the canvas to animate. */
export type ActiveShot = {
  seat: Seat;
  result: SimResult;
  /** Local clock time the flight started, so progress can be read at any frame. */
  startedAt: number;
};

/** Drawn only in the impossible case of a board being asked for before one
 *  has ever arrived — a real state always carries two planets. */
const PLACEHOLDER_PLANET: GravityPlanet = { x: 0.5, y: 0.5, r: 0, art: 0 };

/** Slow at both ends, quick through the middle — a board that eases into place
 *  rather than starting and stopping dead. */
function easeInOut(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/**
 * Both boards ordered left to right. The referee shuffles which slot each
 * planet lands in, so pairing by slot would send them across each other
 * through the middle of the board; pairing by screen order keeps each slide
 * short and uncrossed.
 *
 * Not by SIDE, which only works while there is exactly one planet per half:
 * with three planets split two/one (spec §2.1) the crowded side can swap
 * between boards. Left-to-right order survives that, and the slide is cosmetic
 * either way, so this is simply the ordering that crosses fewest paths.
 */
function leftToRight(board: readonly GravityPlanet[]): GravityPlanet[] {
  return [...board].sort((a, b) => a.x - b.x);
}

/** Everything the canvas needs to draw a board: the star's own size, and every
 *  planet. Position and radius are all that ever move. */
export type DisplayBoard = { starRadius: number; planets: GravityPlanetTrio };

function boardOf(state: GravityShooterState): DisplayBoard {
  return { starRadius: state.starRadius, planets: state.planets };
}

/** Positions and radii eased from one board to the other, the star's own size
 *  included. `art` is taken from the destination for the whole slide: the
 *  sprite changes as the movement starts, which reads as a new planet arriving
 *  rather than the one you were watching changing its mind at the end. */
function tweenBoards(from: DisplayBoard, to: DisplayBoard, t: number): DisplayBoard {
  const a = leftToRight(from.planets);
  const b = leftToRight(to.planets);
  const mix = (index: number): GravityPlanet => {
    const one = a[index] ?? PLACEHOLDER_PLANET;
    const two = b[index] ?? one;
    return {
      x: one.x + (two.x - one.x) * t,
      y: one.y + (two.y - one.y) * t,
      r: one.r + (two.r - one.r) * t,
      art: two.art,
    };
  };
  return {
    starRadius: from.starRadius + (to.starRadius - from.starRadius) * t,
    planets: [mix(0), mix(1), mix(2)],
  };
}

function sameShot(a: GravityShot | null, b: GravityShot): boolean {
  return !!a && a.shooter === b.shooter && a.angle === b.angle && a.strength === b.strength && a.hit === b.hit && a.self === b.self && a.timedOut === b.timedOut;
}

/**
 * The room's own view of the match: the shared state, plus the two bits of
 * purely-local business the referee has no opinion on — the aim currently
 * being dragged, and the shot currently animating.
 */
export class GravityGame {
  #me: PlayerId = '';
  #now: () => number = () => Date.now();
  #state: GravityShooterState | null = null;
  #aim: Vec | null = null;
  #activeShot: ActiveShot | null = null;
  /** The board currently drawn, the board waiting to be, and the ease between
   *  them — see `displayedPlanets`. Purely cosmetic; physics never reads these. */
  #shownBoard: DisplayBoard | null = null;
  #pendingBoard: DisplayBoard | null = null;
  #boardTween: { from: DisplayBoard; to: DisplayBoard; startedAt: number } | null = null;
  /** The last shot this phone has already started an animation for — so an
   *  echo of a shot fired optimistically (spec §2.3) never restarts it. */
  #animatedShot: GravityShot | null = null;

  identify(me: PlayerId, now: () => number): void {
    this.#me = me;
    this.#now = now;
  }

  get state(): GravityShooterState | null {
    return this.#state;
  }

  /** The winning seat, or null — a caller wanting a player id back has
   *  `state.seats[winner]`. */
  get winner(): Seat | null {
    return this.#state?.winner ?? null;
  }

  /**
   * Whichever seat is mine to fly right now. Fixed for the whole match in a
   * real two-player game; in solo (`state.solo`) both `seats` are the same
   * connected player, so a player id cannot tell the ships apart — "mine" is
   * instead whichever seat currently holds the turn, which is exactly the
   * seat a hotseat player is meant to be flying this instant.
   */
  get mySeat(): Seat | null {
    const s = this.#state;
    if (!s) return null;
    if (s.solo) return s.turn;
    if (s.seats[0] === this.#me) return 0;
    if (s.seats[1] === this.#me) return 1;
    return null;
  }

  get isMyTurn(): boolean {
    return !!this.#state && this.#state.phase === 'running' && this.mySeat === this.#state.turn;
  }

  /** Aiming is only ever mine to do, only between my own shots, and only
   *  before my own shot clock runs out (spec §2.4) — past `resolvesAt` the
   *  referee will reject it anyway, so a drag already in progress is cut off
   *  rather than left to release into a shot that never lands. */
  get canAim(): boolean {
    return this.isMyTurn && !this.#activeShot && !!this.#state && this.#now() < this.#state.resolvesAt;
  }

  /** The clock this phone is using to judge its own shot clock — `identify`'s
   *  own `now`, exposed so the canvas can time the blink (`shotClockPulseAlpha`)
   *  off the same clock everything else here already uses. */
  now(): number {
    return this.#now();
  }

  get aim(): Vec | null {
    return this.#aim;
  }

  get activeShot(): ActiveShot | null {
    return this.#activeShot;
  }

  apply(msg: ServerMessage): void {
    if (msg.t !== 'gravity') return;
    const fresh = !this.#state || this.#state.roundId !== msg.d.roundId;
    /**
     * The map the shot being reported was actually FIRED on. The referee
     * re-rolls the planets every `GRAVITY_SHOTS_PER_MAP` shots (spec §2.1),
     * and that re-roll rides the very frame that reports the shot which
     * triggered it — so replaying `lastShot` against the incoming planets
     * would draw the flight through a board that did not exist when it was
     * fired. The shooter's own phone never hits this (it simulated at release
     * and dedupes on `#animatedShot`); the receiver always would.
     */
    const planetsWhenFired = this.#state?.planets ?? msg.d.planets;
    const starWhenFired = this.#state?.starRadius ?? msg.d.starRadius;
    this.#state = msg.d;
    if (fresh) {
      this.#activeShot = null;
      this.#animatedShot = null;
      this.#aim = null;
      this.#shownBoard = boardOf(msg.d);
      this.#pendingBoard = null;
      this.#boardTween = null;
      return;
    }

    // A re-rolled board is queued, never adopted on arrival: it rides the same
    // frame as the shot that triggered it, and that shot is still in the air.
    // `displayedBoard` below is what eventually takes it.
    if (this.#shownBoard && msg.d.planets !== this.#boardTarget()?.planets) {
      this.#pendingBoard = boardOf(msg.d);
    }

    const shot = msg.d.lastShot;
    // `timedOut` is the referee's own marker for a turn nobody aimed (spec
    // §2.4). Animating it would fly a full-speed missile (the launch speed has
    // a floor) straight into the opponent and then report a miss, which is
    // exactly as confusing as it sounds. Not "strength is 0": since issue #36
    // that is the weakest real shot on the ramp, and it must still fly.
    if (shot && !shot.timedOut && !sameShot(this.#animatedShot, shot)) {
      this.#animatedShot = shot;
      this.#activeShot = {
        seat: shot.shooter,
        result: simulateShot(gravityBodies(starWhenFired, planetsWhenFired), shot.shooter, shot.angle, shot.strength),
        startedAt: this.#now(),
      };
    } else if (shot && shot.timedOut) {
      this.#animatedShot = shot;
    }
  }

  /** Whichever board the display is currently heading for. */
  #boardTarget(): DisplayBoard | null {
    return this.#boardTween?.to ?? this.#pendingBoard ?? this.#shownBoard;
  }

  /**
   * The board to DRAW this frame, which is deliberately not always the board
   * the referee currently has (spec §2.1):
   *
   * 1. While a shot is in flight, the planets it was fired on stay put. The
   *    missile is flying a trajectory that board shaped, so swapping underneath
   *    it would show the shot curving around planets that are not there.
   * 2. Once the flight is done, the new board is eased in over
   *    `GRAVITY_PLANET_TWEEN_MS` — position and radius both — rather than
   *    teleporting.
   *
   * Only ever cosmetic: every simulation (a real shot, the aim preview, the
   * referee's own fairness check) uses `state.planets`, the authoritative
   * board, so what a shot does is never decided by where the art has slid to.
   * Advances the tween as a side effect, which is why the canvas calls it once
   * per frame rather than caching it.
   *
   * Nothing downstream cares which slot each planet lands in — the canvas just
   * iterates them — so mid-slide they come back in left-to-right order (see
   * `leftToRight`), while a settled board is returned exactly as the referee
   * sent it.
   */
  displayedBoard(): DisplayBoard {
    const state = this.#state;
    if (!state) return this.#shownBoard ?? { starRadius: 0, planets: [PLACEHOLDER_PLANET, PLACEHOLDER_PLANET, PLACEHOLDER_PLANET] };
    if (!this.#shownBoard) {
      this.#shownBoard = boardOf(state);
      return this.#shownBoard;
    }

    if (this.#pendingBoard && !this.#boardTween && !this.#activeShot) {
      this.#boardTween = { from: this.#shownBoard, to: this.#pendingBoard, startedAt: this.#now() };
      this.#pendingBoard = null;
    }

    const tween = this.#boardTween;
    if (!tween) return this.#shownBoard;

    const progress = (this.#now() - tween.startedAt) / GRAVITY_PLANET_TWEEN_MS;
    if (progress >= 1) {
      this.#shownBoard = tween.to;
      this.#boardTween = null;
      return this.#shownBoard;
    }
    return tweenBoards(tween.from, tween.to, easeInOut(Math.max(0, progress)));
  }

  /* ------------------------- input ------------------------- */

  beginAim(): boolean {
    if (!this.canAim) return false;
    this.#aim = { x: 0, y: 0 };
    return true;
  }

  /** Move the finger, clamped to `GRAVITY_MAX_AIM_DISTANCE` from the nose —
   *  that distance is a full-strength shot. */
  updateAim(dx: number, dy: number): void {
    if (!this.#aim) return;
    const distance = Math.hypot(dx, dy);
    const scale = distance > GRAVITY_MAX_AIM_DISTANCE && distance > 0 ? GRAVITY_MAX_AIM_DISTANCE / distance : 1;
    this.#aim = { x: dx * scale, y: dy * scale };
  }

  cancelAim(): void {
    this.#aim = null;
  }

  /**
   * Let go. Runs the shot's own simulation right here, on the shooter's own
   * phone (spec §2.3, §8) — the caller sends the returned payload over the
   * wire as-is. Returns null when nothing was pulled far enough to be a shot.
   */
  releaseAim(): { roundId: number; angle: number; strength: number; hit: boolean; self: boolean; flightMs: number } | null {
    const aim = this.#aim;
    this.#aim = null;
    const s = this.#state;
    const seat = this.mySeat;
    // The deadline can pass between the last frame's `canAim` check (which
    // cancels a live drag once it does) and this call — belt and braces
    // against firing a shot the referee has already moved past.
    if (!aim || !s || seat === null || this.#now() >= s.resolvesAt) return null;

    // A finger that never moved off the ship is not a shot. Strength itself
    // cannot be the test any more: everything inside the floor band is
    // deliberately strength 0 (issue #36), and that IS the weakest shot, not
    // the absence of one.
    if (aim.x === 0 && aim.y === 0) return null;
    const { angle, strength } = aimFromFinger(aim.x, aim.y);

    const result = simulateShot(gravityBodies(s.starRadius, s.planets), seat, angle, strength);
    const shot: GravityShot = { shooter: seat, angle, strength, hit: result.hit, self: result.self === true, timedOut: false };
    this.#animatedShot = shot;
    this.#activeShot = { seat, result, startedAt: this.#now() };
    // The flight's own wall-clock length goes up with the shot: the referee
    // holds the opponent's clock back by exactly what they are about to sit
    // through (issue #34).
    return { roundId: s.roundId, angle, strength, hit: result.hit, self: result.self === true, flightMs: flightDurationMs(result.path) };
  }

  /** How far into its own flight the active shot is, in ms — for the canvas
   *  to pick a point off `result.path`. Null once nothing is animating. */
  shotElapsedMs(): number | null {
    const shot = this.#activeShot;
    return shot ? this.#now() - shot.startedAt : null;
  }

  /** The canvas is done showing this shot (its flight, then any impact GIF). */
  clearActiveShot(): void {
    this.#activeShot = null;
  }
}
