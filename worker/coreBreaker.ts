import {
  CORE_COUNTDOWN_MS,
  CORE_MAX_PLAYERS,
  CORE_MIN_PLAYERS,
  CORE_ROUND_MS,
  type CoreState,
  type PlayerId,
  type ServerMessage,
} from '../shared/protocol';
import { enoughToStart } from '../shared/players';
import {
  BALL_LIFE_MS,
  BONUSES,
  CORE_HITS,
  LONG_FOR_MS,
  LONG_LIFE_MS,
  QUOTA,
  QUOTA_LIFE_MS,
  RAPID_FOR_MS,
  RAPID_GAP_MS,
  RINGS,
  SHOT_GAP_MS,
  breakableLeft,
  bricksIn,
  buildArena,
  inFlightCap,
  normaliseCoreMode,
  isBroken,
} from '../shared/coreBreaker';

/**
 * Core Breaker's referee. Spec: docs/specs/games/core-breaker.md §6–§8
 *
 * It owns the bricks (first report wins), the core's hits, the bonuses and the
 * clock; it relays every shot so each phone can draw it. The balls themselves
 * are each phone's own.
 */

/** The referee's own book: when each player's balls were fired, to check a core hit could come from one. */
export type CoreBreaker = CoreState & { flights: Record<PlayerId, { at: number; life: number }[]>; lastShot: Record<PlayerId, number> };

export type Ctx = {
  now(): number;
  nextSeq(): number;
  broadcast(msg: ServerMessage): void;
  load(): Promise<CoreBreaker | null>;
  save(s: CoreBreaker): Promise<void>;
  setAlarm(at: number): Promise<void>;
  random(): number;
};

/** Time the phones are allowed to be off from the referee's clock. */
const SLACK_MS = 400;

export function nextDeadline(s: CoreBreaker): number {
  return s.phase === 'done' ? Infinity : s.endsAt;
}

export function toState(s: CoreBreaker): CoreState {
  const { flights: _f, lastShot: _l, ...state } = s;
  return state;
}

function broadcast(ctx: Ctx, s: CoreBreaker): void {
  ctx.broadcast({ t: 'core-breaker', s: ctx.nextSeq(), d: toState(s) });
}

const playing = (ctx: Ctx, s: CoreBreaker | null, roundId: number): s is CoreBreaker =>
  !!s && s.roundId === roundId && s.phase === 'playing' && ctx.now() >= s.startsAt && ctx.now() < s.endsAt;

export async function startCoreBreaker(ctx: Ctx, roundId: number, connected: PlayerId[], solo = false, options?: unknown): Promise<boolean> {
  if (!enoughToStart(connected.length, [CORE_MIN_PLAYERS, CORE_MAX_PLAYERS], solo)) return false;
  const startsAt = ctx.now() + CORE_COUNTDOWN_MS;
  const each = <T>(v: () => T): Record<PlayerId, T> => Object.fromEntries(connected.map((id) => [id, v()]));
  const mode = normaliseCoreMode(options);
  const s: CoreBreaker = {
    roundId,
    mode,
    phase: 'playing',
    seed: Math.floor(ctx.random() * 2 ** 31),
    startsAt,
    endsAt: startsAt + CORE_ROUND_MS,
    seats: [...connected],
    broken: Array.from({ length: RINGS }, () => 0),
    hits: each(() => 0),
    left: each(() => (mode === 'quota' ? QUOTA : 0)),
    bonus: each(() => ({ triple: false, fire: false, longUntil: 0, rapidUntil: 0 })),
    draw: null,
    solo: solo || connected.length < 2,
    winner: null,
    brokeAt: null,
    flights: each(() => []),
    lastShot: each(() => 0),
  };
  await ctx.save(s);
  broadcast(ctx, s);
  await ctx.setAlarm(nextDeadline(s));
  return true;
}

export async function onShot(ctx: Ctx, id: PlayerId, roundId: number, aim: unknown): Promise<void> {
  const s = await ctx.load();
  if (!playing(ctx, s, roundId) || typeof aim !== 'number' || !Number.isFinite(aim)) return;
  const bonus = s.bonus[id];
  const flights = s.flights[id];
  if (!bonus || !flights) return;
  const now = ctx.now();
  const rapid = now < bonus.rapidUntil + SLACK_MS;
  const alive = flights.filter((f) => now < f.at + f.life + SLACK_MS);
  // Half the gap: a phone's clock and the network may bunch two honest shots up.
  if (now - (s.lastShot[id] ?? 0) < (rapid ? RAPID_GAP_MS : SHOT_GAP_MS) / 2) return;
  const quota = s.mode === 'quota';
  if (quota && (s.left[id] ?? 0) <= 0) return;
  if (!quota && alive.length >= inFlightCap(rapid, breakableLeft(buildArena(s.seed), s.broken)) + 1) return;
  if (quota) s.left[id] = (s.left[id] ?? 0) - 1;
  const life = quota ? QUOTA_LIFE_MS : now < bonus.longUntil + SLACK_MS ? LONG_LIFE_MS : BALL_LIFE_MS;
  const triple = bonus.triple;
  const fire = bonus.fire;
  bonus.triple = false;
  bonus.fire = false;
  for (let i = 0; i < (triple ? 3 : 1); i++) alive.push({ at: now, life });
  s.flights[id] = alive;
  s.lastShot[id] = now;
  await ctx.save(s);
  ctx.broadcast({ t: 'core-shot', s: ctx.nextSeq(), d: { roundId, id, aim, at: now - s.startsAt, triple, fire, life } });
  if (triple || fire || quota) broadcast(ctx, s);
}

export async function onBrick(ctx: Ctx, id: PlayerId, roundId: number, ring: unknown, slot: unknown): Promise<void> {
  const s = await ctx.load();
  if (!playing(ctx, s, roundId) || !s.bonus[id]) return;
  if (typeof ring !== 'number' || !Number.isInteger(ring) || ring < 0 || ring >= RINGS) return;
  if (typeof slot !== 'number' || !Number.isInteger(slot) || slot < 0 || slot >= bricksIn(ring)) return;
  const kind = buildArena(s.seed)[ring]?.kinds[slot];
  if (!kind || kind === 'steel' || isBroken(s.broken, ring, slot)) return;
  s.broken[ring] = (s.broken[ring] ?? 0) | (1 << slot);
  if (kind === 'gold') {
    // Balls that never fade have no use for a longer life.
    const pool = s.mode === 'quota' ? BONUSES.filter((b) => b !== 'long') : BONUSES;
    const bonus = pool[Math.min(pool.length - 1, Math.floor(ctx.random() * pool.length))]!;
    const mine = s.bonus[id]!;
    const now = ctx.now();
    if (bonus === 'triple') mine.triple = true;
    else if (bonus === 'fire') mine.fire = true;
    else if (bonus === 'long') mine.longUntil = now + LONG_FOR_MS;
    else mine.rapidUntil = now + RAPID_FOR_MS;
    s.draw = { n: (s.draw?.n ?? 0) + 1, id, bonus };
  }
  await ctx.save(s);
  broadcast(ctx, s);
}

export async function onHit(ctx: Ctx, id: PlayerId, roundId: number): Promise<void> {
  const s = await ctx.load();
  if (!playing(ctx, s, roundId)) return;
  const flights = s.flights[id];
  if (!flights || s.hits[id] === undefined) return;
  const now = ctx.now();
  // A hit spends one of the player's live balls: no ball, no hit.
  const i = flights.findIndex((f) => now < f.at + f.life + SLACK_MS);
  if (i < 0) return;
  flights.splice(0, i + 1);
  s.hits[id] += 1;
  const total = Object.values(s.hits).reduce((a, b) => a + b, 0);
  if (total >= CORE_HITS) {
    s.brokeAt = now;
    s.winner = s.solo ? null : id;
    s.phase = 'done';
  }
  await ctx.save(s);
  broadcast(ctx, s);
  if (s.phase === 'done') await ctx.setAlarm(nextDeadline(s));
}

export async function tick(ctx: Ctx): Promise<boolean> {
  const s = await ctx.load();
  if (!s || s.phase === 'done' || ctx.now() < s.endsAt) return false;
  let best = -1;
  let winner: PlayerId | null = null;
  for (const [id, n] of Object.entries(s.hits)) {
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
