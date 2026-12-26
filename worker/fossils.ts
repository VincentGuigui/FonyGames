import { FOSSIL_COUNTDOWN_MS, FOSSIL_MAX_PLAYERS, FOSSIL_MIN_PLAYERS, FOSSIL_SYNC_MS, type FossilState, type PlayerId, type ServerMessage } from '../shared/protocol';
import { enoughToStart } from '../shared/players';
import { weekOf, type Maker } from '../shared/worlds';
import { FOSSIL_LIVES, FOSSIL_ROUND_MS, POSES, SPRING, TOWER_W, floorOf, footOf, type Floor, type Pose, type TowerChart } from '../shared/fossils';

/**
 * Jump on Me's referee. Spec: docs/specs/games/jump-on-me.md §6–§8
 *
 * It keeps the round — lives and heights — and stands between the phones and
 * the tower, which every room shares and which lives outside this room's own
 * storage: the round is always read again after an answer.
 */

export type Fossils = FossilState & { syncAt: number };

export type Tower = {
  chart(): Promise<TowerChart>;
  look(asked: [n: number, v?: number][]): Promise<Floor[]>;
  set(x: number, y: number, pose: Pose, maker: Maker): Promise<Floor | null>;
  use(n: number, id: number, maker: Maker): Promise<Floor | null>;
  open(n: number): Promise<number>;
};

/** Kept in memory only: where each climber was last, their best yet, and the floors sent. */
export type Watch = { places: Map<PlayerId, { x: number; y: number; at: number }>; best: Map<PlayerId, number>; seen: Map<number, number>; open: number };
export const newWatch = (): Watch => ({ places: new Map(), best: new Map(), seen: new Map(), open: 0 });

export type Ctx = {
  now(): number;
  nextSeq(): number;
  broadcast(msg: ServerMessage): void;
  sendTo(id: PlayerId, msg: ServerMessage): void;
  load(): Promise<Fossils | null>;
  save(s: Fossils): Promise<void>;
  setAlarm(at: number): Promise<void>;
  connected(): Promise<PlayerId[]>;
  maker(id: PlayerId): Promise<Maker>;
  tower(week: number): Tower;
  watch: Watch;
};

/** Leeway between where a phone says it is and where it was last, in units. */
const SLACK = 4;
/** A best height is told and stored by steps of this, and otherwise with the next event. */
const TELL = 5;

export const nextDeadline = (s: Fossils): number => (s.phase === 'done' ? Infinity : Math.min(s.endsAt, s.syncAt));

export function toState(s: Fossils): FossilState {
  const { syncAt: _syncAt, ...wire } = s;
  return wire;
}

const say = (ctx: Ctx, s: Fossils): void => ctx.broadcast({ t: 'fossils', s: ctx.nextSeq(), d: toState(s) });
const playing = (s: Fossils | null, id: PlayerId, roundId: number, now: number): s is Fossils =>
  s !== null && s.roundId === roundId && s.phase === 'playing' && (s.lives[id] ?? 0) > 0 && now >= s.startsAt && now < s.endsAt;

/** The bests held in memory, written into the round. */
function withBests(ctx: Ctx, s: Fossils): Fossils {
  for (const [id, y] of ctx.watch.best) if (id in s.heights && y > (s.heights[id] ?? 0)) {
    s.heights[id] = Math.round(y * 10) / 10;
    s.reachedAt[id] = ctx.now() - s.startsAt;
  }
  return s;
}

function show(ctx: Ctx, roundId: number, floors: Floor[]): void {
  for (const f of floors) ctx.watch.seen.set(f.n, Math.max(f.v, ctx.watch.seen.get(f.n) ?? 0));
  ctx.broadcast({ t: 'fossil-floors', s: ctx.nextSeq(), d: { roundId, floors } });
}

export async function startFossils(ctx: Ctx, roundId: number, ids: PlayerId[], solo: boolean): Promise<boolean> {
  if (!enoughToStart(ids.length, [FOSSIL_MIN_PLAYERS, FOSSIL_MAX_PLAYERS], solo)) return false;
  const week = weekOf(ctx.now());
  const chart = await ctx.tower(week).chart().catch(() => null);
  const floor = chart?.top ?? 0;
  const startsAt = ctx.now() + FOSSIL_COUNTDOWN_MS;
  const each = (v: number): Record<PlayerId, number> => Object.fromEntries(ids.map((id) => [id, v]));
  const s: Fossils = {
    roundId, phase: 'playing', week, floor, startsAt, endsAt: startsAt + FOSSIL_ROUND_MS,
    lives: each(FOSSIL_LIVES), heights: each(footOf(floor)), reachedAt: each(0), stones: each(0),
    winner: null, solo: solo || ids.length < 2, syncAt: startsAt + FOSSIL_SYNC_MS,
  };
  Object.assign(ctx.watch, newWatch(), { open: floor });
  await ctx.save(s);
  say(ctx, s);
  await ctx.setAlarm(nextDeadline(s));
  return true;
}

/** The lobby's look at the tower. */
export async function onMap(ctx: Ctx, id: PlayerId): Promise<void> {
  const chart = await ctx.tower(weekOf(ctx.now())).chart().catch(() => null);
  ctx.sendTo(id, { t: 'fossil-map', s: ctx.nextSeq(), d: { chart } });
}

export async function onLook(ctx: Ctx, id: PlayerId, roundId: number, raw: unknown): Promise<void> {
  const s = await ctx.load();
  if (!s || s.roundId !== roundId || s.phase !== 'playing' || !(id in s.lives) || !Array.isArray(raw)) return;
  const asked = raw.filter((n): n is number => Number.isInteger(n) && n >= s.floor && n <= s.floor + 20).slice(0, 4);
  if (asked.length === 0) return;
  const floors = await ctx.tower(s.week).look(asked.map((n) => [n])).catch(() => null);
  if (!floors) return;
  for (const f of floors) ctx.watch.seen.set(f.n, Math.max(f.v, ctx.watch.seen.get(f.n) ?? 0));
  ctx.sendTo(id, { t: 'fossil-floors', s: ctx.nextSeq(), d: { roundId, floors } });
}

/** Whether a climber can be there by now; if so, that is where they are. */
function moved(ctx: Ctx, s: Fossils, id: PlayerId, x: unknown, y: unknown): boolean {
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > TOWER_W || y < footOf(s.floor)) return false;
  const was = ctx.watch.places.get(id) ?? { x, y: footOf(s.floor), at: s.startsAt };
  if (y - was.y > (SPRING * (ctx.now() - was.at)) / 1000 + SLACK) return false;
  ctx.watch.places.set(id, { x, y, at: ctx.now() });
  if (y > (ctx.watch.best.get(id) ?? 0)) ctx.watch.best.set(id, y);
  return true;
}

export async function onAt(ctx: Ctx, id: PlayerId, roundId: number, x: number, y: number): Promise<void> {
  const s = await ctx.load();
  if (!playing(s, id, roundId, ctx.now()) || !moved(ctx, s, id, x, y)) return;
  ctx.broadcast({ t: 'fossil-at', s: ctx.nextSeq(), d: { roundId, id, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 } });
  if (y >= (s.heights[id] ?? 0) + TELL) {
    await ctx.save(withBests(ctx, s));
    say(ctx, s);
  }
  const n = floorOf(y);
  if (n > ctx.watch.open) {
    ctx.watch.open = n;
    await ctx.tower(s.week).open(n).catch(() => 0);
  }
}

/** A climber turns to stone, by choice or for having fallen out of sight. */
export async function onSet(ctx: Ctx, id: PlayerId, roundId: number, x: number, y: number, pose: unknown): Promise<void> {
  const s = await ctx.load();
  if (!playing(s, id, roundId, ctx.now()) || !POSES.includes(pose as Pose)) return;
  const there = moved(ctx, s, id, x, y);
  await lose(ctx, s, id);
  if (!there) return endIfAllOut(ctx, roundId);
  const floor = await ctx.tower(s.week).set(Math.round(x * 10) / 10, Math.round(y * 10) / 10, pose as Pose, await ctx.maker(id)).catch(() => null);
  if (floor) {
    show(ctx, roundId, [floor]);
    const after = await ctx.load();
    if (after && after.roundId === roundId && after.phase === 'playing') {
      after.stones[id] = (after.stones[id] ?? 0) + 1;
      await ctx.save(after);
      say(ctx, after);
    }
  }
  await endIfAllOut(ctx, roundId);
}

/** A climber came down on a springboard, or on a trap, which costs a life. */
export async function onUse(ctx: Ctx, id: PlayerId, roundId: number, n: number, stone: number, caught: boolean): Promise<void> {
  const s = await ctx.load();
  if (!playing(s, id, roundId, ctx.now()) || !Number.isInteger(n) || !Number.isInteger(stone)) return;
  const at = ctx.watch.places.get(id);
  if (!at || Math.abs(floorOf(at.y) - n) > 1) return;
  if (caught) await lose(ctx, s, id);
  const floor = await ctx.tower(s.week).use(n, stone, caught ? await ctx.maker(id) : null).catch(() => null);
  if (floor) show(ctx, roundId, [floor]);
  if (caught) await endIfAllOut(ctx, roundId);
}

async function lose(ctx: Ctx, s: Fossils, id: PlayerId): Promise<void> {
  s.lives[id] = (s.lives[id] ?? 1) - 1;
  await ctx.save(withBests(ctx, s));
  ctx.watch.places.set(id, { x: TOWER_W / 2, y: footOf(s.floor), at: ctx.now() });
  say(ctx, s);
}

/** A player gone no longer holds the room until the clock runs out. */
export async function onPlayerGone(ctx: Ctx): Promise<void> {
  const s = await ctx.load();
  if (s && s.phase === 'playing') await endIfAllOut(ctx, s.roundId);
}

async function endIfAllOut(ctx: Ctx, roundId: number): Promise<void> {
  const here = await ctx.connected();
  const s = await ctx.load();
  if (!s || s.roundId !== roundId || s.phase !== 'playing') return;
  if (Object.keys(s.lives).every((id) => (s.lives[id] ?? 0) <= 0 || !here.includes(id))) await finish(ctx, s);
}

export async function tick(ctx: Ctx): Promise<void> {
  const s = await ctx.load();
  if (!s || s.phase === 'done' || ctx.now() < nextDeadline(s)) return;
  if (ctx.now() >= s.endsAt) return finish(ctx, s);
  s.syncAt = ctx.now() + FOSSIL_SYNC_MS;
  await ctx.save(withBests(ctx, s));
  // What the other rooms have changed on the floors this one has been sent.
  const asked = [...ctx.watch.seen].slice(-6);
  if (asked.length === 0) return;
  const floors = await ctx.tower(s.week).look(asked).catch(() => []);
  if (floors.length > 0) show(ctx, s.roundId, floors);
}

async function finish(ctx: Ctx, s: Fossils): Promise<void> {
  withBests(ctx, s);
  const ids = Object.keys(s.heights).sort((a, b) => (s.heights[b] ?? 0) - (s.heights[a] ?? 0) || (s.reachedAt[a] ?? 0) - (s.reachedAt[b] ?? 0));
  const [first, second] = ids as [PlayerId, PlayerId | undefined];
  const tied = second !== undefined && s.heights[first] === s.heights[second] && s.reachedAt[first] === s.reachedAt[second];
  s.winner = s.solo || tied ? null : first;
  s.phase = 'done';
  await ctx.save(s);
  say(ctx, s);
}
