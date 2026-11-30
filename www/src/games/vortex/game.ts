import { VORTEX_V0, VORTEX_VMAX } from '../../../../shared/protocol';
import { TAU, angleGap, crossed, hits, twistAt, wrapAngle, type Tunnel } from '../../../../shared/vortex';

/**
 * One phone's pod. Spec: docs/specs/games/vortex.md §2
 *
 * Pure: the room feeds it time, the steering and the rivals it can see, and
 * gets back the pod and what just happened, for sound and flashes.
 */

export type Control = 'steer' | 'drag';

export type Pod = {
  s: number;
  theta: number;
  v: number;
  /** 0–10. */
  flow: number;
  bestFlow: number;
  /** ms since the start until which each boost lasts. */
  ringUntil: number;
  orbUntil: number;
  /** No steering until then: the wobble after a hit. */
  wobbleUntil: number;
  /** A jump in the air: when it began, and the angle it left from. Null on the wall. */
  jump: { at: number; from: number } | null;
  /** When the next jump is allowed. */
  readyAt: number;
  finished: boolean;
};

export type Input = {
  control: Control;
  /** Steer: the angle that is down, or null when the phone is too flat to say. */
  down: number | null;
  /** Drag: radians the finger asked to orbit since the last step. */
  drag: number;
  /** A swipe up since the last step. */
  jump: boolean;
  /** The rivals, as this phone last heard of them. */
  rivals: readonly { s: number; theta: number }[];
  /** The furthest anyone has got. */
  leader: number;
};

export type Events = { ring: number; orb: number; hit: boolean; jumped: boolean; landed: boolean };

export const ORBIT_MAX = (240 * Math.PI) / 180;
/** Steer: how hard the pod is pulled towards the wall that is down, per second. */
export const STEER_GRIP = 7;
export const FLIP_MS = 600;
export const FLIP_COOLDOWN_MS = 3000;
export const RING_BOOST = 4;
export const RING_MS = 1500;
export const ORB_BOOST = 8;
export const ORB_MS = 2000;
export const FLOW_MAX = 10;
export const FLOW_STEP = 0.015;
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
  return { s: 0, theta, v: 0, flow: 0, bestFlow: 0, ringUntil: 0, orbUntil: 0, wobbleUntil: 0, jump: null, readyAt: 0, finished: false };
}

/** Spread round the wall at the start, by place in the room. */
export function startAngle(index: number, count: number): number {
  return count <= 1 ? 0 : wrapAngle((index / count) * TAU);
}

/** How far through a jump the pod is, 0..1, or null on the wall. */
export function jumpProgress(p: Pod, ms: number): number | null {
  return p.jump ? Math.min(1, Math.max(0, (ms - p.jump.at) / FLIP_MS)) : null;
}

/** What speed the pod is heading for. */
export function targetSpeed(p: Pod, ms: number, input: Input): number {
  let v = VORTEX_V0 * (1 + FLOW_STEP * p.flow);
  if (inSlipstream(p, input.rivals)) v *= 1 + SLIP_BONUS;
  const gap = Math.max(0, input.leader - p.s);
  v *= 1 + PULL_MAX * Math.min(1, gap / PULL_FULL_GAP);
  if (ms < p.ringUntil) v += RING_BOOST;
  if (ms < p.orbUntil) v += ORB_BOOST;
  return Math.min(VORTEX_VMAX, v);
}

export function inSlipstream(p: Pod, rivals: Input['rivals']): boolean {
  return rivals.some((r) => r.s - p.s > 0 && r.s - p.s < SLIP_BEHIND && angleGap(r.theta, p.theta) < SLIP_ANGLE);
}

/** `dt` seconds pass; `ms` is the time since the start, after them. */
export function step(t: Tunnel, p: Pod, input: Input, dt: number, ms: number): { pod: Pod; events: Events } {
  const events: Events = { ring: 0, orb: 0, hit: false, jumped: false, landed: false };
  if (p.finished) return { pod: p, events };
  let pod = { ...p };

  if (input.jump && !pod.jump && ms >= pod.readyAt) {
    pod.jump = { at: ms, from: pod.theta };
    pod.readyAt = ms + FLIP_COOLDOWN_MS;
    events.jumped = true;
  }

  const wobbling = ms < pod.wobbleUntil;
  const drift = twistAt(t, pod.s);
  if (pod.jump) {
    if (ms - pod.jump.at >= FLIP_MS) {
      // Drag flips to the far wall; Steer hops and comes down where down is.
      pod.theta = input.control === 'drag' ? wrapAngle(pod.jump.from + Math.PI) : (input.down ?? pod.jump.from);
      pod.jump = null;
      events.landed = true;
    }
  } else if (input.control === 'steer') {
    if (input.down !== null && !wobbling) pod.theta = wrapAngle(pod.theta + wrapAngle(input.down - pod.theta) * Math.min(1, STEER_GRIP * dt));
    pod.theta = wrapAngle(pod.theta + drift * dt);
  } else {
    const turn = wobbling ? 0 : Math.max(-ORBIT_MAX * dt, Math.min(ORBIT_MAX * dt, input.drag));
    pod.theta = wrapAngle(pod.theta + turn + drift * dt);
  }

  const want = targetSpeed(pod, ms, input);
  pod.v += (want - pod.v) * Math.min(1, ACCEL * dt);
  const s1 = pod.s + pod.v * dt;
  const jumpAt = jumpProgress(pod, ms);
  for (const o of crossed(t, pod.s, s1)) {
    if (o.kind === 'orb') {
      if (jumpAt !== null && Math.abs(jumpAt - 0.5) < 0.3) {
        pod.orbUntil = ms + ORB_MS;
        events.orb++;
      }
      continue;
    }
    if (pod.jump || !hits(o, pod.theta, ms)) continue;
    if (o.kind === 'ring') {
      pod.ringUntil = ms + RING_MS;
      pod.flow = Math.min(FLOW_MAX, pod.flow + 1);
      pod.bestFlow = Math.max(pod.bestFlow, pod.flow);
      events.ring++;
    } else if (ms >= pod.wobbleUntil) {
      pod.v *= HIT_KEEP;
      pod.flow = 0;
      pod.wobbleUntil = ms + WOBBLE_MS;
      events.hit = true;
    }
  }
  pod.s = Math.min(t.length, s1);
  if (pod.s >= t.length) pod.finished = true;
  return { pod, events };
}
