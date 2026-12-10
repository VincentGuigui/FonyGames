import {
  BEACH_COUNTDOWN_MS,
  BEACH_HOLD_MS,
  BEACH_MAX_DIGS,
  BEACH_MAX_PLAYERS,
  BEACH_MIN_PLAYERS,
  BEACH_ROUND_MS,
  type BeachObject,
  type BeachState,
  type PlayerId,
  type ServerMessage,
} from '../shared/protocol';
import { enoughToStart } from '../shared/players';
import { act, applyDig, buildObjects, buildSand, revealGold, uncovered, type Action, type Dig, type Tool } from '../shared/beachHunt';

/**
 * Beach Hunt's referee. Spec: docs/specs/games/beach-hunt.md §6–§8
 *
 * It applies every dig in the order it hears them and relays them, so every
 * phone replays the same beach; and it runs every tool action through the
 * rules engine (shared/beachHunt.ts) against the sand as it is.
 *
 * The digs are stored in batches (one value would outgrow storage's limit
 * within a round); the sand is rebuilt from them when the room wakes, and kept
 * in memory between messages.
 */

export type BeachHunt = BeachState;

export type Ctx = {
  now(): number;
  nextSeq(): number;
  broadcast(msg: ServerMessage): void;
  load(): Promise<BeachHunt | null>;
  save(s: BeachHunt): Promise<void>;
  setAlarm(at: number): Promise<void>;
  random(): number;
  /** Batch `n` of digs, in order. */
  putDigs(n: number, digs: number[][]): Promise<void>;
  allDigs(): Promise<number[][]>;
  clearDigs(): Promise<void>;
  /** The sand as last built, kept by the room between messages. */
  cache: { get(): { roundId: number; dug: number; sand: number[] } | null; set(v: { roundId: number; dug: number; sand: number[] }): void };
};

const TOOLS: readonly Tool[] = ['detector', 'shovel', 'screwdriver', 'hammer', 'hand'];
const ACTIONS: readonly Action[] = ['bag', 'hit', 'turn', 'touch', 'read'];

export function nextDeadline(s: BeachHunt): number {
  return s.phase === 'done' ? Infinity : s.endsAt;
}

export function toState(s: BeachHunt): BeachState {
  return s;
}

function broadcast(ctx: Ctx, s: BeachHunt): void {
  ctx.broadcast({ t: 'beach-hunt', s: ctx.nextSeq(), d: toState(s) });
}

export const toDig = (d: number[]): Dig => ({ x: d[0] ?? 0, y: d[1] ?? 0, dx: d[2] ?? 0, dy: d[3] ?? 0, shovel: d[4] === 1 });

/** The sand as the referee has it now. */
export async function sandOf(ctx: Ctx, s: BeachHunt): Promise<number[]> {
  const cached = ctx.cache.get();
  if (cached && cached.roundId === s.roundId && cached.dug === s.dug) return cached.sand;
  const sand = buildSand(s.seed);
  const digs = await ctx.allDigs();
  for (const d of digs.slice(0, s.dug)) applyDig(sand, toDig(d));
  ctx.cache.set({ roundId: s.roundId, dug: s.dug, sand });
  return sand;
}

export async function startBeachHunt(ctx: Ctx, roundId: number, connected: PlayerId[], solo = false): Promise<boolean> {
  if (!enoughToStart(connected.length, [BEACH_MIN_PLAYERS, BEACH_MAX_PLAYERS], solo)) return false;
  await ctx.clearDigs();
  const seed = Math.floor(ctx.random() * 2 ** 31);
  const startsAt = ctx.now() + BEACH_COUNTDOWN_MS;
  const sand = buildSand(seed);
  const s: BeachHunt = {
    roundId,
    phase: 'playing',
    seed,
    startsAt,
    endsAt: startsAt + BEACH_ROUND_MS,
    objects: buildObjects(seed, sand),
    bags: Object.fromEntries(connected.map((id) => [id, 0])),
    dug: 0,
    mapSeen: false,
    solo: solo || connected.length < 2,
    winner: null,
    winners: [],
  };
  ctx.cache.set({ roundId, dug: 0, sand });
  await ctx.save(s);
  broadcast(ctx, s);
  await ctx.setAlarm(nextDeadline(s));
  return true;
}

const live = (s: BeachHunt | null, roundId: number, now: number): s is BeachHunt => s !== null && s.roundId === roundId && s.phase === 'playing' && now >= s.startsAt && now < s.endsAt;

const clean = (raw: unknown): number[] | null => {
  if (!Array.isArray(raw) || raw.length !== 5 || !raw.every((n) => typeof n === 'number' && Number.isFinite(n))) return null;
  const [x, y, dx, dy, shovel] = raw as number[];
  const len = Math.hypot(dx as number, dy as number) || 1;
  const clip = (n: number): number => Math.min(1, Math.max(0, n));
  return [clip(x as number), clip(y as number), (dx as number) / len, (dy as number) / len, shovel === 1 ? 1 : 0];
};

export async function onDig(ctx: Ctx, playerId: PlayerId, roundId: number, raw: unknown): Promise<void> {
  const s = await ctx.load();
  if (!live(s, roundId, ctx.now()) || !(playerId in s.bags) || !Array.isArray(raw)) return;
  const digs = raw.slice(0, BEACH_MAX_DIGS).map(clean).filter((d): d is number[] => d !== null);
  if (digs.length === 0) return;
  const sand = await sandOf(ctx, s);
  for (const d of digs) applyDig(sand, toDig(d));
  const from = s.dug;
  await ctx.putDigs(from, digs);
  s.dug += digs.length;
  ctx.cache.set({ roundId, dug: s.dug, sand });
  await ctx.save(s);
  ctx.broadcast({ t: 'beach-dug', s: ctx.nextSeq(), d: { roundId, from, digs, by: playerId } });
}

/** Someone else's hand is on it: until they let go, or their hold lapses. */
const heldByOther = (o: BeachObject, playerId: PlayerId, now: number): boolean => o.heldBy !== null && o.heldBy !== playerId && now - o.heldAt < BEACH_HOLD_MS;

export async function onAct(ctx: Ctx, playerId: PlayerId, roundId: number, id: unknown, action: unknown, tool: unknown, x?: unknown, y?: unknown): Promise<void> {
  const s = await ctx.load();
  const now = ctx.now();
  if (!live(s, roundId, now) || !(playerId in s.bags)) return;
  const o = s.objects.find((ob) => ob.id === id);
  if (!o) return;
  // Only what lies on the sand can be taken: an object in a hand is its holder's.
  if (heldByOther(o, playerId, now)) return;
  if (action === 'grab' || action === 'drop') {
    const sandNow = await sandOf(ctx, s);
    if (action === 'grab' && (!uncovered(sandNow, o) || o.kind === 'goldChest')) return;
    o.heldBy = action === 'grab' ? playerId : null;
    o.heldAt = now;
    await ctx.save(s);
    broadcast(ctx, s);
    return;
  }
  if (!ACTIONS.includes(action as Action) || !TOOLS.includes(tool as Tool)) return;
  const sand = await sandOf(ctx, s);
  if (!uncovered(sand, o)) return;
  const at = typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y) ? { x, y } : undefined;
  const out = act(o, action as Action, tool as Tool, playerId, at, s.seed);
  if (o.by !== null || o.heldBy === playerId) o.heldBy = null;
  if (out.event === 'none') return;
  if (out.event === 'map' && !s.mapSeen) {
    s.mapSeen = true;
    revealGold(sand, s.objects);
  }
  s.bags[playerId] = (s.bags[playerId] ?? 0) + out.gain;
  await ctx.save(s);
  ctx.broadcast({ t: 'beach-event', s: ctx.nextSeq(), d: { roundId, id: o.id, event: out.event, by: playerId, gain: out.gain } });
  broadcast(ctx, s);
}

export async function tick(ctx: Ctx): Promise<boolean> {
  const s = await ctx.load();
  if (!s || s.phase === 'done' || ctx.now() < s.endsAt) return false;
  const best = Math.max(...Object.values(s.bags));
  const top = Object.keys(s.bags).filter((id) => s.bags[id] === best);
  s.phase = 'done';
  s.winners = s.solo ? [] : top;
  s.winner = !s.solo && top.length === 1 ? (top[0] as PlayerId) : null;
  await ctx.save(s);
  broadcast(ctx, s);
  return true;
}
