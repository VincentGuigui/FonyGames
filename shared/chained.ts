/**
 * Chained Coop's world: the map drawn from a seed, and the one physics step that
 * the referee and every phone run alike.
 * Spec: docs/specs/games/chained-coop.md §2
 *
 * Lengths are in cells, y goes up, and a body's (x, y) is the middle of its feet.
 */

export const HZ = 60;
export const DT = 1 / HZ;

export const GRAVITY = 40;
export const RUN = 6;
/** 3 cells up. */
export const JUMP = 15.5;
/** 7 cells up. */
export const SPRING = 23.7;
/** What a unit of weight holds on the ground: a little more than what it pulls hanging. */
export const GRIP = GRAVITY * 1.1;
const AIR = 24;
/** The cable between two neighbours: slack, then elastic for 25 %, then a wall. */
export const CABLE = 3;
export const CABLE_MAX = CABLE * 1.25;
/** The most a falling player's speed counts for when the cable tightens. */
const JERK = 4;
const REEL = 3.2;
const SHORTEST = 1;

export const WIDE = 0.8;
export const TALL = 0.9;
export const COINS_A_WEIGHT = 10;
export const SPIKE_SHARE = 0.25;
export const BOOM_SHARE = 0.5;
export const FALL_SHARE = 0.25;
export const MAGNET_REACH = 5;
export const BONUS_TICKS = 30 * HZ;
const HURT_TICKS = HZ;
/** Everybody under this is everybody lost: no platform is lower than 1. */
const ABYSS = -5;

export const BONUSES = ['strength', 'balloon', 'magnet', 'elastic', 'jetpack'] as const;
export type Bonus = (typeof BONUSES)[number];
/** Those that no clock ends: the next bonus does, or the landing. */
export const FOR_GOOD: readonly Bonus[] = ['strength', 'elastic', 'jetpack'];

/** A flight is wider than any screen, so that it always ends somewhere new. */
export const FLIGHT_MIN = 26;
/** Where the feet are in flight, and the bottom of the view: the flyer is 1/5 to 2/5 down the screen. */
export const CRUISE = 9;
export const FLIGHT_FLOOR = CRUISE - 6.4;
const FLY = 13;
/** Between two in flight, more for the big: a cable at its shortest. */
const ROPE = 0.9;
/** How low a balloon goes over a pit. */
const LOWEST = -1.5;

export type Platform = {
  /** Left end and top, at rest. */
  x: number;
  y: number;
  w: number;
  /** How far it travels, there and back in `period` ticks. */
  dx?: number;
  dy?: number;
  period?: number;
  phase?: number;
  /** From the left end. */
  spikes?: readonly [number, number];
  spring?: number;
  /** Wide, still and harmless: where the fallen come back. */
  rest?: boolean;
  /** Above the way, for a stack or a spring. */
  loft?: boolean;
};
export type Spot = { x: number; y: number };
export type Prize = Spot & { bonus: Bonus };
export type Map2 = { platforms: Platform[]; coins: Spot[]; prizes: Prize[]; exit: number };

export type Stick = { x: -1 | 0 | 1; up: boolean; /** For a balloon only. */ down?: boolean };
export const STILL: Stick = { x: 0, up: false };

export type Body = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** The platform stood on, -1 in the air, or -2 - i on the head of body i. */
  on: number;
  /** How much of the cable has been climbed. */
  reel: number;
  coins: number;
  bonus: Bonus | null;
  /** The tick the bonus ends at; 0 for one that does not. */
  until: number;
  /** Until when spikes cost nothing more. */
  hurt: number;
  /** The phone is gone: light, and not waited for. */
  away: boolean;
  /** The platform their jetpack takes everybody to, or -1. */
  to: number;
};
/** In the order they are tied. */
export type Chain = { tick: number; bodies: Body[] };
export type Happening = { what: 'jump' | 'land' | 'spring' | 'spike' | 'rest'; who: number; at: number } | { what: 'lost' };

/* ── The map ─────────────────────────────────────────────────────────────── */

function dice(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const LENGTH = 240;
const LOW = 2;
const HIGH = 8;

type Piece = 'plain' | 'spikes' | 'across' | 'up' | 'slant';
const PIECES: readonly Piece[] = ['plain', 'spikes', 'across', 'plain', 'up', 'spikes', 'slant', 'plain', 'across'];

function shuffled<T>(list: readonly T[], roll: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(roll() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * The way through first — each platform within one empty-handed jump of the last —
 * then what hangs above it, for stacks and springs.
 */
export function mapOf(seed: number): Map2 {
  const roll = dice(seed);
  const tenth = (from: number, to: number): number => Math.round((from + roll() * (to - from)) * 10) / 10;
  const platforms: Platform[] = [{ x: 0, y: 3, w: 10, rest: true }];
  const coins: Spot[] = [];
  const prizes: Prize[] = [];
  const row = (x: number, y: number, n: number): void => {
    for (let i = 0; i < n; i++) coins.push({ x: Math.round((x + i * 0.9) * 10) / 10, y: y + 0.55 });
  };
  row(5, 3, 3);
  let bag: Piece[] = ['plain', 'plain', 'spikes'];
  let gifts: Bonus[] = [];
  const gift = (): Bonus => {
    if (gifts.length === 0) gifts = shuffled(BONUSES, roll);
    const one = gifts.pop()!;
    // Too near the end to land anywhere but there.
    return one === 'jetpack' && x > LENGTH - 60 ? gift() : one;
  };
  let x = 10;
  let y = 3;
  let giftAt = 24;
  let lofts = 0;

  /** A still platform after a gap, its height within a jump of the last. */
  const still = (w: number, more: Partial<Platform> = {}, level?: number): Platform => {
    const gap = tenth(1.6, 2.6);
    let next = level ?? y + Math.round(roll() * 4 - 2);
    next = Math.max(LOW, Math.min(HIGH, next));
    if (roll() < 0.5) for (const [dx, dy] of [[0.25, 0.9], [0.5, 1.3], [0.75, 0.9]] as const) coins.push({ x: Math.round((x + gap * dx) * 10) / 10, y: Math.max(y, next) + dy + 0.6 });
    const p: Platform = { x: Math.round((x + gap) * 10) / 10, y: next, w, ...more };
    platforms.push(p);
    x = p.x + w;
    y = next;
    return p;
  };
  /** Where the fallen come back, sometimes under a loft. */
  const haven = (level?: number): void => {
    const p = still(tenth(6, 8.5), { rest: true }, level);
    if (p.x > giftAt) {
      giftAt += 24;
      if (roll() < 0.4) {
        prizes.push({ x: p.x + p.w / 2, y: p.y + 2.2, bonus: gift() });
        return;
      }
      loft(p, true);
    } else if (roll() < 0.35) loft(p, false);
    else row(p.x + 1.2, p.y, 4 + Math.floor(roll() * 3));
  };
  /** Out of one player's reach: on a friend's head, or off a spring. */
  const loft = (under: Platform, prize: boolean): void => {
    const sprung = lofts++ % 2 === 1;
    const top = under.y + (sprung ? 5 : 3.6);
    const at = under.x + 2.4;
    platforms.push({ x: at, y: top, w: 3.2, loft: true });
    if (sprung) under.spring = 4;
    if (prize) prizes.push({ x: at + 1.6, y: top + 0.6, bonus: gift() });
    else for (const up of [0, 0.9]) row(at + 0.4, top + up, 3);
  };

  while (x < LENGTH) {
    if (bag.length === 0) bag = shuffled(PIECES, roll);
    const piece = bag.shift()!;
    if (piece === 'plain') haven();
    else if (piece === 'spikes') {
      const w = tenth(8, 9.5);
      const from = tenth(3.2, w - 5);
      const p = still(w, { spikes: [from, from + tenth(1, 1.6)] });
      coins.push({ x: Math.round((p.x + from + 0.6) * 10) / 10, y: p.y + 2.4 });
      row(p.x + w - 2.6, p.y, 3);
      haven();
    } else {
      const w = 4.5;
      const dx = piece === 'up' ? 0 : piece === 'slant' ? tenth(3.5, 5) : tenth(4.5, 6.5);
      const rise = piece === 'across' ? 0 : piece === 'up' ? 4 : 3;
      const dy = rise === 0 ? 0 : y + rise > HIGH || (y - rise >= LOW && roll() < 0.4) ? -rise : rise;
      const period = Math.round((Math.max(dx, Math.abs(dy)) * 2 * HZ) / 2.4);
      const at = Math.round((x + 1) * 10) / 10;
      platforms.push({ x: at, y, w, dx, dy, period, phase: Math.floor(roll() * period) });
      row(at + dx / 2 + 1, Math.max(y, y + dy) + 1.6, 3);
      x = at + dx + w - 0.8;
      y += dy;
      haven(y);
    }
  }
  still(13, { rest: true });
  return { platforms, coins, prizes, exit: x - 7.5 };
}

/** Where a platform is at a tick: it slows down at each end. */
export function placeOf(p: Platform, tick: number): Spot {
  if (!p.period) return p;
  const u = ((((tick + (p.phase ?? 0)) % p.period) + p.period) % p.period) / p.period;
  const v = u < 0.5 ? u * 2 : 2 - u * 2;
  const s = v * v * (3 - 2 * v);
  return { x: p.x + (p.dx ?? 0) * s, y: p.y + (p.dy ?? 0) * s };
}

/* ── Weights and sizes ───────────────────────────────────────────────────── */

export const newBody = (x: number, y: number, on = -1): Body => ({ x, y, vx: 0, vy: 0, on, reel: 0, coins: 0, bonus: null, until: 0, hurt: 0, away: false, to: -1 });

const plain = (b: Body): number => (b.away ? 0.3 : 1 + b.coins / COINS_A_WEIGHT);

export function weightOf(bodies: readonly Body[], i: number): number {
  const b = bodies[i]!;
  if (b.away) return 0.3;
  if (b.bonus === 'balloon') return 0.5;
  if (b.bonus === 'strength') return 1 + bodies.reduce((sum, o, j) => (j === i ? sum : sum + plain(o)), 0);
  return plain(b);
}

/** How big one is drawn, up to twice; what one bumps into and how high one jumps never change. */
export function looksOf(bodies: readonly Body[], i: number): number {
  const b = bodies[i]!;
  return Math.min(2, Math.sqrt(Math.max(1, b.bonus === 'balloon' ? plain(b) : weightOf(bodies, i))));
}
export const lose = (coins: number, share: number): number => Math.ceil(coins * share);

/** The whole cable from `i` to the next, stretched. */
const whole = (bodies: readonly Body[], i: number): number => CABLE_MAX * (bodies[i]!.bonus === 'elastic' || bodies[i + 1]!.bonus === 'elastic' ? 2 : 1);
/** The longest it can be now, less what has been climbed. */
export const reach = (bodies: readonly Body[], i: number): number => Math.max(SHORTEST, whole(bodies, i) - bodies[i]!.reel - bodies[i + 1]!.reel);

/* ── The cable ───────────────────────────────────────────────────────────── */

/**
 * The corner a cable bends over: that of the platform one end stands on, when the
 * other hangs below it. Null when it runs straight.
 */
export function bendOf(map: Map2, tick: number, a: Body, b: Body, max = Infinity): Spot | null {
  const top = a.y >= b.y ? a : b;
  const low = top === a ? b : a;
  if (top.on < 0 || low.on !== -1) return null;
  const p = map.platforms[top.on];
  if (!p) return null;
  const at = placeOf(p, tick);
  if (low.y + TALL / 2 >= at.y) return null;
  // Where the straight line goes through the platform's own height.
  const k = (top.y + TALL / 2 - at.y) / (top.y - low.y);
  const cross = top.x + (low.x - top.x) * k;
  if (cross <= at.x || cross >= at.x + p.w) return null;
  const corner = { x: low.x - at.x < at.x + p.w - low.x ? at.x : at.x + p.w, y: at.y };
  const round = Math.hypot(top.x - corner.x, top.y + TALL / 2 - corner.y) + Math.hypot(low.x - corner.x, low.y + TALL / 2 - corner.y);
  // Too far round: it cannot have come that way.
  return round > max * 1.2 ? null : corner;
}

type Link = { i: number; max: number; length: number; ax: number; ay: number; bx: number; by: number; pull: number };

function linkOf(map: Map2, c: Chain, i: number): Link {
  const [a, b] = [c.bodies[i]!, c.bodies[i + 1]!];
  const max = reach(c.bodies, i);
  const corner = bendOf(map, c.tick, a, b, max);
  const mid = TALL / 2;
  const towards = (from: Body, to: Spot, lift: number): [number, number, number] => {
    const [dx, dy] = [to.x - from.x, to.y + lift - (from.y + mid)];
    const d = Math.hypot(dx, dy) || 1e-6;
    return [dx / d, dy / d, d];
  };
  const [ax, ay, da] = towards(a, corner ?? b, corner ? 0 : mid);
  const [bx, by, db] = towards(b, corner ?? a, corner ? 0 : mid);
  return { i, max, length: corner ? da + db : da, ax, ay, bx, by, pull: 0 };
}

/** Whether a body is held up by its cable, and by which neighbour. */
export function heldBy(c: Chain, i: number): number {
  const b = c.bodies[i]!;
  if (b.on !== -1 || b.bonus === 'balloon' || flyerOf(c.bodies) >= 0) return -1;
  let best = -1;
  for (const j of [i - 1, i + 1]) {
    const o = c.bodies[j];
    if (!o || o.y < b.y + 0.6) continue;
    const taut = Math.hypot(o.x - b.x, o.y - b.y) > reach(c.bodies, Math.min(i, j)) * 0.72;
    if (taut && (best < 0 || o.y > c.bodies[best]!.y)) best = j;
  }
  return best;
}

/** The platform a body stands on, itself or through the heads under it; -1 for none. */
function groundOf(c: Chain, i: number): number {
  let b = c.bodies[i]!;
  for (let k = 0; k < c.bodies.length && b.on < -1; k++) b = c.bodies[-2 - b.on]!;
  return Math.max(-1, b.on);
}
/** Only the ground can be pushed off. */
const stands = (c: Chain, i: number): boolean => groundOf(c, i) >= 0;

/** Whether a chain of holders ends on somebody who stands, or floats. */
function anchored(c: Chain, i: number): boolean {
  let at = i;
  for (let k = 0; k < c.bodies.length; k++) {
    at = heldBy(c, at);
    if (at < 0) return false;
    if (stands(c, at) || c.bodies[at]!.bonus === 'balloon') return true;
  }
  return false;
}

/** Whether what hangs off a player at the very edge is more than those standing with them hold. */
function overloaded(c: Chain, weight: readonly number[], i: number): boolean {
  let hold = weight[i]!;
  let load = 0;
  for (const way of [-1, 1]) {
    const next = c.bodies[i + way];
    if (!next) continue;
    const hangs = next.on === -1 && heldBy(c, i + way) === i;
    for (let j = i + way; c.bodies[j] && (c.bodies[j]!.on === -1) === hangs; j += way) {
      if (hangs) load += weight[j]!;
      else hold += weight[j]!;
    }
  }
  return load * GRAVITY > hold * GRIP;
}

/* ── The jetpack ─────────────────────────────────────────────────────────── */

/** Who pulls everybody through the air, or -1. */
export const flyerOf = (bodies: readonly Body[]): number => bodies.findIndex((b) => b.to >= 0);

/** Off to the first still platform far enough; false where there is none. */
export function takeOff(map: Map2, bodies: Body[], who: number): boolean {
  const b = bodies[who]!;
  const to = map.platforms.findIndex((p) => p.rest && p.x >= b.x + FLIGHT_MIN);
  if (to < 0) return false;
  Object.assign(b, { bonus: 'jetpack', until: 0, to });
  return true;
}

/** One tick of flight: weights, sticks, cables and platforms count for nothing. */
function fly(map: Map2, c: Chain, who: number): Happening[] {
  const { bodies } = c;
  const lead = bodies[who]!;
  const { to } = lead;
  const p = map.platforms[to]!;
  const spots = bodies.map((b) => ({ ...b }));
  lineUp(map, spots, to);
  const goal = spots[who]!;
  const landing = lead.x > goal.x - Math.max(5, (CRUISE - p.y) * 1.3);
  const towards = (b: Body, x: number, y: number, most: number): void => {
    const [dx, dy] = [x - b.x, y - b.y];
    const d = Math.hypot(dx, dy);
    const v = Math.min(most, d * 6 + 1.5, d / DT);
    [b.vx, b.vy] = d > 1e-9 ? [(dx / d) * v, (dy / d) * v] : [0, 0];
  };
  if (landing) bodies.forEach((b, i) => towards(b, spots[i]!.x, spots[i]!.y, FLY));
  else {
    lead.vx += Math.min(40 * DT, FLY - lead.vx);
    lead.vy = Math.max(-8, Math.min(10, (CRUISE + 0.5 * Math.sin(c.tick / 22) - lead.y) * 5));
    const split = who > 0 && who < bodies.length - 1 ? 0.45 : 0;
    for (const way of [-1, 1]) {
      let back = 0;
      for (let i = who + way; bodies[i]; i += way) {
        const b = bodies[i]!;
        back += (ROPE * (looksOf(bodies, i) + looksOf(bodies, i - way))) / 2;
        towards(b, lead.x - back, lead.y - way * split + 0.2 * Math.sin(c.tick / 14 - back), 20);
        b.vx += lead.vx;
        b.vy += lead.vy;
      }
    }
  }
  for (const b of bodies) Object.assign(b, { x: b.x + b.vx * DT, y: b.y + b.vy * DT, on: -1, reel: 0 });
  c.tick++;
  if (!landing || bodies.some((b, i) => Math.hypot(b.x - spots[i]!.x, b.y - spots[i]!.y) > 0.1)) return [];
  lineUp(map, bodies, to);
  Object.assign(lead, { bonus: null, to: -1 });
  return [...bodies.map((_, who): Happening => ({ what: 'land', who, at: c.tick })), { what: 'rest', who, at: to }];
}

/* ── One step ────────────────────────────────────────────────────────────── */

/** One tick on, in place. What it returns is for the referee's coins and the phones' sounds. */
export function step(map: Map2, c: Chain, sticks: readonly Stick[]): Happening[] {
  const { bodies } = c;
  const flyer = flyerOf(bodies);
  if (flyer >= 0) return fly(map, c, flyer);
  const out: Happening[] = [];
  const n = bodies.length;
  const was = map.platforms.map((p) => placeOf(p, c.tick));
  const now = map.platforms.map((p) => placeOf(p, c.tick + 1));
  const weight = bodies.map((_, i) => weightOf(bodies, i));
  const links: Link[] = [];
  for (let i = 0; i + 1 < n; i++) links.push(linkOf(map, c, i));
  const under = (b: Body): { vx: number; vy: number } => {
    if (b.on >= 0) return { vx: (now[b.on]!.x - was[b.on]!.x) / DT, vy: (now[b.on]!.y - was[b.on]!.y) / DT };
    const o = bodies[-2 - b.on];
    return o ? { vx: o.vx, vy: o.vy } : { vx: 0, vy: 0 };
  };

  const slips = bodies.map((_, i) => overloaded(c, weight, i));
  const footing = bodies.map((_, i) => stands(c, i));
  const jumped = new Set<number>();
  const drive = new Array<number>(n).fill(0);
  const float = new Array<number>(n).fill(0);
  const carried = new Array<number>(n).fill(0);
  const hover = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    const b = bodies[i]!;
    const s = b.away ? STILL : (sticks[i] ?? STILL);
    if (b.bonus && b.until > 0 && c.tick >= b.until) b.bonus = null;
    if (b.bonus === 'balloon') {
      b.on = -1;
      b.reel = 0;
      for (const j of [i - 1, i + 1]) {
        const o = bodies[j];
        if (o && o.on === -1 && o.bonus !== 'balloon' && o.y < b.y) carried[i] = Math.max(carried[i]!, weight[j]!);
      }
      let floor = -Infinity;
      map.platforms.forEach((p, k) => {
        const at = now[k]!;
        if (b.x > at.x - 0.4 && b.x < at.x + p.w + 0.4 && at.y <= b.y + 0.2 && at.y > floor) floor = at.y;
      });
      hover[i] = s.up ? (b.y < HIGH + 6 ? 4 : 0) : s.down ? Math.max(-5, Math.min(3, (Math.max(floor + 0.05, LOWEST) - b.y) * 6)) : floor === -Infinity ? 0 : Math.max(-2, Math.min(3, (floor + 2.4 - b.y) * 3));
      continue;
    }
    if (b.on !== -1) {
      b.reel = Math.max(0, b.reel - REEL * 2 * DT);
      if (s.up && footing[i]) {
        // Off a head that is itself jumping, only one of the two jumps counts.
        b.vy = Math.min(under(b).vy, 4) + JUMP;
        b.on = -1;
        jumped.add(i);
        out.push({ what: 'jump', who: i, at: c.tick });
      }
    } else {
      const holder = heldBy(c, i);
      if (holder >= 0 && s.up && anchored(c, i)) {
        const ground = groundOf(c, holder);
        const p = map.platforms[ground];
        const at = now[ground];
        const x = p && at ? Math.max(at.x + 0.4, Math.min(at.x + p.w - 0.4, b.x)) : 0;
        // At the platform: onto it, whatever hangs below.
        if (p && at && b.y < at.y && b.y + 1.2 > at.y && Math.abs(b.x - x) < 2) {
          Object.assign(b, { x, y: at.y, vx: 0, vy: 0, on: ground, reel: 0 });
          footing[i] = true;
          out.push({ what: 'jump', who: i, at: c.tick });
        } else {
          const long = whole(bodies, Math.min(i, holder));
          b.reel = Math.min(long - SHORTEST, b.reel + REEL * (long / CABLE_MAX) * DT);
        }
      } else if (!s.up) b.reel = Math.max(0, b.reel - REEL * 0.5 * DT);
      const want = s.x * RUN;
      if (s.x !== 0 || holder < 0) b.vx += Math.max(-AIR * DT, Math.min(AIR * DT, want - b.vx));
    }
    b.vy -= GRAVITY * DT;
  }

  // The cable's stretch, and the jerk of a fall taken by the one who falls.
  for (const l of links) {
    const [a, b] = [bodies[l.i]!, bodies[l.i + 1]!];
    const slack = l.max / 1.25;
    if (l.length <= slack) continue;
    const fast = (o: Body, dx: number, dy: number, other: Body): void => {
      if (o.on !== -1 || jumped.has(bodies.indexOf(o)) || o.y > other.y) return;
      const away = -(o.vx * dx + o.vy * dy);
      if (away > JERK) {
        o.vx += dx * (away - JERK);
        o.vy += dy * (away - JERK);
      }
    };
    fast(a, l.ax, l.ay, b);
    fast(b, l.bx, l.by, a);
    const parting = -(a.vx * l.ax + a.vy * l.ay) - (b.vx * l.bx + b.vy * l.by);
    const force = Math.max(0, GRAVITY * 0.9 * Math.min(1, (l.length - slack) / (l.max - slack)) + parting * 2) * DT;
    const [wa, wb] = [weight[l.i]!, weight[l.i + 1]!];
    a.vx += (l.ax * force) / wa;
    a.vy += (l.ay * force) / wa;
    b.vx += (l.bx * force) / wb;
    b.vy += (l.by * force) / wb;
  }

  // Dragging wears itself out, so that equals stop.
  bodies.forEach((b, i) => {
    if (b.on === -1) return;
    const base = under(b).vx;
    const s = b.away ? 0 : (sticks[i]?.x ?? 0);
    if ((b.vx - base) * s <= 0) b.vx -= (b.vx - base) * 1.6 * DT;
  });

  // Pulls against holds, until they agree.
  for (let round = 0; round < 12; round++) {
    for (const l of links) {
      const [a, b] = [bodies[l.i]!, bodies[l.i + 1]!];
      const [wa, wb] = [1 / weight[l.i]!, 1 / weight[l.i + 1]!];
      const parting = -(a.vx * l.ax + a.vy * l.ay) - (b.vx * l.bx + b.vy * l.by);
      const allowed = l.length > l.max ? -Math.min(6, ((l.length - l.max) * 0.2) / DT) : (l.max - l.length) / DT;
      const pull = Math.max(0, l.pull + (parting - allowed) / (wa + wb));
      const d = pull - l.pull;
      l.pull = pull;
      a.vx += l.ax * d * wa;
      a.vy += l.ay * d * wa;
      b.vx += l.bx * d * wb;
      b.vy += l.by * d * wb;
    }
    for (let i = 0; i < n; i++) {
      const b = bodies[i]!;
      const w = weight[i]!;
      const s = b.away ? STILL : (sticks[i] ?? STILL);
      if (b.bonus === 'balloon') {
        const most = 14 * (w + carried[i]!) * DT;
        const push = Math.max(-most, Math.min(most, drive[i]! + (s.x * RUN * 0.8 - b.vx) * w));
        b.vx += (push - drive[i]!) / w;
        drive[i] = push;
        const strong = GRIP * (w + carried[i]!) * DT;
        const lift = Math.max(-strong, Math.min(strong, float[i]! + (hover[i]! - b.vy) * w));
        b.vy += (lift - float[i]!) / w;
        float[i] = lift;
        continue;
      }
      if (b.on === -1) continue;
      const base = under(b);
      const most = (footing[i] ? GRIP : AIR) * w * DT;
      const push = Math.max(-most, Math.min(most, drive[i]! + (base.vx + s.x * RUN - b.vx) * w));
      b.vx += (push - drive[i]!) / w;
      drive[i] = push;
      if (b.vy < base.vy) b.vy = base.vy;
    }
  }

  // Lowest first, so that whoever stands on a head finds it where it now is.
  const from = bodies.map((b) => ({ x: b.x, y: b.y }));
  const order = bodies.map((_, i) => i).sort((i, j) => from[i]!.y - from[j]!.y || i - j);
  for (const i of order) {
    const b = bodies[i]!;
    const before = from[i]!;
    const stood = b.on;
    const half = WIDE / 2;
    b.x = Math.max(half, b.x + b.vx * DT);
    b.y += b.vy * DT;
    b.on = -1;
    if (b.bonus === 'balloon') continue;
    const fell = b.vy;
    let floor = -Infinity;
    map.platforms.forEach((p, k) => {
      const [p0, p1] = [was[k]!, now[k]!];
      const over = slips[i] ? 0 : half * 0.7;
      if (b.x < p1.x - over || b.x > p1.x + p.w + over) return;
      if (before.y < p0.y - 0.02 || b.y > p1.y + 1e-6 || p1.y <= floor || b.vy > (p1.y - p0.y) / DT + 0.5) return;
      floor = p1.y;
      b.on = k;
    });
    if (b.on === -1) for (let j = 0; j < n; j++) {
      const o = bodies[j]!;
      // A head that hangs in the air is no step: it would keep one from climbing.
      if (j === i || from[j]!.y >= before.y || !stands(c, j)) continue;
      const [h0, h1] = [from[j]!.y + TALL, o.y + TALL];
      if (Math.abs(b.x - o.x) > half * 2 - 0.15) continue;
      if (before.y < h0 - 0.02 || b.y > h1 + 1e-6 || h1 <= floor || b.vy > o.vy + 0.5) continue;
      floor = h1;
      b.on = -2 - j;
    }
    if (b.on === -1) continue;
    b.y = floor;
    b.vy = b.on >= 0 ? (now[b.on]!.y - was[b.on]!.y) / DT : bodies[-2 - b.on]!.vy;
    const p = map.platforms[b.on];
    if (stood === -1) out.push({ what: 'land', who: i, at: c.tick });
    if (!p) continue;
    const across = b.x - now[b.on]!.x;
    if (p.spikes && across > p.spikes[0] - half * 0.6 && across < p.spikes[1] + half * 0.6) {
      b.vy = 12;
      b.vx = across < (p.spikes[0] + p.spikes[1]) / 2 ? -4.5 : 4.5;
      b.on = -1;
      if (c.tick >= b.hurt) out.push({ what: 'spike', who: i, at: c.tick });
      b.hurt = c.tick + HURT_TICKS;
    } else if (p.spring !== undefined && stood === -1 && fell < -2 && Math.abs(across - p.spring) < 0.8) {
      b.vy = SPRING;
      b.on = -1;
      out.push({ what: 'spring', who: i, at: c.tick });
    } else if (p.rest) out.push({ what: 'rest', who: i, at: b.on });
  }
  c.tick++;
  if (n > 0 && bodies.every((b) => b.y < ABYSS)) out.push({ what: 'lost' });
  return out;
}

/** Everybody still there stands past the flag, or floats over it. */
export const arrived = (map: Map2, c: Chain): boolean => {
  const here = c.bodies.filter((b) => !b.away);
  return here.length > 0 && here.every((b) => b.x >= map.exit && (b.on !== -1 || b.bonus === 'balloon'));
};

/** Side by side on a platform, in the order they are tied. */
export function lineUp(map: Map2, bodies: Body[], platform: number): void {
  const p = map.platforms[platform]!;
  const gap = Math.min(1.1, (p.w - 1.5) / Math.max(1, bodies.length));
  bodies.forEach((b, i) => {
    // The first tied leads, on the side of the exit.
    Object.assign(b, { x: p.x + p.w / 2 + ((bodies.length - 1) / 2 - i) * gap, y: p.y, vx: 0, vy: 0, on: platform, reel: 0 });
  });
}

/* ── Coins ───────────────────────────────────────────────────────────────── */

/** Where a coin thrown from (x, y) comes to rest: on what is under it, or the nearest still platform. */
export function coinRest(map: Map2, x: number, y: number): Spot {
  let best: Spot = { x, y };
  let score = Infinity;
  for (const p of map.platforms) {
    if (p.period || p.y > y + 2.5) continue;
    const free: [number, number][] = p.spikes ? [[0.4, p.spikes[0] - 0.5], [p.spikes[1] + 0.5, p.w - 0.4]] : [[0.4, p.w - 0.4]];
    for (const [a, b] of free) {
      const to = Math.max(p.x + a, Math.min(p.x + b, x));
      const d = Math.abs(to - x) * 3 + Math.max(0, y - p.y);
      if (d < score) [score, best] = [d, { x: Math.round(to * 100) / 100, y: p.y + 0.55 }];
    }
  }
  return best;
}

/* ── Is there a way through? ─────────────────────────────────────────────── */

const MOVES: readonly [x: -1 | 0 | 1, up: boolean, hold: number][] = [[1, true, 90], [1, false, 10], [1, true, 22], [0, false, 15], [-1, false, 10], [1, true, 12]];

/**
 * A lone player with nothing, tried over the real physics: the ticks they take to
 * the exit, or null when no way was found.
 */
export function wayThrough(map: Map2, tries = 6000): number | null {
  const start = newBody(2, map.platforms[0]!.y, 0);
  const open: Chain[] = [{ tick: 0, bodies: [start] }];
  const seen = new Set<string>();
  const worth = (c: Chain): number => c.bodies[0]!.x - c.tick * 0.02;
  for (let i = 0; i < tries && open.length > 0; i++) {
    let k = open.length - 1;
    for (let j = 0; j < open.length; j++) if (worth(open[j]!) > worth(open[k]!)) k = j;
    const [at] = open.splice(k, 1) as [Chain];
    for (const [x, up, hold] of MOVES) {
      const c: Chain = { tick: at.tick, bodies: [{ ...at.bodies[0]! }] };
      const b = c.bodies[0]!;
      let bad = false;
      for (let t = 0; t < 120; t++) {
        const held = t < hold;
        const air = b.on === -1;
        if (step(map, c, [{ x: held ? x : 0, up: up && t === 0 }]).some((e) => e.what === 'spike' || e.what === 'lost')) bad = true;
        if (bad || (b.on !== -1 && (up ? air && t > 0 : !held))) break;
      }
      if (bad || b.on === -1) continue;
      if (arrived(map, c)) return c.tick;
      const key = `${b.on}:${Math.round(b.x * 2)}:${Math.floor(c.tick / 20)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      open.push(c);
    }
  }
  return null;
}
