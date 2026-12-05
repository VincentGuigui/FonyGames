import {
  VORTEX_BROADCAST_MS,
  VORTEX_CAP_MS,
  VORTEX_CLAIM_SLACK_M,
  VORTEX_CLAIM_SPEED,
  VORTEX_COUNTDOWN_MS,
  VORTEX_MAX_PLAYERS,
  VORTEX_MIN_PLAYERS,
  collapseAt,
  type PlayerId,
  type ServerMessage,
  type VortexMode,
  type VortexPod,
  type VortexState,
} from '../shared/protocol';
import { enoughToStart } from '../shared/players';
import { lengthFor, normaliseVortexMode, wrapAngle } from '../shared/vortex';

/**
 * Vortex's referee. Spec: docs/specs/games/vortex.md §6, §8
 *
 * Every phone flies its own pod and says where it is; this bounds each claim
 * (nobody covers more than top speed with every bonus allows), owns the clock
 * and the collapse, and decides the placings and the winner.
 */

/** Silent this long, a pod is taken to be where it last said. */
export const QUIET_MS = 2000;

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

/** The collapse is checked every second while it runs; otherwise the next phase change. */
export function nextDeadline(s: Vortex, now = 0): number {
  if (s.phase === 'done') return Infinity;
  if (s.phase === 'countdown') return s.startsAt;
  return s.mode === 'collapse' ? Math.min(s.endsAt, Math.max(now, s.startsAt) + 1000) : s.endsAt;
}

export function toState(s: Vortex): VortexState {
  return {
    roundId: s.roundId,
    phase: s.phase,
    seed: s.seed,
    mode: s.mode,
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

export async function startVortex(ctx: Ctx, roundId: number, connected: PlayerId[], rawOptions: unknown, solo = false): Promise<boolean> {
  if (!enoughToStart(connected.length, [VORTEX_MIN_PLAYERS, VORTEX_MAX_PLAYERS], solo)) return false;
  const mode: VortexMode = normaliseVortexMode(rawOptions);
  const now = ctx.now();
  const pods: Record<PlayerId, VortexPod> = {};
  const reportedAt: Record<PlayerId, number> = {};
  connected.forEach((id, i) => {
    pods[id] = { s: 0, theta: connected.length <= 1 ? 0 : wrapAngle((i / connected.length) * Math.PI * 2), v: 0, flip: false, finishedMs: null, out: false, left: false };
    reportedAt[id] = now + VORTEX_COUNTDOWN_MS;
  });
  const s: Vortex = {
    roundId,
    phase: 'countdown',
    seed: Math.floor(ctx.random() * 0xffffffff) >>> 0,
    mode,
    length: lengthFor(mode),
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
  await ctx.setAlarm(nextDeadline(s, now));
  return true;
}

/** The furthest a pod can honestly be, given where it was and how long ago. */
export function reach(from: number, sinceMs: number): number {
  return from + (VORTEX_CLAIM_SPEED * Math.max(0, sinceMs)) / 1000 + VORTEX_CLAIM_SLACK_M;
}

function racing(s: Vortex): [PlayerId, VortexPod][] {
  return Object.entries(s.pods).filter(([, p]) => p.finishedMs === null && !p.out && !p.left);
}

export async function onPos(ctx: Ctx, playerId: PlayerId, roundId: number, rawS: unknown, rawTheta: unknown, rawV: unknown, rawFlip: unknown): Promise<void> {
  const s = await ctx.load();
  if (!s || s.roundId !== roundId || s.phase !== 'running') return;
  const pod = s.pods[playerId];
  if (!pod || pod.finishedMs !== null || pod.out || pod.left) return;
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
  if (s.mode === 'collapse' && pod.s < collapseAt(now - s.startsAt - 500)) {
    await knockOut(ctx, s, playerId);
    return;
  }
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
  // A collapse ends on the first pod through the line; a race when everyone is home.
  if (s.mode === 'collapse' || racing(s).length === 0) {
    await finish(ctx, s);
    return;
  }
  broadcast(ctx, s);
  await ctx.save(s);
}

async function knockOut(ctx: Ctx, s: Vortex, playerId: PlayerId): Promise<void> {
  const pod = s.pods[playerId];
  if (!pod || pod.out) return;
  pod.out = true;
  const alive = racing(s);
  if (alive.length === 0 || (!s.solo && alive.length === 1)) {
    if (!s.solo && alive.length === 1) s.winner = (alive[0] as [PlayerId, VortexPod])[0];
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
    await ctx.setAlarm(nextDeadline(s, now));
    return false;
  }
  if (now >= s.endsAt) {
    await finish(ctx, s);
    return true;
  }
  if (s.mode === 'collapse') {
    // A pod that has gone quiet is not flying: it stays where it last said, and the wall takes it there.
    const wall = collapseAt(now - s.startsAt - 500);
    for (const [id, pod] of racing(s)) {
      if (now - (s.reportedAt[id] ?? s.startsAt) > QUIET_MS && pod.s < wall) {
        await knockOut(ctx, s, id);
        if ((s.phase as VortexState['phase']) === 'done') return true;
      }
    }
    await ctx.save(s);
    await ctx.setAlarm(nextDeadline(s, now));
  }
  return false;
}

export async function onPlayerGone(ctx: Ctx, playerId: PlayerId): Promise<void> {
  const s = await ctx.load();
  if (!s || s.phase === 'done') return;
  const pod = s.pods[playerId];
  if (!pod || pod.left) return;
  pod.left = true;
  const alive = racing(s);
  if (s.phase === 'running' && (alive.length === 0 || (s.mode === 'collapse' && !s.solo && alive.length === 1))) {
    if (s.mode === 'collapse' && alive.length === 1) s.winner = (alive[0] as [PlayerId, VortexPod])[0];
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
