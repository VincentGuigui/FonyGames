import {
  POPCORN_COUNTDOWN_MS,
  POPCORN_GRACE_MS,
  POPCORN_MAX_PLAYERS,
  POPCORN_MIN_PLAYERS,
  type PlayerId,
  type PopcornState,
  type ServerMessage,
} from '../shared/protocol';
import { enoughToStart } from '../shared/players';
import { buildPan, poppedBy, roundLength } from '../shared/popcorn';

/**
 * Popcorn's referee. Spec: docs/specs/games/popcorn.md §6–§8
 *
 * It draws the seed and the start, keeps each player's count — clamped to what
 * had popped by then, never going down — and ends the round once the last
 * popcorn is gone.
 */

export type Popcorn = PopcornState;

export type Ctx = {
  now(): number;
  nextSeq(): number;
  broadcast(msg: ServerMessage): void;
  load(): Promise<Popcorn | null>;
  save(s: Popcorn): Promise<void>;
  setAlarm(at: number): Promise<void>;
  random(): number;
};

export function nextDeadline(s: Popcorn): number {
  return s.phase === 'done' ? Infinity : s.endsAt;
}

export function toState(s: Popcorn): PopcornState {
  return s;
}

function broadcast(ctx: Ctx, s: Popcorn): void {
  ctx.broadcast({ t: 'popcorn', s: ctx.nextSeq(), d: toState(s) });
}

export async function startPopcorn(ctx: Ctx, roundId: number, connected: PlayerId[], solo = false): Promise<boolean> {
  if (!enoughToStart(connected.length, [POPCORN_MIN_PLAYERS, POPCORN_MAX_PLAYERS], solo)) return false;
  const seed = Math.floor(ctx.random() * 2 ** 31);
  const startsAt = ctx.now() + POPCORN_COUNTDOWN_MS;
  const s: Popcorn = {
    roundId,
    phase: 'playing',
    seed,
    startsAt,
    endsAt: startsAt + roundLength(buildPan(seed)) + POPCORN_GRACE_MS,
    counts: Object.fromEntries(connected.map((id) => [id, 0])),
    solo: solo || connected.length < 2,
    winner: null,
  };
  await ctx.save(s);
  broadcast(ctx, s);
  await ctx.setAlarm(nextDeadline(s));
  return true;
}

export async function onCount(ctx: Ctx, playerId: PlayerId, roundId: number, raw: unknown): Promise<void> {
  const s = await ctx.load();
  if (!s || s.roundId !== roundId || s.phase !== 'playing' || !(playerId in s.counts)) return;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return;
  const most = poppedBy(buildPan(s.seed), ctx.now() - s.startsAt);
  const n = Math.min(Math.max(0, Math.floor(raw)), most);
  if (n <= (s.counts[playerId] ?? 0)) return;
  s.counts[playerId] = n;
  await ctx.save(s);
  broadcast(ctx, s);
}

export async function tick(ctx: Ctx): Promise<boolean> {
  const s = await ctx.load();
  if (!s || s.phase === 'done' || ctx.now() < s.endsAt) return false;
  let best = -1;
  let winner: PlayerId | null = null;
  for (const [id, n] of Object.entries(s.counts)) {
    if (n > best) {
      best = n;
      winner = id;
    } else if (n === best) winner = null;
  }
  s.winner = s.solo ? null : winner;
  s.phase = 'done';
  await ctx.save(s);
  broadcast(ctx, s);
  return true;
}
