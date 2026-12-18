import {
  PUFF_COUNTDOWN_MS,
  PUFF_MAX_PLAYERS,
  PUFF_MIN_PLAYERS,
  PUFF_ROUND_MS,
  type PlayerId,
  type PuffState,
  type ServerMessage,
} from '../shared/protocol';
import { enoughToStart } from '../shared/players';
import { BALLOONS, GROWTH, buildBalloons, resultOf, totalOf } from '../shared/puffUp';

/**
 * Puff Up's referee. Spec: docs/specs/games/puff-up.md §6–§8
 *
 * It draws the seed and the clock, scores each result itself from the seed —
 * in order, and no bigger than the time since the last one allows — and ends
 * the round when everyone is through or the clock runs out.
 */

export type PuffUp = PuffState & {
  /** When each player's previous result came in, or the start: a balloon cannot grow faster than GROWTH. */
  lastAt: Record<PlayerId, number>;
};

export type Ctx = {
  now(): number;
  nextSeq(): number;
  broadcast(msg: ServerMessage): void;
  load(): Promise<PuffUp | null>;
  save(s: PuffUp): Promise<void>;
  setAlarm(at: number): Promise<void>;
  random(): number;
};

/** Network and frame slack on the growth bound, ms. */
const SLACK_MS = 200;

export function nextDeadline(s: PuffUp): number {
  return s.phase === 'done' ? Infinity : s.endsAt;
}

export function toState(s: PuffUp): PuffState {
  const { lastAt: _lastAt, ...wire } = s;
  return wire;
}

function broadcast(ctx: Ctx, s: PuffUp): void {
  ctx.broadcast({ t: 'puff-up', s: ctx.nextSeq(), d: toState(s) });
}

export async function startPuffUp(ctx: Ctx, roundId: number, connected: PlayerId[], solo = false): Promise<boolean> {
  if (!enoughToStart(connected.length, [PUFF_MIN_PLAYERS, PUFF_MAX_PLAYERS], solo)) return false;
  const startsAt = ctx.now() + PUFF_COUNTDOWN_MS;
  const s: PuffUp = {
    roundId,
    phase: 'playing',
    seed: Math.floor(ctx.random() * 2 ** 31),
    startsAt,
    endsAt: startsAt + PUFF_ROUND_MS,
    results: Object.fromEntries(connected.map((id) => [id, []])),
    lastAt: Object.fromEntries(connected.map((id) => [id, startsAt])),
    solo: solo || connected.length < 2,
    winner: null,
  };
  await ctx.save(s);
  broadcast(ctx, s);
  await ctx.setAlarm(nextDeadline(s));
  return true;
}

export async function onResult(ctx: Ctx, playerId: PlayerId, roundId: number, rawIndex: unknown, rawSize: unknown): Promise<void> {
  const s = await ctx.load();
  const now = ctx.now();
  if (!s || s.roundId !== roundId || s.phase !== 'playing' || now < s.startsAt || now >= s.endsAt) return;
  const mine = s.results[playerId];
  if (!mine || mine.length >= BALLOONS || rawIndex !== mine.length) return;
  if (typeof rawSize !== 'number' || !Number.isFinite(rawSize) || rawSize < 0) return;
  const most = ((now - (s.lastAt[playerId] ?? s.startsAt) + SLACK_MS) * GROWTH) / 1000;
  const balloon = buildBalloons(s.seed)[mine.length];
  if (!balloon) return;
  mine.push(resultOf(balloon, Math.min(rawSize, most)) ?? -1);
  s.lastAt[playerId] = now;
  const allThrough = Object.values(s.results).every((r) => r.length >= BALLOONS);
  if (allThrough) finish(s);
  await ctx.save(s);
  broadcast(ctx, s);
  if (allThrough) await ctx.setAlarm(nextDeadline(s));
}

function finish(s: PuffUp): void {
  let best = -1;
  let winner: PlayerId | null = null;
  for (const [id, r] of Object.entries(s.results)) {
    const n = totalOf(r);
    if (n > best) {
      best = n;
      winner = id;
    } else if (n === best) winner = null;
  }
  s.winner = s.solo ? null : winner;
  s.phase = 'done';
}

export async function tick(ctx: Ctx): Promise<boolean> {
  const s = await ctx.load();
  if (!s || s.phase === 'done' || ctx.now() < s.endsAt) return false;
  finish(s);
  await ctx.save(s);
  broadcast(ctx, s);
  return true;
}
