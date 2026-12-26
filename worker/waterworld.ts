import { WATER_COUNTDOWN_MS, WATER_MAX_PLAYERS, WATER_MIN_PLAYERS, WATER_SYNC_MS, type PlayerId, type ServerMessage, type WaterState } from '../shared/protocol';
import { enoughToStart } from '../shared/players';
import { weekOf, type Maker } from '../shared/worlds';
import { BREATH_CELLS, CHEST_POINTS, PEARL_POINTS, WALK_SPEED, WATER_LIVES, WATER_ROUND_MS, normaliseWaterOptions, type Islet, type SeaChart, type SeaChunk } from '../shared/waterworld';
import { emptiest } from './sea';

/**
 * Waterworld's referee. Spec: docs/specs/games/waterworld.md §6–§8
 *
 * It keeps the round — lives, treasure, how far — and stands between the phones
 * and the sea: it checks where each swimmer says they are, then asks the sea,
 * which every room shares. The sea is reached outside the room's own storage,
 * so the round is always read again after an answer.
 */

export type Waterworld = WaterState & { syncAt: number };

export type Sea = {
  chart(): Promise<SeaChart>;
  look(asked: [cx: number, cy: number, v?: number][]): Promise<SeaChunk[]>;
  take(x: number, y: number): Promise<0 | 1 | null>;
  drown(x: number, y: number, maker: Maker): Promise<Islet | null>;
};

/** Kept in memory only: where each swimmer was last, what each looks at, and the versions sent. */
export type Watch = { places: Map<PlayerId, { x: number; y: number; at: number }>; views: Map<PlayerId, [number, number][]>; seen: Map<string, number> };
export const newWatch = (): Watch => ({ places: new Map(), views: new Map(), seen: new Map() });

export type Ctx = {
  now(): number;
  nextSeq(): number;
  broadcast(msg: ServerMessage): void;
  sendTo(id: PlayerId, msg: ServerMessage): void;
  load(): Promise<Waterworld | null>;
  save(s: Waterworld): Promise<void>;
  setAlarm(at: number): Promise<void>;
  connected(): Promise<PlayerId[]>;
  maker(id: PlayerId): Promise<Maker>;
  sea(week: number): Sea;
  watch: Watch;
};

/** The most chunks a phone may look at in one go, and a room be refreshed on. */
const LOOK_MAX = 16;
const REFRESH_MAX = 40;
/** Leeway between where a phone says it is and where it was last, in cells. */
const SLACK = 3;

export const nextDeadline = (s: Waterworld): number => (s.phase === 'done' ? Infinity : Math.min(s.endsAt, s.syncAt));

export function toState(s: Waterworld): WaterState {
  const { syncAt: _syncAt, ...wire } = s;
  return wire;
}

const say = (ctx: Ctx, s: Waterworld): void => ctx.broadcast({ t: 'waterworld', s: ctx.nextSeq(), d: toState(s) });
const playing = (s: Waterworld | null, id: PlayerId, roundId: number, now: number): s is Waterworld =>
  s !== null && s.roundId === roundId && s.phase === 'playing' && (s.lives[id] ?? 0) > 0 && now >= s.startsAt && now < s.endsAt;
const isPoint = (x: unknown, y: unknown): boolean => Number.isFinite(x) && Number.isFinite(y);

export async function startWaterworld(ctx: Ctx, roundId: number, ids: PlayerId[], solo: boolean, raw: unknown): Promise<boolean> {
  if (!enoughToStart(ids.length, [WATER_MIN_PLAYERS, WATER_MAX_PLAYERS], solo)) return false;
  const { mode, start } = normaliseWaterOptions(raw);
  const week = weekOf(ctx.now());
  const chart = await ctx.sea(week).chart().catch(() => null);
  const from: [number, number] =
    chart === null || start === 'home' ? [0, 0] : start !== 'auto' && chart.lights.some(([x, y]) => x === start[0] && y === start[1]) ? start : emptiest(chart);
  const startsAt = ctx.now() + WATER_COUNTDOWN_MS;
  const each = <T>(v: T): Record<PlayerId, T> => Object.fromEntries(ids.map((id) => [id, v]));
  const s: Waterworld = {
    roundId, phase: 'playing', mode, week, start: from, startsAt, endsAt: startsAt + WATER_ROUND_MS,
    lives: each(WATER_LIVES), back: each(from), pearls: each(0), chests: each(0), far: each(0), islets: each(0),
    winner: null, solo: solo || ids.length < 2, syncAt: startsAt + WATER_SYNC_MS,
  };
  ctx.watch.places.clear();
  ctx.watch.views.clear();
  ctx.watch.seen.clear();
  await ctx.save(s);
  say(ctx, s);
  await ctx.setAlarm(nextDeadline(s));
  return true;
}

/** The lobby's chart. */
export async function onMap(ctx: Ctx, id: PlayerId): Promise<void> {
  const chart = await ctx.sea(weekOf(ctx.now())).chart().catch(() => null);
  ctx.sendTo(id, { t: 'water-map', s: ctx.nextSeq(), d: { chart } });
}

export async function onLook(ctx: Ctx, id: PlayerId, roundId: number, raw: unknown): Promise<void> {
  const s = await ctx.load();
  if (!s || s.roundId !== roundId || s.phase !== 'playing' || !(id in s.lives) || !Array.isArray(raw)) return;
  const view = raw.filter((c): c is [number, number, number?] => Array.isArray(c) && (c.length === 2 || c.length === 3) && c.every((n) => Number.isInteger(n) && Math.abs(n) <= 1_000_000)).slice(0, LOOK_MAX);
  if (view.length === 0) return;
  ctx.watch.views.set(id, view.map(([cx, cy]) => [cx, cy]));
  const chunks = await ctx.sea(s.week).look(view).catch(() => null);
  if (!chunks || chunks.length === 0) return;
  for (const c of chunks) ctx.watch.seen.set(`${c.cx},${c.cy}`, Math.max(c.v, ctx.watch.seen.get(`${c.cx},${c.cy}`) ?? 0));
  ctx.sendTo(id, { t: 'water-chunks', s: ctx.nextSeq(), d: { roundId, chunks } });
}

/** Whether a swimmer can be there by now; if so, that is where they are. */
function moved(ctx: Ctx, s: Waterworld, id: PlayerId, x: number, y: number): boolean {
  const was = ctx.watch.places.get(id) ?? { x: s.start[0], y: s.start[1], at: s.startsAt };
  const now = ctx.now();
  if (Math.hypot(x - was.x, y - was.y) > (WALK_SPEED * (now - was.at)) / 1000 + SLACK) return false;
  ctx.watch.places.set(id, { x, y, at: now });
  return true;
}

export async function onAt(ctx: Ctx, id: PlayerId, roundId: number, x: number, y: number): Promise<void> {
  const s = await ctx.load();
  if (!playing(s, id, roundId, ctx.now()) || !isPoint(x, y) || !moved(ctx, s, id, x, y)) return;
  ctx.broadcast({ t: 'water-at', s: ctx.nextSeq(), d: { roundId, id, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 } });
}

export async function onTake(ctx: Ctx, id: PlayerId, roundId: number, x: number, y: number): Promise<void> {
  const before = await ctx.load();
  if (!playing(before, id, roundId, ctx.now()) || !isPoint(x, y)) return;
  const at = ctx.watch.places.get(id);
  if (!at || Math.hypot(at.x - x, at.y - y) > SLACK + 1) return;
  const kind = await ctx.sea(before.week).take(x, y).catch(() => undefined);
  if (kind === undefined) return;
  // Gone already: said to the one who asked, whose phone still shows it.
  if (kind === null) return ctx.sendTo(id, { t: 'water-taken', s: ctx.nextSeq(), d: { roundId, x, y, kind: null, by: null } });
  const s = await ctx.load();
  ctx.broadcast({ t: 'water-taken', s: ctx.nextSeq(), d: { roundId, x, y, kind, by: id } });
  if (!s || s.roundId !== roundId || s.phase !== 'playing') return;
  const tally = kind === 1 ? s.chests : s.pearls;
  tally[id] = (tally[id] ?? 0) + 1;
  await ctx.save(s);
  say(ctx, s);
}

export async function onDrown(ctx: Ctx, id: PlayerId, roundId: number, x: number, y: number, back: unknown): Promise<void> {
  const s = await ctx.load();
  if (!playing(s, id, roundId, ctx.now()) || !isPoint(x, y)) return;
  // Said to be somewhere they cannot be: they drown where they were last.
  if (!moved(ctx, s, id, x, y)) ({ x, y } = ctx.watch.places.get(id) ?? { x: s.start[0], y: s.start[1] });
  s.lives[id] = (s.lives[id] ?? 1) - 1;
  s.far[id] = Math.max(s.far[id] ?? 0, Math.round(Math.hypot(x - s.start[0], y - s.start[1])));
  // The land they left cannot be further than the breath that ran out.
  if (Array.isArray(back) && isPoint(back[0], back[1]) && Math.hypot(back[0] - x, back[1] - y) <= BREATH_CELLS + SLACK) s.back[id] = [back[0], back[1]];
  const [bx, by] = s.back[id] ?? s.start;
  await ctx.save(s);
  ctx.watch.places.set(id, { x: bx, y: by, at: ctx.now() });
  say(ctx, s);
  const islet = await ctx.sea(s.week).drown(Math.round(x), Math.round(y), await ctx.maker(id)).catch(() => null);
  const after = await ctx.load();
  if (!after || after.roundId !== roundId || after.phase !== 'playing') return;
  if (islet) {
    after.islets[id] = (after.islets[id] ?? 0) + 1;
    await ctx.save(after);
    ctx.broadcast({ t: 'water-islet', s: ctx.nextSeq(), d: { roundId, islet, by: id } });
    say(ctx, after);
  }
  await endIfAllOut(ctx, after);
}

/** A player gone no longer holds the room until the clock runs out. */
export async function onPlayerGone(ctx: Ctx): Promise<void> {
  const s = await ctx.load();
  if (s && s.phase === 'playing') await endIfAllOut(ctx, s);
}

async function endIfAllOut(ctx: Ctx, s: Waterworld): Promise<void> {
  const here = await ctx.connected();
  if (Object.keys(s.lives).every((id) => (s.lives[id] ?? 0) <= 0 || !here.includes(id))) await finish(ctx, s);
}

export async function tick(ctx: Ctx): Promise<void> {
  const s = await ctx.load();
  if (!s || s.phase === 'done' || ctx.now() < nextDeadline(s)) return;
  if (ctx.now() >= s.endsAt) return finish(ctx, s);
  s.syncAt = ctx.now() + WATER_SYNC_MS;
  await ctx.save(s);
  // What the other rooms have changed where this one is looking.
  const asked = [...new Map([...ctx.watch.views.values()].flat().map(([cx, cy]) => [`${cx},${cy}`, [cx, cy] as [number, number]])).entries()]
    .slice(0, REFRESH_MAX)
    .map(([key, [cx, cy]]): [number, number, number] => [cx, cy, ctx.watch.seen.get(key) ?? 0]);
  if (asked.length === 0) return;
  const chunks = await ctx.sea(s.week).look(asked).catch(() => []);
  if (chunks.length === 0) return;
  for (const c of chunks) ctx.watch.seen.set(`${c.cx},${c.cy}`, c.v);
  ctx.broadcast({ t: 'water-chunks', s: ctx.nextSeq(), d: { roundId: s.roundId, chunks } });
}

export const scoreOf = (s: WaterState, id: PlayerId): number => (s.mode === 'far' ? (s.far[id] ?? 0) : (s.pearls[id] ?? 0) * PEARL_POINTS + (s.chests[id] ?? 0) * CHEST_POINTS);

async function finish(ctx: Ctx, s: Waterworld): Promise<void> {
  const ids = Object.keys(s.lives).sort((a, b) => scoreOf(s, b) - scoreOf(s, a) || (s.far[b] ?? 0) - (s.far[a] ?? 0));
  const [first, second] = ids as [PlayerId, PlayerId | undefined];
  const tied = second !== undefined && scoreOf(s, first) === scoreOf(s, second) && s.far[first] === s.far[second];
  s.winner = s.solo || tied ? null : first;
  s.phase = 'done';
  await ctx.save(s);
  say(ctx, s);
}
