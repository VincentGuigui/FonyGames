import {
  ORBIT_COUNTDOWN_MS,
  ORBIT_MAX_PLAYERS,
  ORBIT_MIN_PLAYERS,
  ORBIT_ROUND_MS,
  type OrbitState,
  type PlayerId,
  type ServerMessage,
} from '../shared/protocol';
import { enoughToStart } from '../shared/players';
import { COURSES, INFINITE_SEED, MIN_HOP_MS, cleanBall, normaliseOrbitMode } from '../shared/orbitHop';

/**
 * Orbit Hop's referee. Spec: docs/specs/games/orbit-hop.md §6–§8
 *
 * It draws the seed and the start, keeps each player's height — only ever up,
 * never faster than the quickest honest hop — relays each ball for the others
 * to draw, and ends the round on the clock — or, in Infinite, when the host says.
 */

export type OrbitHop = OrbitState;

export type Ctx = {
  now(): number;
  nextSeq(): number;
  broadcast(msg: ServerMessage): void;
  load(): Promise<OrbitHop | null>;
  save(s: OrbitHop): Promise<void>;
  setAlarm(at: number): Promise<void>;
  random(): number;
};

export function nextDeadline(s: OrbitHop): number {
  return s.phase === 'done' || s.endsAt === null ? Infinity : s.endsAt;
}

export function toState(s: OrbitHop): OrbitState {
  return s;
}

function broadcast(ctx: Ctx, s: OrbitHop): void {
  ctx.broadcast({ t: 'orbit-hop', s: ctx.nextSeq(), d: toState(s) });
}

export async function startOrbitHop(ctx: Ctx, roundId: number, connected: PlayerId[], solo = false, rawOptions?: unknown): Promise<boolean> {
  if (!enoughToStart(connected.length, [ORBIT_MIN_PLAYERS, ORBIT_MAX_PLAYERS], solo)) return false;
  const mode = normaliseOrbitMode(rawOptions);
  const startsAt = ctx.now() + ORBIT_COUNTDOWN_MS;
  const s: OrbitHop = {
    roundId,
    mode,
    phase: 'playing',
    seed: mode === 'infinite' ? INFINITE_SEED : Math.floor(ctx.random() * 2 ** 31),
    startsAt,
    endsAt: mode === 'infinite' ? null : startsAt + ORBIT_ROUND_MS,
    heights: Object.fromEntries(connected.map((id) => [id, 0])),
    reachedAt: Object.fromEntries(connected.map((id) => [id, 0])),
    solo: solo || connected.length < 2,
    winner: null,
  };
  await ctx.save(s);
  broadcast(ctx, s);
  await ctx.setAlarm(nextDeadline(s));
  return true;
}

export async function onHeight(ctx: Ctx, playerId: PlayerId, roundId: number, raw: unknown): Promise<void> {
  const s = await ctx.load();
  const now = ctx.now();
  if (!s || s.roundId !== roundId || s.phase !== 'playing' || !(playerId in s.heights) || now >= nextDeadline(s)) return;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return;
  const elapsed = now - s.startsAt;
  const most = Math.min(COURSES[s.mode].length - 1, Math.max(0, Math.floor(elapsed / MIN_HOP_MS)));
  const h = Math.min(Math.max(0, Math.floor(raw)), most);
  if (h <= (s.heights[playerId] ?? 0)) return;
  s.heights[playerId] = h;
  s.reachedAt[playerId] = elapsed;
  await ctx.save(s);
  broadcast(ctx, s);
}

/** Relay a player's ball to the room, so every phone can draw it. Nothing is kept. */
export async function onBall(ctx: Ctx, playerId: PlayerId, roundId: number, raw: unknown): Promise<void> {
  const s = await ctx.load();
  if (!s || s.roundId !== roundId || s.phase !== 'playing' || !(playerId in s.heights)) return;
  const ball = cleanBall(raw, COURSES[s.mode].length);
  if (ball) ctx.broadcast({ t: 'orbit-ball', s: ctx.nextSeq(), d: { roundId, id: playerId, ball } });
}

export async function tick(ctx: Ctx): Promise<boolean> {
  const s = await ctx.load();
  if (!s || s.phase === 'done' || ctx.now() < nextDeadline(s)) return false;
  await finish(ctx, s);
  return true;
}

/** Infinite has no clock: the host ends it, once the countdown is over. */
export async function onEnd(ctx: Ctx, roundId: number): Promise<void> {
  const s = await ctx.load();
  if (!s || s.roundId !== roundId || s.phase === 'done' || s.mode !== 'infinite' || ctx.now() < s.startsAt) return;
  await finish(ctx, s);
}

async function finish(ctx: Ctx, s: OrbitHop): Promise<void> {
  // Highest wins; level, the one who got there first.
  const ranked = Object.keys(s.heights).sort((a, b) => (s.heights[b] ?? 0) - (s.heights[a] ?? 0) || (s.reachedAt[a] ?? 0) - (s.reachedAt[b] ?? 0));
  const [first, second] = ranked;
  const tied = second !== undefined && s.heights[first as string] === s.heights[second] && s.reachedAt[first as string] === s.reachedAt[second];
  s.winner = s.solo || !first || tied ? null : first;
  s.phase = 'done';
  await ctx.save(s);
  broadcast(ctx, s);
}
