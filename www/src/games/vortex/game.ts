import { VORTEX_V0, VORTEX_VMAX } from '../../../../shared/protocol';
import { TAU, angleGap, crossed, hits, twistAt, wrapAngle, type Tunnel } from '../../../../shared/vortex';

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
  /** Rings touched since the last hit, counting towards the speed bonus (capped by `BONUS_RINGS`). */
  streak: number;
  /** Rings touched towards each bonus; a bonus is ready when its count is full, and spending it empties it. */
  jumpCharge: number;
  boostCharge: number;
  /** Until when (ms since the start) a boost lasts. */
  boostUntil: number;
  /** No steering until then: the wobble after a hit. */
  wobbleUntil: number;
  /** A jump through the eye: when it began, and the angle it left from. Null on the wall. */
  jump: { at: number; from: number } | null;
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

export type Events = { ring: number; hit: boolean; jumped: boolean; landed: boolean; boosted: boolean };

export const ORBIT_MAX = (240 * Math.PI) / 180;
/** Mouse: the fastest the pod chases the pointer round its circle, per second. */
export const FOLLOW_MAX = (270 * Math.PI) / 180;
/** Steer: how hard the pod is pulled towards the wall that is down, per second. */
export const STEER_GRIP = 7;
/** A jump flies through the eye for this long, immune to the walls. */
export const JUMP_MS = 3000;
/** How much of it is spent getting to the centre and getting back to the wall. */
export const JUMP_EASE = 0.15;
export const JUMP_RINGS = 15;
export const BOOST_RINGS = 20;
export const BOOST_MS = 3000;
export const BOOST_MULT = 2;
/** Each ring touched is +5 % speed, up to +50 %. */
export const RING_BONUS = 0.05;
export const BONUS_RINGS = 10;
export const HIT_KEEP = 0.6;
export const WOBBLE_MS = 800;
export const SLIP_BEHIND = 40;
export const SLIP_ANGLE = 0.35;
export const SLIP_BONUS = 0.08;
export const PULL_MAX = 0.1;
export const PULL_FULL_GAP = 200;
/** How fast speed closes on what it should be, per second. */
const ACCEL = 1.5;

export function fresh(theta = 0): Pod {
  return { s: 0, theta, v: 0, streak: 0, jumpCharge: 0, boostCharge: 0, boostUntil: 0, wobbleUntil: 0, jump: null, finished: false };
}

/** Spread round the wall at the start, by place in the room. */
export function startAngle(index: number, count: number): number {
  return count <= 1 ? 0 : wrapAngle((index / count) * TAU);
}

export const jumpReady = (p: Pod): boolean => p.jumpCharge >= JUMP_RINGS && !p.jump;
export const boostReady = (p: Pod, ms: number): boolean => p.boostCharge >= BOOST_RINGS && ms >= p.boostUntil;

/** How far through a jump the pod is, 0..1, or null on the wall. */
export function jumpProgress(p: Pod, ms: number): number | null {
  return p.jump ? Math.min(1, Math.max(0, (ms - p.jump.at) / JUMP_MS)) : null;
}

/** How far from the wall to the centre the pod is mid-jump: 0 on the wall, 1 in the eye. */
export function depthOf(progress: number): number {
  if (progress < JUMP_EASE) return progress / JUMP_EASE;
  if (progress > 1 - JUMP_EASE) return (1 - progress) / JUMP_EASE;
  return 1;
}

/** The speed the pod is heading for, as a multiple of the normal one. */
export function targetMultiple(p: Pod, ms: number, input: Input): number {
  let m = ms < p.boostUntil ? BOOST_MULT : 1 + RING_BONUS * Math.min(BONUS_RINGS, p.streak);
  if (inSlipstream(p, input.rivals)) m *= 1 + SLIP_BONUS;
  m *= 1 + PULL_MAX * Math.min(1, Math.max(0, input.leader - p.s) / PULL_FULL_GAP);
  return m;
}

/** How close to top speed the pod is, 0 at 1.5× normal and below, 1 at 2×: what the camera's pull-back and shake follow. */
export function rushOf(v: number): number {
  return Math.max(0, Math.min(1, (v / VORTEX_V0 - 1.5) / 0.5));
}

export function targetSpeed(p: Pod, ms: number, input: Input): number {
  return Math.min(VORTEX_VMAX, VORTEX_V0 * targetMultiple(p, ms, input));
}

export function inSlipstream(p: Pod, rivals: Input['rivals']): boolean {
  return rivals.some((r) => r.s - p.s > 0 && r.s - p.s < SLIP_BEHIND && angleGap(r.theta, p.theta) < SLIP_ANGLE);
}

/** `dt` seconds pass; `ms` is the time since the start, after them. */
export function step(t: Tunnel, p: Pod, input: Input, dt: number, ms: number): { pod: Pod; events: Events } {
  const events: Events = { ring: 0, hit: false, jumped: false, landed: false, boosted: false };
  if (p.finished) return { pod: p, events };
  const pod = { ...p };

  if (input.jump && jumpReady(pod)) {
    pod.jump = { at: ms, from: pod.theta };
    pod.jumpCharge = 0;
    events.jumped = true;
  }
  if (input.boost && boostReady(pod, ms)) {
    pod.boostUntil = ms + BOOST_MS;
    pod.boostCharge = 0;
    events.boosted = true;
  }

  const wobbling = ms < pod.wobbleUntil;
  const drift = twistAt(t, pod.s);
  if (pod.jump) {
    // Out of the wall's reach: steering waits until it comes back down — to the wall that is down, or the one it left.
    if (ms - pod.jump.at >= JUMP_MS) {
      const there = input.control === 'steer' ? input.down : input.control === 'mouse' ? input.aim : null;
      pod.theta = there ?? pod.jump.from;
      pod.jump = null;
      events.landed = true;
    }
  } else if (input.control === 'steer') {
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
      pod.streak++;
      pod.jumpCharge = Math.min(JUMP_RINGS, pod.jumpCharge + 1);
      pod.boostCharge = Math.min(BOOST_RINGS, pod.boostCharge + 1);
      events.ring++;
    } else if (ms >= pod.wobbleUntil) {
      pod.v *= HIT_KEEP;
      pod.streak = 0;
      pod.wobbleUntil = ms + WOBBLE_MS;
      events.hit = true;
    }
  }
  pod.s = Math.min(t.length, s1);
  if (pod.s >= t.length) pod.finished = true;
  return { pod, events };
}
