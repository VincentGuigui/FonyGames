import {
  GRAVITY_MAX_STRENGTH,
  GRAVITY_MIN_HIT_DAMAGE,
  GRAVITY_SHOT_TIMEOUT_MS,
  gravityBodies,
  gravityHitDamage,
  type GravityFlight,
  type GravityShooterState,
  type GravityVolley,
} from '../shared/protocol';
import { flightDurationMs, meetingAt, otherSeat, simulateShot, type Seat } from '../shared/gravityFlight';

/**
 * Gravity Shooter with both players firing at once. Spec: docs/specs/games/gravity-shooter.md §3.1
 *
 * The referee flies every missile itself here: how one ends depends on the other's, which
 * neither phone knows when it fires. Everything is a step on the state; saving, telling and
 * the alarm belong to `gravityShooter.ts`.
 */

type G = GravityShooterState & { volley: GravityVolley };

/** Solo's other ship plays by itself, this long after its last missile. */
const BOT_WAIT_MS = 2_500;

const isBot = (g: G, seat: Seat): boolean => g.solo && seat === 1;
const wait = (g: G, seat: Seat): number => (isBot(g, seat) ? BOT_WAIT_MS : GRAVITY_SHOT_TIMEOUT_MS);

export function newVolley(now: number, solo: boolean): GravityVolley {
  return {
    flights: [null, null],
    fuse: [now + GRAVITY_SHOT_TIMEOUT_MS, now + (solo ? BOT_WAIT_MS : GRAVITY_SHOT_TIMEOUT_MS)],
    fizzles: [0, 0],
    moving: false,
    fired: 0,
  };
}

export function volleyDeadline(v: GravityVolley): number {
  return Math.min(...v.flights.map((f) => f?.endsAt ?? Infinity), ...v.fuse.map((at) => at ?? Infinity));
}

const flyOf = (g: G, seat: Seat, angle: number, strength: number) =>
  simulateShot(gravityBodies(g.starRadius, g.planets), seat, angle, strength);

/** Fires, if this seat may: one missile each in the air, and none while the planets are about to change. */
export function launch(g: G, seat: Seat, angle: number, strength: number, now: number): boolean {
  const v = g.volley;
  if (g.phase !== 'running' || v.moving || v.flights[seat]) return false;
  const aim = Number.isFinite(angle) ? angle : 0;
  const push = Number.isFinite(strength) ? Math.max(0, Math.min(GRAVITY_MAX_STRENGTH, strength)) : 0;
  const sim = flyOf(g, seat, aim, push);
  const flight: GravityFlight = {
    id: ++v.fired,
    angle: aim,
    strength: push,
    firedAt: now,
    endsAt: now + flightDurationMs(sim.path),
    end: sim.hit ? 'hit' : sim.self ? 'self' : sim.absorbedAt ? 'planet' : 'lost',
  };
  const other = v.flights[otherSeat(seat)];
  if (other) {
    const path = flyOf(g, otherSeat(seat), other.angle, other.strength).path;
    const at = meetingAt({ ...flight, path: sim.path }, { ...other, path });
    if (at !== null) {
      flight.endsAt = other.endsAt = at;
      flight.end = other.end = 'crash';
    }
  }
  v.flights[seat] = flight;
  v.fuse[seat] = null;
  return true;
}

function hurt(g: G, seat: Seat, damage: number): void {
  g.health[seat] = Math.max(0, g.health[seat] - damage);
  if (g.health[seat] > 0) return;
  g.phase = 'done';
  g.winner = otherSeat(seat);
}

/** A missile's end. A ship struck moves the planets, so a winning shot cannot be fired twice. */
function land(g: G, seat: Seat, flight: GravityFlight): void {
  const v = g.volley;
  v.flights[seat] = null;
  if (flight.end === 'hit' || flight.end === 'self') {
    hurt(g, flight.end === 'hit' ? otherSeat(seat) : seat, gravityHitDamage(flight.endsAt - flight.firedAt));
    v.moving = true;
    v.fuse = [null, null];
  }
  if (!v.moving) v.fuse[seat] = flight.endsAt + wait(g, seat);
}

/** The best of a few throws, for solo's other ship. */
function botFires(g: G, now: number, random: () => number): void {
  for (let left = 5; ; left--) {
    const [angle, strength] = [(random() - 0.5) * 2.4, random()];
    if (left > 0 && !flyOf(g, 1, angle, strength).hit) continue;
    launch(g, 1, angle, strength, now);
    return;
  }
}

/**
 * Everything due by now, in the order it happened. `reroll` changes the planets, once a ship
 * was struck and the sky is clear. Says what changed.
 */
export function settle(g: G, now: number, random: () => number, reroll: () => void): 'nothing' | 'events' | 'board' {
  const v = g.volley;
  let did: 'nothing' | 'events' | 'board' = 'nothing';
  while (g.phase === 'running') {
    if (v.moving && !v.flights[0] && !v.flights[1]) {
      reroll();
      v.moving = false;
      v.fuse = [now + wait(g, 0), now + wait(g, 1)];
      did = 'board';
    }
    const due = volleyDeadline(v);
    if (due > now) break;
    if (did === 'nothing') did = 'events';
    const seat: Seat = v.flights[0]?.endsAt === due || v.fuse[0] === due ? 0 : 1;
    const flight = v.flights[seat];
    if (flight) land(g, seat, flight);
    else if (isBot(g, seat)) botFires(g, now, random);
    else {
      v.fizzles[seat] += 1;
      v.fuse[seat] = due + GRAVITY_SHOT_TIMEOUT_MS;
      hurt(g, seat, GRAVITY_MIN_HIT_DAMAGE);
    }
  }
  return did;
}
