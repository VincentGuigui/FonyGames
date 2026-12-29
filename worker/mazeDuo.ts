import {
  MAZE_COUNTDOWN_MS,
  MAZE_GONE_MS,
  MAZE_LAST_MS,
  MAZE_LOST_MS,
  MAZE_MAX_PLAYERS,
  MAZE_MIN_PLAYERS,
  MAZE_ROUND_MS,
  MAZE_SAVE_MS,
  type MazeDuo,
  type MazeSide,
  type MazeState,
  type MazeWhy,
  type PlayerId,
  type ServerMessage,
} from '../shared/protocol';
import { enoughToStart } from '../shared/players';
import {
  CELLS,
  EXIT,
  FAR,
  FIRST_BONUS,
  GRASP,
  MONSTER_HP,
  PACE,
  REACH,
  SAFE_MS,
  START,
  STRIKE_FIRST_MS,
  STRIKE_MS,
  cellAt,
  clear,
  crews,
  facing,
  haunted,
  inside,
  mazeOf,
  middle,
  normaliseSetup,
  wayLeft,
  waysFrom,
  whereIs,
  type Spot,
  type Thing,
} from '../shared/mazeDuo';

/**
 * Maze Duo's referee. Spec: docs/specs/games/maze-duo.md §6–§8
 *
 * The round is played in memory and written down every few seconds. Everything
 * that befalls Lost is settled when they say where they are, several times a second.
 */

type Side = MazeSide & {
  heardAt: number;
  /** How far Lost may have walked since they were last heard. */
  legs: number;
  toldAt: number;
  /** The monster within reach, and when it hits. */
  foe: { id: number; at: number } | null;
  /** What each player's thumb has left, per seat. */
  taps: { n: number; at: number }[];
  goneAt: number | null;
};
export type Maze = MazeState & { solo: boolean; seed: number; saveAt: number; sides: Side[]; watchers: PlayerId[] };
export type Live = { s: Maze | null; things: Thing[] };

export type Ctx = {
  now(): number;
  random(): number;
  nextSeq(): number;
  broadcast(msg: ServerMessage): void;
  send(id: PlayerId, msg: ServerMessage): void;
  load(): Promise<Maze | null>;
  save(s: Maze): Promise<void>;
  setAlarm(at: number): Promise<void>;
  connected(): Promise<PlayerId[]>;
  live: Live;
};

const TAPS_A_SECOND = 12;
/** Walking kept in hand through a hiccup of the network, in cells. */
const LEGS = 6;
/** How near a coin or a trap is under one's feet, and a ghost upon one. */
const UNDERFOOT = 0.36;
const UPON = 0.45;

export const lostOf = (d: MazeDuo): PlayerId => d.ids[0]!;
export const masterOf = (d: MazeDuo): PlayerId => d.ids[1] ?? d.ids[0]!;
const walking = (d: MazeDuo): boolean => !d.left && d.outAt === null;

export function nextDeadline(s: Maze): number {
  if (s.phase === 'done') return Infinity;
  return Math.min(s.saveAt, s.endsAt, ...s.sides.map((v, i) => (v.goneAt !== null && walking(s.duos[i]!) ? v.goneAt + MAZE_GONE_MS : Infinity)));
}

export function toState(s: Maze): MazeState {
  const { solo: _solo, seed: _seed, saveAt: _saveAt, sides: _sides, watchers: _watchers, ...wire } = s;
  return wire;
}
const toSide = ({ at, back, coins, light, met, gone, hp, safeUntil }: Side): MazeSide => ({ at, back, coins, light, met, gone, hp, safeUntil });

const say = (ctx: Ctx, s: Maze): void => ctx.broadcast({ t: 'maze', s: ctx.nextSeq(), d: toState(s) });

/** Tell a duo what changed: Lost's phone holds the whole maze, Master's only what was met. */
function tell(ctx: Ctx, s: Maze, i: number, why: MazeWhy[], only?: PlayerId): void {
  const d = s.duos[i]!;
  const v = s.sides[i]!;
  const side = toSide(v);
  const { things } = ctx.live;
  const met = things.filter((t) => v.met.includes(t.id));
  const to = new Set([...d.ids, ...(i === 0 ? s.watchers : [])]);
  for (const id of only === undefined ? to : [only]) {
    const all = id === lostOf(d);
    const known = all ? why : why.filter((w) => w.id < 0 || v.met.includes(w.id));
    const mine = all ? side : { ...side, gone: side.gone.filter((g) => v.met.includes(g)) };
    ctx.send(id, { t: 'maze-duo', s: ctx.nextSeq(), d: { roundId: s.roundId, duo: i, side: mine, things: all ? things : met, why: known } });
  }
}

export async function startMaze(ctx: Ctx, roundId: number, ids: PlayerId[], solo: boolean, options: unknown): Promise<boolean> {
  if (!enoughToStart(ids.length, [MAZE_MIN_PLAYERS, MAZE_MAX_PLAYERS], solo) || (ids.length % 2 === 1 && !solo)) return false;
  const seed = 1 + Math.floor(ctx.random() * 0x7ffffffe);
  const { grid, things } = mazeOf(seed);
  const now = ctx.now();
  const startsAt = now + MAZE_COUNTDOWN_MS;
  const setup = normaliseSetup(options);
  const duos = crews(ids, setup).map((pair): MazeDuo => ({ ids: pair, outAt: null, left: false, score: 0, way: 0 }));
  // One cell ahead, to be walked to at once.
  const ahead = middle(waysFrom(grid, START)[0]!);
  const sides = duos.map((): Side => ({
    at: { ...middle(START), a: facing(grid, START) }, back: 0, coins: 0, light: { ...ahead, up: false }, met: [], gone: [], hp: {}, safeUntil: 0,
    heardAt: startsAt, legs: 1, toldAt: 0, foe: null, taps: [{ n: 0, at: 0 }, { n: 0, at: 0 }], goneAt: null,
  }));
  const s: Maze = {
    roundId, phase: 'playing', grid, swapped: setup.swapped, startsAt, endsAt: startsAt + MAZE_ROUND_MS, duos, winners: [],
    solo, seed, saveAt: startsAt + MAZE_SAVE_MS, sides, watchers: [],
  };
  ctx.live.s = s;
  ctx.live.things = things;
  await ctx.save(s);
  say(ctx, s);
  duos.forEach((_, i) => tell(ctx, s, i, []));
  await ctx.setAlarm(nextDeadline(s));
  return true;
}

function acting(ctx: Ctx, roundId: unknown, role: (d: MazeDuo) => boolean): [Maze, number, MazeDuo, Side] | null {
  const { s } = ctx.live;
  if (!s || s.roundId !== roundId || s.phase !== 'playing' || ctx.now() < s.startsAt) return null;
  const i = s.duos.findIndex((d) => walking(d) && role(d));
  const d = s.duos[i];
  return d ? [s, i, d, s.sides[i]!] : null;
}

const apart = (a: Spot, b: Spot): number => Math.hypot(a.x - b.x, a.y - b.y);
const near = (grid: Maze['grid'], v: Side, t: Thing, far: number): boolean => apart(v.at, t) <= far && clear(grid, v.at, t);

function meet(v: Side, id: number, why: MazeWhy[]): void {
  if (v.met.includes(id)) return;
  v.met.push(id);
  why.push({ what: 'met', id });
}

function sendBack(s: Maze, v: Side, why: MazeWhy[]): void {
  v.at = { ...middle(START), a: facing(s.grid, START) };
  v.back++;
  v.legs = 1;
  v.foe = null;
  why.push({ what: 'back', id: -1 });
}

/** A coin gone; with none left, back to the start. */
function pay(s: Maze, v: Side, why: MazeWhy[]): void {
  if (v.coins > 0) v.coins--;
  else sendBack(s, v, why);
}

/** What befalls Lost where they now stand. */
function befall(ctx: Ctx, s: Maze, v: Side, why: MazeWhy[]): void {
  const now = ctx.now();
  const { back } = v;
  let foe: Thing | null = null;
  for (const t of ctx.live.things) {
    if (v.gone.includes(t.id)) continue;
    if (t.kind === 'monster') {
      if (!foe && near(s.grid, v, t, GRASP)) foe = t;
      continue;
    }
    const at = whereIs(t, now - s.startsAt);
    if (apart(v.at, at) > (t.kind === 'ghost' ? UPON : UNDERFOOT) || !clear(s.grid, v.at, at)) continue;
    if (t.kind === 'coin') {
      v.coins++;
      v.gone.push(t.id);
      meet(v, t.id, why);
      why.push({ what: 'coin', id: t.id });
      continue;
    }
    if (now < v.safeUntil) continue;
    v.safeUntil = now + SAFE_MS;
    meet(v, t.id, why);
    why.push({ what: t.kind, id: t.id });
    if (t.kind === 'ghost') v.coins = haunted(v.coins);
    else if (t.kind === 'spikes') pay(s, v, why);
    else sendBack(s, v, why);
    if (v.back !== back) return;
  }
  if (!foe) {
    v.foe = null;
    return;
  }
  if (v.foe?.id !== foe.id) {
    v.foe = { id: foe.id, at: now + STRIKE_FIRST_MS };
    meet(v, foe.id, why);
  }
  if (now < v.foe.at || now < v.safeUntil) return;
  v.foe.at = now + STRIKE_MS;
  v.safeUntil = now + SAFE_MS;
  why.push({ what: 'strike', id: foe.id });
  pay(s, v, why);
}

export async function onAt(ctx: Ctx, id: PlayerId, m: { roundId: number; back: number; x: number; y: number; a: number }): Promise<void> {
  const on = acting(ctx, m.roundId, (d) => lostOf(d) === id);
  if (!on || !inside(m) || !Number.isFinite(m.a)) return;
  const [s, i, d, v] = on;
  if (m.back !== v.back) return;
  const now = ctx.now();
  v.legs = Math.min(LEGS, v.legs + ((now - v.heardAt) / 1000) * PACE * 1.2);
  v.heardAt = now;
  const gone = apart(m, v.at);
  const barred = ctx.live.things.some((t) => t.kind === 'monster' && !v.gone.includes(t.id) && apart(m, t) < 0.3);
  if (gone > v.legs || barred || !clear(s.grid, v.at, m)) {
    v.back++;
    return tell(ctx, s, i, [{ what: 'snap', id: -1 }]);
  }
  v.legs -= gone;
  v.at = { x: m.x, y: m.y, a: m.a };
  const why: MazeWhy[] = [];
  befall(ctx, s, v, why);
  if (now - v.toldAt >= MAZE_LOST_MS) {
    v.toldAt = now;
    const { x, y, a } = v.at;
    for (const to of new Set([masterOf(d), ...(i === 0 ? s.watchers : [])])) ctx.send(to, { t: 'maze-lost', s: ctx.nextSeq(), d: { roundId: s.roundId, duo: i, x, y, a } });
  }
  const out = cellAt(v.at) === EXIT && apart(v.at, middle(EXIT)) < 0.4;
  if (out) {
    d.score = v.coins + (s.duos.some((o) => o.outAt !== null) ? 0 : FIRST_BONUS);
    d.outAt = now - s.startsAt;
    why.push({ what: 'out', id: -1 });
  }
  if (why.length > 0) tell(ctx, s, i, why);
  if (!out) return;
  if (!s.duos.some(walking)) return finish(ctx, s);
  s.endsAt = Math.min(s.endsAt, now + MAZE_LAST_MS);
  say(ctx, s);
  await ctx.setAlarm(nextDeadline(s));
}

export function onLight(ctx: Ctx, id: PlayerId, m: { roundId: number; x: number; y: number; up: boolean }): void {
  const on = acting(ctx, m.roundId, (d) => masterOf(d) === id);
  if (!on || !inside(m)) return;
  const [s, i, d, v] = on;
  // It comes down in the middle of a cell.
  v.light = m.up === true ? { x: m.x, y: m.y, up: true } : { ...middle(cellAt(m)), up: false };
  for (const to of new Set([lostOf(d), ...(i === 0 ? s.watchers : [])])) ctx.send(to, { t: 'maze-lit', s: ctx.nextSeq(), d: { roundId: s.roundId, duo: i, light: v.light } });
}

export function onHit(ctx: Ctx, id: PlayerId, m: { roundId: number; id: number; n: number }): void {
  const on = acting(ctx, m.roundId, (d) => d.ids.includes(id));
  if (!on || !Number.isInteger(m.n) || m.n < 1) return;
  const [s, i, d, v] = on;
  const t = ctx.live.things.find((q) => q.id === m.id && q.kind === 'monster');
  if (!t || v.gone.includes(t.id) || !v.met.includes(t.id) || !near(s.grid, v, t, REACH)) return;
  const now = ctx.now();
  const thumb = v.taps[d.ids.indexOf(id)]!;
  thumb.n = Math.min(TAPS_A_SECOND, thumb.n + ((now - thumb.at) / 1000) * TAPS_A_SECOND);
  thumb.at = now;
  const n = Math.min(m.n, Math.floor(thumb.n));
  if (n < 1) return;
  thumb.n -= n;
  const left = Math.max(0, (v.hp[t.id] ?? MONSTER_HP) - n);
  v.hp[t.id] = left;
  if (left > 0) return tell(ctx, s, i, [{ what: 'hit', id: t.id }]);
  v.gone.push(t.id);
  v.foe = null;
  tell(ctx, s, i, [{ what: 'dead', id: t.id }]);
}

export function onSeen(ctx: Ctx, id: PlayerId, m: { roundId: number; ids: number[] }): void {
  const on = acting(ctx, m.roundId, (d) => lostOf(d) === id);
  if (!on || !Array.isArray(m.ids)) return;
  const [s, i, , v] = on;
  const why: MazeWhy[] = [];
  for (const t of ctx.live.things) {
    if (!m.ids.includes(t.id)) continue;
    const at = whereIs(t, ctx.now() - s.startsAt);
    // A phone sees a little before or after the referee knows where it stands.
    if (apart(v.at, at) <= FAR + 1) meet(v, t.id, why);
  }
  if (why.length > 0) tell(ctx, s, i, why);
}

/** Whatever is due: duos given up, the round written down or over. */
export async function tick(ctx: Ctx): Promise<void> {
  let { s } = ctx.live;
  if (!s) {
    s = await ctx.load();
    if (!s || s.phase === 'done') return;
    ctx.live.s = s;
    ctx.live.things = mazeOf(s.seed).things;
    say(ctx, s);
    s.duos.forEach((_, i) => tell(ctx, s!, i, []));
  }
  const now = ctx.now();
  if (s.phase === 'done' || now < nextDeadline(s)) return;
  let changed = false;
  s.sides.forEach((v, i) => {
    const d = s!.duos[i]!;
    if (v.goneAt === null || !walking(d) || now < v.goneAt + MAZE_GONE_MS) return;
    d.left = true;
    changed = true;
  });
  if (!s.duos.some(walking) || now >= s.endsAt) return finish(ctx, s);
  if (changed) say(ctx, s);
  if (now >= s.saveAt) {
    s.saveAt = now + MAZE_SAVE_MS;
    await ctx.save(s);
  }
}

/** Somebody came or went. */
export async function onPresence(ctx: Ctx): Promise<void> {
  const { s } = ctx.live;
  if (!s || s.phase === 'done') return;
  const here = await ctx.connected();
  s.watchers = here.filter((id) => !s.duos.some((d) => d.ids.includes(id)));
  s.sides.forEach((v, i) => {
    const gone = s.duos[i]!.ids.some((id) => !here.includes(id));
    if (gone !== (v.goneAt !== null)) v.goneAt = gone ? ctx.now() : null;
  });
  await ctx.setAlarm(nextDeadline(s));
}

/** The round as it stands, for a phone that comes in. */
export async function show(ctx: Ctx, id: PlayerId): Promise<void> {
  const { s } = ctx.live;
  if (!s || s.phase === 'done') return;
  ctx.send(id, { t: 'maze', s: ctx.nextSeq(), d: toState(s) });
  tell(ctx, s, Math.max(0, s.duos.findIndex((d) => d.ids.includes(id))), [], id);
}

async function finish(ctx: Ctx, s: Maze): Promise<void> {
  if (s.phase === 'done') return;
  s.phase = 'done';
  s.duos.forEach((d, i) => {
    if (d.outAt !== null) return;
    d.score = s.sides[i]!.coins;
    d.way = wayLeft(s.grid, s.sides[i]!.at);
  });
  s.winners = victors(s.duos);
  await ctx.save(s);
  say(ctx, s);
}

/** Most coins among those out, then the first of them; nobody out, whoever was nearest. One duo alone has to get out. */
export function victors(duos: readonly MazeDuo[]): number[] {
  const all = duos.map((d, i) => ({ d, i })).filter(({ d }) => !d.left);
  const out = all.filter(({ d }) => d.outAt !== null);
  if (out.length > 0) return [out.sort((a, b) => b.d.score - a.d.score || a.d.outAt! - b.d.outAt!)[0]!.i];
  if (duos.length < 2) return [];
  const way = Math.min(CELLS, ...all.map(({ d }) => d.way));
  return all.filter(({ d }) => d.way === way).map(({ i }) => i);
}
