import {
  ORBIT_COUNTDOWN_MS,
  ORBIT_MAX_PLAYERS,
  ORBIT_MIN_PLAYERS,
  ORBIT_ROUND_MS,
  ORBIT_SYNC_MS,
  type OrbitState,
  type PlayerId,
  type ServerMessage,
} from '../shared/protocol';
import { enoughToStart } from '../shared/players';
import { COURSES, INFINITE_SEED, MILESTONE, MIN_HOP_MS, PORTAL_HOPS, cleanBall, normaliseOrbitMode, planetOf } from '../shared/orbitHop';

/**
 * Orbit Hop's referee. Spec: docs/specs/games/orbit-hop.md §6–§8
 *
 * It draws the seed and the start, keeps each player's height — only ever up,
 * never faster than the quickest honest hop — relays each ball for the others
 * to draw, and ends the round on the clock. Infinite has none: each player
 * leaves when they like, and the room goes when the last one has.
 * In Infinite it also syncs with Boards every `ORBIT_SYNC_MS`: its players'
 * places and the milestones they crossed go out, the other rooms' crowd and the
 * milestone tally come back and are relayed (§3.1).
 */

export type OrbitHop = OrbitState & {
  /** Infinite: each player's planet now, as their last ball said. */
  places?: Record<PlayerId, number>;
  /** Infinite: milestones crossed since the last sync, one entry per player per level. */
  reached?: number[];
  /** Infinite: when the next sync with Boards is due. */
  syncAt?: number;
};

export type Synced = { crowd: [number, number][]; milestones: [number, number][] };

export type Ctx = {
  now(): number;
  nextSeq(): number;
  broadcast(msg: ServerMessage): void;
  load(): Promise<OrbitHop | null>;
  save(s: OrbitHop): Promise<void>;
  setAlarm(at: number): Promise<void>;
  random(): number;
  /** Send this room's places and new milestones to Boards; null if it cannot be reached. */
  sync(places: number[], reached: number[]): Promise<Synced | null>;
};

/** When the round ends by itself: never, in Infinite. */
const endOf = (s: OrbitHop): number => (s.phase === 'done' || s.endsAt === null ? Infinity : s.endsAt);

export function nextDeadline(s: OrbitHop): number {
  return s.phase === 'done' ? Infinity : Math.min(endOf(s), s.syncAt ?? Infinity);
}

export function toState(s: OrbitHop): OrbitState {
  const { places: _places, reached: _reached, syncAt: _syncAt, ...wire } = s;
  return wire;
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
    ...(mode === 'infinite' ? { places: Object.fromEntries(connected.map((id) => [id, 0])), reached: [], syncAt: ctx.now() } : {}),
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
  if (!s || s.roundId !== roundId || s.phase !== 'playing' || !(playerId in s.heights) || now >= endOf(s)) return;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return;
  const elapsed = now - s.startsAt;
  // The quickest honest climb, plus one portal's jump.
  const most = Math.min(COURSES[s.mode].length - 1, Math.max(0, Math.floor(elapsed / MIN_HOP_MS)) + PORTAL_HOPS);
  const h = Math.min(Math.max(0, Math.floor(raw)), most);
  const was = s.heights[playerId] ?? 0;
  if (h <= was) return;
  if (s.reached) for (let level = (Math.floor(was / MILESTONE) + 1) * MILESTONE; level <= h; level += MILESTONE) s.reached.push(level);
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
  if (!ball) return;
  ctx.broadcast({ t: 'orbit-ball', s: ctx.nextSeq(), d: { roundId, id: playerId, ball } });
  if (s.places && s.places[playerId] !== planetOf(ball)) {
    s.places[playerId] = planetOf(ball);
    await ctx.save(s);
  }
}

export async function tick(ctx: Ctx): Promise<boolean> {
  const s = await ctx.load();
  if (!s || s.phase === 'done' || ctx.now() < nextDeadline(s)) return false;
  if (ctx.now() >= endOf(s)) {
    await finish(ctx, s);
    return true;
  }
  await syncNow(ctx, s);
  return false;
}

/** Infinite: tell Boards where everyone is, and relay what it answers. */
async function syncNow(ctx: Ctx, s: OrbitHop): Promise<void> {
  const reached = s.reached ?? [];
  s.reached = [];
  s.syncAt = ctx.now() + ORBIT_SYNC_MS;
  await ctx.save(s);
  const answer = await ctx.sync(Object.values(s.places ?? {}), reached).catch(() => null);
  if (!answer) {
    // Unreachable: keep the milestones for the next try.
    const again = await ctx.load();
    if (again && again.roundId === s.roundId && again.reached) {
      again.reached.unshift(...reached);
      await ctx.save(again);
    }
  } else {
    ctx.broadcast({ t: 'orbit-crowd', s: ctx.nextSeq(), d: { roundId: s.roundId, ...answer } });
  }
  await ctx.setAlarm(nextDeadline(s));
}

/** A player gone for good: no longer counted in the crowd other rooms see. */
export async function onPlayerGone(ctx: Ctx, playerId: PlayerId): Promise<void> {
  const s = await ctx.load();
  if (!s?.places || !(playerId in s.places)) return;
  delete s.places[playerId];
  await ctx.save(s);
}

async function finish(ctx: Ctx, s: OrbitHop): Promise<void> {
  // Highest wins; level, the one who got there first.
  const ranked = Object.keys(s.heights).sort((a, b) => (s.heights[b] ?? 0) - (s.heights[a] ?? 0) || (s.reachedAt[a] ?? 0) - (s.reachedAt[b] ?? 0));
  const [first, second] = ranked;
  const tied = second !== undefined && s.heights[first as string] === s.heights[second] && s.reachedAt[first as string] === s.reachedAt[second];
  s.winner = s.solo || !first || tied ? null : first;
  s.phase = 'done';
  // Milestones crossed since the last sync still count.
  if (s.reached && s.reached.length > 0) await ctx.sync([], s.reached).catch(() => null);
  delete s.syncAt;
  await ctx.save(s);
  broadcast(ctx, s);
}
