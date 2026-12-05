import {
  VORTEX_BROADCAST_MS,
  VORTEX_CAP_MS,
  VORTEX_CLAIM_SLACK_M,
  VORTEX_CLAIM_SPEED,
  VORTEX_COUNTDOWN_MS,
  VORTEX_LENGTH,
  VORTEX_MAX_PLAYERS,
  VORTEX_MIN_PLAYERS,
  type PlayerId,
  type ServerMessage,
  type VortexPod,
  type VortexState,
} from '../shared/protocol';
import { enoughToStart } from '../shared/players';
import { wrapAngle } from '../shared/vortex';

/**
 * Vortex's referee. Spec: docs/specs/games/vortex.md §6, §8
 *
 * Every phone flies its own pod and says where it is; this bounds each claim
 * (nobody covers more than top speed with every bonus allows), owns the clock
 * and decides the placings and the winner.
 */

export type Vortex = VortexState & {
  /** When each pod's last report arrived. */
  reportedAt: Record<PlayerId, number>;
  lastBroadcastAt: number;
};

export type Ctx = {
  now(): number;
  nextSeq(): number;
  broadcast(msg: ServerMessage): void;
  load(): Promise<Vortex | null>;
  save(s: Vortex): Promise<void>;
  setAlarm(at: number): Promise<void>;
  random(): number;
};

/** The next phase change: the lights, then the cap. */
export function nextDeadline(s: Vortex): number {
  if (s.phase === 'done') return Infinity;
  return s.phase === 'countdown' ? s.startsAt : s.endsAt;
}

export function toState(s: Vortex): VortexState {
  return {
    roundId: s.roundId,
    phase: s.phase,
    seed: s.seed,
    length: s.length,
    startsAt: s.startsAt,
    endsAt: s.endsAt,
    pods: s.pods,
    order: s.order,
    solo: s.solo,
    winner: s.winner,
  };
}

function broadcast(ctx: Ctx, s: Vortex): void {
  s.lastBroadcastAt = ctx.now();
  ctx.broadcast({ t: 'vortex', s: ctx.nextSeq(), d: toState(s) });
}

export async function startVortex(ctx: Ctx, roundId: number, connected: PlayerId[], solo = false): Promise<boolean> {
  if (!enoughToStart(connected.length, [VORTEX_MIN_PLAYERS, VORTEX_MAX_PLAYERS], solo)) return false;
  const now = ctx.now();
  const pods: Record<PlayerId, VortexPod> = {};
  const reportedAt: Record<PlayerId, number> = {};
  connected.forEach((id, i) => {
    pods[id] = { s: 0, theta: connected.length <= 1 ? 0 : wrapAngle((i / connected.length) * Math.PI * 2), v: 0, flip: false, finishedMs: null, left: false };
    reportedAt[id] = now + VORTEX_COUNTDOWN_MS;
  });
  const s: Vortex = {
    roundId,
    phase: 'countdown',
    seed: Math.floor(ctx.random() * 0xffffffff) >>> 0,
    length: VORTEX_LENGTH,
    startsAt: now + VORTEX_COUNTDOWN_MS,
    endsAt: now + VORTEX_COUNTDOWN_MS + VORTEX_CAP_MS,
    pods,
    order: [],
    solo: solo || connected.length <= 1,
    winner: null,
    reportedAt,
    lastBroadcastAt: 0,
  };
  await ctx.save(s);
  broadcast(ctx, s);
  await ctx.setAlarm(nextDeadline(s));
  return true;
}

/** The furthest a pod can honestly be, given where it was and how long ago. */
export function reach(from: number, sinceMs: number): number {
  return from + (VORTEX_CLAIM_SPEED * Math.max(0, sinceMs)) / 1000 + VORTEX_CLAIM_SLACK_M;
}

function racing(s: Vortex): [PlayerId, VortexPod][] {
  return Object.entries(s.pods).filter(([, p]) => p.finishedMs === null && !p.left);
}

export async function onPos(ctx: Ctx, playerId: PlayerId, roundId: number, rawS: unknown, rawTheta: unknown, rawV: unknown, rawFlip: unknown): Promise<void> {
  const s = await ctx.load();
  if (!s || s.roundId !== roundId || s.phase !== 'running') return;
  const pod = s.pods[playerId];
  if (!pod || pod.finishedMs !== null || pod.left) return;
  if (typeof rawS !== 'number' || !Number.isFinite(rawS)) return;
  const now = ctx.now();
  const since = now - Math.max(s.startsAt, s.reportedAt[playerId] ?? s.startsAt);
  // Never backwards, never further than top speed allows, never past the core
  // without saying so (`onFinish`).
  pod.s = Math.max(pod.s, Math.min(rawS, reach(pod.s, since), s.length - 0.01));
  if (typeof rawTheta === 'number' && Number.isFinite(rawTheta)) pod.theta = wrapAngle(rawTheta);
  if (typeof rawV === 'number' && Number.isFinite(rawV)) pod.v = Math.max(0, Math.min(VORTEX_CLAIM_SPEED, rawV));
  pod.flip = rawFlip === true;
  s.reportedAt[playerId] = now;
  if (now - s.lastBroadcastAt >= VORTEX_BROADCAST_MS) broadcast(ctx, s);
  await ctx.save(s);
}

export async function onFinish(ctx: Ctx, playerId: PlayerId, roundId: number): Promise<void> {
  const s = await ctx.load();
  if (!s || s.roundId !== roundId || s.phase !== 'running') return;
  const pod = s.pods[playerId];
  if (!pod || pod.finishedMs !== null || pod.left) return;
  const now = ctx.now();
  if (reach(pod.s, now - Math.max(s.startsAt, s.reportedAt[playerId] ?? s.startsAt)) < s.length) return;
  pod.s = s.length;
  pod.finishedMs = now - s.startsAt;
  s.order.push(playerId);
  if (s.winner === null && !s.solo) s.winner = playerId;
  if (racing(s).length === 0) {
    await finish(ctx, s);
    return;
  }
  broadcast(ctx, s);
  await ctx.save(s);
}

export async function tick(ctx: Ctx): Promise<boolean> {
  const s = await ctx.load();
  if (!s || s.phase === 'done') return false;
  const now = ctx.now();
  if (s.phase === 'countdown') {
    if (now < s.startsAt) return false;
    s.phase = 'running';
    broadcast(ctx, s);
    await ctx.save(s);
    await ctx.setAlarm(nextDeadline(s));
    return false;
  }
  if (now < s.endsAt) return false;
  await finish(ctx, s);
  return true;
}

export async function onPlayerGone(ctx: Ctx, playerId: PlayerId): Promise<void> {
  const s = await ctx.load();
  if (!s || s.phase === 'done') return;
  const pod = s.pods[playerId];
  if (!pod || pod.left) return;
  pod.left = true;
  const alive = racing(s);
  if (s.phase === 'running' && alive.length === 0) {
    await finish(ctx, s);
    return;
  }
  broadcast(ctx, s);
  await ctx.save(s);
}

async function finish(ctx: Ctx, s: Vortex): Promise<void> {
  const rest = Object.entries(s.pods)
    .filter(([id]) => !s.order.includes(id))
    .sort(([a, pa], [b, pb]) => (a === s.winner ? -1 : b === s.winner ? 1 : pb.s - pa.s))
    .map(([id]) => id);
  s.order = [...s.order, ...rest];
  s.phase = 'done';
  if (s.solo) s.winner = null;
  else if (s.winner === null) s.winner = s.order[0] ?? null;
  broadcast(ctx, s);
  await ctx.save(s);
}
