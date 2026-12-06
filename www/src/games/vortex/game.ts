import { VORTEX_V0, VORTEX_VMAX } from '../../../../shared/protocol';
import { TAU, angleGap, crossed, hits, twistAt, wrapAngle, type Obstacle, type Tunnel } from '../../../../shared/vortex';

/**
 * One phone's pod. Spec: docs/specs/games/vortex.md §2
 *
 * Pure: the room feeds it time, the steering and the rivals it can see, and
 * gets back the pod and what just happened, for sound and flashes.
 */

export type Control = 'steer' | 'drag' | 'mouse';

export type Pod = {
  s: number;
  theta: number;
  v: number;
  /** Rings in the current combo: each ring touched before `comboUntil` adds to it, and it lapses then. */
  streak: number;
  comboUntil: number;
  /** A hit slows the pod until then. */
  slowUntil: number;
  /** Rings touched towards the bonuses: both are ready once it is full, and spending either empties it. */
  charge: number;
  /** Until when (ms since the start) a boost lasts. */
  boostUntil: number;
  /** No steering until then: the wobble after a hit. */
  wobbleUntil: number;
  /** A jump through the eye: when it began. Null on the wall. */
  jump: { at: number } | null;
  finished: boolean;
};

export type Input = {
  control: Control;
  /** Steer: the angle that is down, or null when the phone is too flat to say. */
  down: number | null;
  /** Drag: radians the finger asked to orbit since the last step. */
  drag: number;
  /** Mouse: the angle round the wall the pointer is at, or null before it has moved. */
  aim: number | null;
  /** A double tap since the last step. */
  jump: boolean;
  /** A single tap since the last step. */
  boost: boolean;
  /** The rivals, as this phone last heard of them. */
  rivals: readonly { s: number; theta: number }[];
  /** The furthest anyone has got. */
  leader: number;
};

export type Events = { ring: number; touched: Obstacle[]; hit: boolean; jumped: boolean; landed: boolean; boosted: boolean };

/** Drag: a finger across the whole screen turns the pod this much, and it follows at up to `ORBIT_MAX` a second. */
export const DRAG_GAIN = 4 * Math.PI;
export const ORBIT_MAX = (720 * Math.PI) / 180;
/** Finger movement not yet turned into pod movement is kept, up to this much, so a flick is not lost to the speed limit. */
export const DRAG_BACKLOG = Math.PI;

/** This frame's share of the finger's pending movement, and what is left for the next. */
export function takeDrag(pending: number, dt: number): { use: number; rest: number } {
  const cap = ORBIT_MAX * dt;
  const use = Math.max(-cap, Math.min(cap, pending));
  return { use, rest: Math.max(-DRAG_BACKLOG, Math.min(DRAG_BACKLOG, pending - use)) };
}
/** Mouse: the fastest the pod chases the pointer round its circle, per second. */
export const FOLLOW_MAX = (270 * Math.PI) / 180;
/** Steer: how hard the pod is pulled towards the wall that is down, per second. */
export const STEER_GRIP = 7;
/** A jump flies through the eye for this long, immune to the walls. */
export const JUMP_MS = 3000;
/** How much of it is spent getting to the centre and getting back to the wall. */
export const JUMP_EASE = 0.15;
/** Rings that charge the two bonuses — they share one charge (§2.2). */
export const CHARGE_RINGS = 10;
/** Every speed change is temporary: a boost, a ring combo since its last ring, a hit's slowdown. */
export const EFFECT_MS = 2000;
export const BOOST_MS = EFFECT_MS;
export const BOOST_MULT = 2;
/** Each ring in a combo is +10 % speed, up to +50 %. */
export const RING_BONUS = 0.1;
export const BONUS_RINGS = 5;
export const HIT_KEEP = 0.6;
export const WOBBLE_MS = 800;
export const SLIP_BEHIND = 40;
export const SLIP_ANGLE = 0.35;
export const SLIP_BONUS = 0.08;
export const PULL_MAX = 0.1;
export const PULL_FULL_GAP = 200;
/** How fast speed closes on what it should be, per second. */
const ACCEL = 2.5;

export function fresh(theta = 0): Pod {
  return { s: 0, theta, v: 0, streak: 0, comboUntil: 0, slowUntil: 0, charge: 0, boostUntil: 0, wobbleUntil: 0, jump: null, finished: false };
}

/** Spread round the wall at the start, by place in the room. */
export function startAngle(index: number, count: number): number {
  return count <= 1 ? 0 : wrapAngle((index / count) * TAU);
}

export const charged = (p: Pod): boolean => p.charge >= CHARGE_RINGS;
export const jumpReady = (p: Pod): boolean => charged(p) && !p.jump;
export const boostReady = (p: Pod, ms: number): boolean => charged(p) && ms >= p.boostUntil;

/** How far through a jump the pod is, 0..1, or null on the wall. */
export function jumpProgress(p: Pod, ms: number): number | null {
  return p.jump ? Math.min(1, Math.max(0, (ms - p.jump.at) / JUMP_MS)) : null;
}

/** A bonus icon is hit within this of its centre: at least this many pixels, or this share of the width. */
export const ICON_HIT_PX = 64;
export const ICON_HIT_SHARE = 0.16;

type Spot = { x: number; y: number };

/**
 * Which bonus a touch at (`px`, `py`) on a `w` × `h` canvas means: the icon it is
 * near, if that bonus is ready. Icon spots are fractions of the canvas.
 */
export function iconAt(spots: { boost: Spot; jump: Spot } | null, px: number, py: number, w: number, h: number, boostOk: boolean, jumpOk: boolean): 'boost' | 'jump' | null {
  if (!spots) return null;
  const reach = Math.max(ICON_HIT_PX, w * ICON_HIT_SHARE);
  const boost = Math.hypot(px - spots.boost.x * w, py - spots.boost.y * h);
  const jump = Math.hypot(px - spots.jump.x * w, py - spots.jump.y * h);
  if (boost <= reach && boost <= jump && boostOk) return 'boost';
  if (jump <= reach && jumpOk) return 'jump';
  return null;
}

/** How far from the wall to the centre the pod is mid-jump: 0 on the wall, 1 in the eye. */
export function depthOf(progress: number): number {
  if (progress < JUMP_EASE) return progress / JUMP_EASE;
  if (progress > 1 - JUMP_EASE) return (1 - progress) / JUMP_EASE;
  return 1;
}

/** The speed the pod is heading for, as a multiple of the normal one. */
export function targetMultiple(p: Pod, ms: number, input: Input): number {
  const combo = ms < p.comboUntil ? Math.min(BONUS_RINGS, p.streak) : 0;
  let m = ms < p.boostUntil ? BOOST_MULT : ms < p.slowUntil ? HIT_KEEP : 1 + RING_BONUS * combo;
  if (inSlipstream(p, input.rivals)) m *= 1 + SLIP_BONUS;
  m *= 1 + PULL_MAX * Math.min(1, Math.max(0, input.leader - p.s) / PULL_FULL_GAP);
  return m;
}

/** The speed the game shows, in km/h: twice the real figure, so normal speed reads 288. */
export const shownKmh = (v: number): number => Math.round(v * 3.6 * 2);

/** How far above normal speed the pod is, 0 at 1× and below, 1 at 2×: what the camera's pull-back and shake follow. */
export function rushOf(v: number): number {
  return Math.max(0, Math.min(1, v / VORTEX_V0 - 1));
}

export function targetSpeed(p: Pod, ms: number, input: Input): number {
  return Math.min(VORTEX_VMAX, VORTEX_V0 * targetMultiple(p, ms, input));
}

export function inSlipstream(p: Pod, rivals: Input['rivals']): boolean {
  return rivals.some((r) => r.s - p.s > 0 && r.s - p.s < SLIP_BEHIND && angleGap(r.theta, p.theta) < SLIP_ANGLE);
}

/** `dt` seconds pass; `ms` is the time since the start, after them. */
export function step(t: Tunnel, p: Pod, input: Input, dt: number, ms: number): { pod: Pod; events: Events } {
  const events: Events = { ring: 0, touched: [], hit: false, jumped: false, landed: false, boosted: false };
  if (p.finished) return { pod: p, events };
  const pod = { ...p };

  if (input.jump && jumpReady(pod)) {
    pod.jump = { at: ms };
    pod.charge = 0;
    events.jumped = true;
  }
  if (input.boost && boostReady(pod, ms)) {
    pod.boostUntil = ms + BOOST_MS;
    pod.charge = 0;
    events.boosted = true;
  }

  const wobbling = ms < pod.wobbleUntil;
  const drift = twistAt(t, pod.s);
  // In the eye the pod is out of the walls' reach but still turns with the controls,
  // so it lands wherever they have taken it.
  if (pod.jump && ms - pod.jump.at >= JUMP_MS) {
    pod.jump = null;
    events.landed = true;
  }
  if (input.control === 'steer') {
    if (input.down !== null && !wobbling) pod.theta = wrapAngle(pod.theta + wrapAngle(input.down - pod.theta) * Math.min(1, STEER_GRIP * dt));
    pod.theta = wrapAngle(pod.theta + drift * dt);
  } else if (input.control === 'mouse') {
    // It stays on its circle and chases the pointer's angle, no faster than it can turn.
    const gap = input.aim === null || wobbling ? 0 : wrapAngle(input.aim - pod.theta);
    pod.theta = wrapAngle(pod.theta + Math.max(-FOLLOW_MAX * dt, Math.min(FOLLOW_MAX * dt, gap)) + drift * dt);
  } else {
    const turn = wobbling ? 0 : Math.max(-ORBIT_MAX * dt, Math.min(ORBIT_MAX * dt, input.drag));
    pod.theta = wrapAngle(pod.theta + turn + drift * dt);
  }

  const want = targetSpeed(pod, ms, input);
  pod.v += (want - pod.v) * Math.min(1, ACCEL * dt);
  const s1 = pod.s + pod.v * dt;
  for (const o of crossed(t, pod.s, s1)) {
    if (pod.jump || !hits(o, pod.theta, ms)) continue;
    if (o.kind === 'ring') {
      // A ring before the combo lapses adds to it and holds it longer; after, it starts a new one.
      pod.streak = ms < pod.comboUntil ? pod.streak + 1 : 1;
      pod.comboUntil = ms + EFFECT_MS;
      pod.charge = Math.min(CHARGE_RINGS, pod.charge + 1);
      events.ring++;
      events.touched.push(o);
    } else if (ms >= pod.wobbleUntil) {
      pod.v *= HIT_KEEP;
      pod.wobbleUntil = ms + WOBBLE_MS;
      pod.slowUntil = ms + EFFECT_MS;
      pod.streak = 0;
      pod.comboUntil = 0;
      events.hit = true;
    }
  }
  pod.s = Math.min(t.length, s1);
  if (pod.s >= t.length) pod.finished = true;
  return { pod, events };
}
