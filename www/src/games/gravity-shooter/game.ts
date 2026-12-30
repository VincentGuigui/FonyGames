import {
  GRAVITY_MAX_STRENGTH,
  GRAVITY_MIN_AIM_DISTANCE,
  GRAVITY_MAX_AIM_DISTANCE,
  GRAVITY_SHOT_TIMEOUT_MS,
  gravityBodies,
  type GravityPlanet,
  type GravityPlanetTrio,
  type GravityShot,
  type PlayerId,
  type ServerMessage,
  type GravityShooterState,
} from '../../../../shared/protocol';
import { flightDurationMs, simulateShot, type Seat, type SimResult, type Vec } from '../../../../shared/gravityFlight';
import { Sky } from './sky';

/**
 * Gravity Shooter, client side. Spec: docs/specs/games/gravity-shooter.md
 *
 * A missile's flight is `shared/gravityFlight.ts`. Turn by turn, the shooter runs it to decide
 * `hit` and the receiver to draw the same picture; with both firing at once, the referee runs
 * it and both phones only draw (`sky.ts`).
 */

export * from '../../../../shared/gravityFlight';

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
 * The one render-time transform in the whole game (spec §2.2): the seat NOT
 * at world `y = 1` flips every point so its own phone always draws itself at
 * the bottom. Self-inverse — a viewer's own local point maps back to world
 * the same way — so one function does both directions.
 */
export function viewTransform(seat: Seat, p: Vec): Vec {
  return seat === 0 ? p : { x: 1 - p.x, y: 1 - p.y };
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

/** How long a missile let go waits for the referee before it counts as refused. */
const LEAVING_MS = 1_000;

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
  /** The missiles in the air when both fire at once (spec §3.1). */
  readonly sky = new Sky();
  /** A missile let go whose departure the referee has not announced yet. */
  #leaving: { angle: number; at: number } | null = null;

  identify(me: PlayerId, now: () => number): void {
    this.#me = me;
    this.#now = now;
  }

  get me(): PlayerId {
    return this.#me;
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
    if (s.solo) return s.volley ? 0 : s.turn;
    if (s.seats[0] === this.#me) return 0;
    if (s.seats[1] === this.#me) return 1;
    return null;
  }

  get isMyTurn(): boolean {
    return !!this.#state && this.#state.phase === 'running' && this.mySeat !== null && (this.#state.volley !== null || this.mySeat === this.#state.turn);
  }

  /** Aiming is only ever mine to do, only between my own shots, and only
   *  before my own shot clock runs out (spec §2.4) — past `resolvesAt` the
   *  referee will reject it anyway, so a drag already in progress is cut off
   *  rather than left to release into a shot that never lands. */
  get canAim(): boolean {
    // Both at once: the next shot is lined up while the last one flies.
    if (this.#state?.volley) return this.isMyTurn;
    return this.isMyTurn && !this.#activeShot && !!this.#state && this.#now() < this.#state.resolvesAt;
  }

  /** Whether letting go now fires. */
  get canFire(): boolean {
    const v = this.#state?.volley;
    const seat = this.mySeat;
    if (!v || seat === null) return this.canAim;
    const flight = v.flights[seat];
    return this.isMyTurn && !v.moving && !this.leaving && !this.sky.of(seat) && (!flight || flight.endsAt <= this.#now());
  }

  /** The angle of a missile just let go, until the referee's word sets it flying. */
  get leaving(): { angle: number } | null {
    if (this.#leaving && this.#now() - this.#leaving.at > LEAVING_MS) this.#leaving = null;
    return this.#leaving;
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
    if (fresh) this.sky.clear();
    this.sky.apply(msg.d, this.#now());
    if (fresh || (this.mySeat !== null && this.sky.of(this.mySeat))) this.#leaving = null;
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

    if (this.#pendingBoard && !this.#boardTween && !this.#activeShot && this.sky.clearSky) {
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
    if (!aim || !s || seat === null || !this.canFire || (!s.volley && this.#now() >= s.resolvesAt)) return null;

    // A finger that never moved off the ship is not a shot. Strength itself
    // cannot be the test any more: everything inside the floor band is
    // deliberately strength 0 (issue #36), and that IS the weakest shot, not
    // the absence of one.
    if (aim.x === 0 && aim.y === 0) return null;
    const { angle, strength } = aimFromFinger(aim.x, aim.y);

    // Both at once: how it ends is the referee's to say, so only the aim goes up.
    if (s.volley) {
      this.#leaving = { angle, at: this.#now() };
      return { roundId: s.roundId, angle, strength, hit: false, self: false, flightMs: 0 };
    }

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
