import {
  CHAIN_BOOM_MS,
  CHAIN_COUNTDOWN_MS,
  CHAIN_IDLE_MS,
  CHAIN_LOOSE,
  CHAIN_MAX_PLAYERS,
  CHAIN_MIN_PLAYERS,
  CHAIN_SAVE_MS,
  type ChainState,
  type ChainThings,
  type PlayerId,
  type ServerMessage,
} from '../shared/protocol';
import { enoughToStart } from '../shared/players';
import {
  BONUS_TICKS,
  BOOM_SHARE,
  DT,
  FALL_SHARE,
  FOR_GOOD,
  HZ,
  MAGNET_REACH,
  SPIKE_SHARE,
  STILL,
  TALL,
  WIDE,
  arrived,
  coinRest,
  flyerOf,
  lineUp,
  lose,
  mapOf,
  newBody,
  placeOf,
  reach,
  step,
  takeOff,
  wayThrough,
  type Map2,
  type Stick,
} from '../shared/chained';

/**
 * Chained Coop's referee. Spec: docs/specs/games/chained-coop.md §6–§8
 *
 * It runs the physics itself, in memory, and writes the round down every few
 * seconds: everything between two writes is read from `live`, never from storage.
 */

export type Chained = ChainState & {
  solo: boolean;
  /** The last still platform somebody stood on. */
  haven: number;
  nextId: number;
  saveAt: number;
  movedAt: number;
};

type Asked = Stick & { tick: number };
/** What lives only in memory. */
export type Live = {
  s: Chained | null;
  map: Map2 | null;
  sticks: Stick[];
  /** Sticks that are for a tick still to come. */
  asked: Asked[][];
  heard: [tick: number, early: number][];
  boomAt: number[];
  things: ChainThings | null;
};
export const newLive = (): Live => ({ s: null, map: null, sticks: [], asked: [], heard: [], boomAt: [], things: null });

export type Ctx = {
  now(): number;
  random(): number;
  nextSeq(): number;
  broadcast(msg: ServerMessage): void;
  load(): Promise<Chained | null>;
  save(s: Chained): Promise<void>;
  setAlarm(at: number): Promise<void>;
  connected(): Promise<PlayerId[]>;
  /** Start or stop calling `beat`. */
  run(on: boolean): void;
  live: Live;
};

/** Sticks are kept for a tick at most this far off. */
const AHEAD = HZ / 2;
/** One beat never runs more than this, however long the room was held up. */
const MOST = HZ;
/** Ticks a thrown coin flies, and how long its owner cannot take it back. */
const FLIGHT = 24;
const OWN = HZ;

export const nextDeadline = (s: Chained): number => (s.phase === 'done' ? Infinity : s.saveAt);

export function toState(s: Chained): ChainState {
  const { solo: _solo, haven: _haven, nextId: _nextId, saveAt: _saveAt, movedAt: _movedAt, ...wire } = s;
  return wire;
}

const say = (ctx: Ctx, s: Chained): void => ctx.broadcast({ t: 'chained', s: ctx.nextSeq(), d: toState(s) });
const nothing = (roundId: number): ChainThings => ({ roundId, got: [], prizes: [], loose: [], boom: [], fell: false });
const things = (ctx: Ctx, s: Chained): ChainThings => (ctx.live.things ??= nothing(s.roundId));

function wake(ctx: Ctx, s: Chained): void {
  Object.assign(ctx.live, newLive(), {
    s,
    map: mapOf(s.seed),
    sticks: s.ids.map(() => STILL),
    asked: s.ids.map(() => []),
    heard: s.ids.map(() => [0, 0]),
    boomAt: s.ids.map(() => 0),
  });
  ctx.run(true);
}

export async function startChained(ctx: Ctx, roundId: number, ids: PlayerId[], solo: boolean): Promise<boolean> {
  if (!enoughToStart(ids.length, [CHAIN_MIN_PLAYERS, CHAIN_MAX_PLAYERS], solo)) return false;
  let seed = 1;
  // Every map tried so far had a way through; one that has none is never played.
  for (let i = 0; i < 5; i++) {
    seed = 1 + Math.floor(ctx.random() * 0x7ffffffe);
    if (wayThrough(mapOf(seed)) !== null) break;
  }
  const bodies = ids.map(() => newBody(0, 0));
  lineUp(mapOf(seed), bodies, 0);
  const startsAt = ctx.now() + CHAIN_COUNTDOWN_MS;
  const s: Chained = {
    roundId, phase: 'playing', seed, startsAt, ids: [...ids], tick: 0, bodies, taken: [], prizes: [], loose: [],
    solo: solo || ids.length < 2, haven: 0, nextId: CHAIN_LOOSE, saveAt: startsAt + CHAIN_SAVE_MS, movedAt: startsAt,
  };
  wake(ctx, s);
  await ctx.save(s);
  say(ctx, s);
  await ctx.setAlarm(nextDeadline(s));
  return true;
}

const playing = (ctx: Ctx, id: PlayerId, roundId: number): [Chained, number] | null => {
  const { s } = ctx.live;
  if (!s || s.roundId !== roundId || s.phase !== 'playing' || ctx.now() < s.startsAt) return null;
  const who = s.ids.indexOf(id);
  if (who < 0) return null;
  s.movedAt = ctx.now();
  return [s, who];
};

export function onStick(ctx: Ctx, id: PlayerId, roundId: number, tick: unknown, x: unknown, up: unknown, down?: unknown): void {
  const on = playing(ctx, id, roundId);
  if (!on || typeof tick !== 'number' || !Number.isInteger(tick)) return;
  const [s, who] = on;
  const early = tick - s.tick;
  ctx.live.heard[who] = [tick, Math.max(-999, Math.min(999, early))];
  const list = ctx.live.asked[who]!;
  if (list.length > 40) return;
  list.push({ tick: Math.min(s.tick + AHEAD, tick), x: x === 1 ? 1 : x === -1 ? -1 : 0, up: up === true, down: down === true });
}

/** Coins thrown out of a player, two or three cells to one side or the other. */
function throwCoins(ctx: Ctx, s: Chained, who: number, n: number, x: number, y: number): void {
  const b = s.bodies[who]!;
  const map = ctx.live.map!;
  for (let i = 0; i < Math.min(n, 200) && b.coins > 0; i++) {
    b.coins--;
    const way = ctx.random() < 0.5 ? -1 : 1;
    const to = coinRest(map, x + way * (2 + ctx.random()), y + 0.5);
    const coin = { ...to, id: s.nextId++, fx: Math.round(x * 100) / 100, fy: Math.round((y + 0.6) * 100) / 100, at: s.tick, by: who };
    s.loose.push(coin);
    things(ctx, s).loose.push(coin);
  }
}

export function onEmpty(ctx: Ctx, id: PlayerId, roundId: number): void {
  const on = playing(ctx, id, roundId);
  if (!on) return;
  const [s, who] = on;
  throwCoins(ctx, s, who, 1, s.bodies[who]!.x, s.bodies[who]!.y);
}

/** Where a player could come back among the others: standing by one, within reach of those they are tied to. */
function amongOthers(map: Map2, s: Chained, who: number): { x: number; y: number; on: number } | null {
  const { bodies } = s;
  if (bodies.length === 1) {
    const p = map.platforms[s.haven]!;
    return { x: p.x + p.w / 2, y: p.y, on: s.haven };
  }
  let best: { x: number; y: number; on: number } | null = null;
  let score = Infinity;
  for (let j = 0; j < bodies.length; j++) {
    const o = bodies[j]!;
    const p = map.platforms[o.on];
    if (j === who || o.away || !p) continue;
    const at = placeOf(p, s.tick);
    for (const dx of [0, -0.9, 0.9, -1.8, 1.8]) {
      const x = o.x + dx;
      if (x < at.x + 0.3 || x > at.x + p.w - 0.3) continue;
      const across = x - at.x;
      if (p.spikes && across > p.spikes[0] - 0.8 && across < p.spikes[1] + 0.8) continue;
      let far = 0;
      for (const k of [who - 1, who + 1]) {
        const n = bodies[k];
        if (n) far = Math.max(far, Math.hypot(n.x - x, n.y - at.y) / reach(bodies, Math.min(who, k)));
      }
      if (far > 1) continue;
      // A still and harmless platform first, then the middle of the others.
      const worth = (p.rest ? 0 : 2) + far + Math.abs(dx) * 0.05;
      if (worth < score) [score, best] = [worth, { x, y: at.y, on: o.on }];
    }
  }
  return best;
}

export function onBoom(ctx: Ctx, id: PlayerId, roundId: number): void {
  const on = playing(ctx, id, roundId);
  if (!on) return;
  const [s, who] = on;
  if (ctx.now() < ctx.live.boomAt[who]!) return;
  ctx.live.boomAt[who] = ctx.now() + CHAIN_BOOM_MS;
  const b = s.bodies[who]!;
  const spot = flyerOf(s.bodies) >= 0 ? null : amongOthers(ctx.live.map!, s, who);
  things(ctx, s).boom.push([who, spot !== null]);
  if (!spot) return;
  throwCoins(ctx, s, who, lose(b.coins, BOOM_SHARE), b.x, b.y);
  Object.assign(b, { x: spot.x, y: spot.y, vx: 0, vy: 0, on: spot.on, reel: 0 });
}

function pickUp(ctx: Ctx, s: Chained, map: Map2, gone: Set<number>): void {
  const { bodies } = s;
  const touches = (who: number, x: number, y: number): boolean => {
    const b = bodies[who]!;
    const magnet = b.bonus === 'magnet' ? MAGNET_REACH : 0;
    const [dx, dy] = [x - b.x, y - (b.y + TALL / 2)];
    if (magnet > 0) return Math.hypot(dx, dy) < magnet;
    return Math.abs(dx) < WIDE / 2 + 0.3 && Math.abs(dy) < TALL / 2 + 0.3;
  };
  const taker = (x: number, y: number, but = -1): number => {
    let best = -1;
    let near = Infinity;
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i]!;
      const d = Math.hypot(x - b.x, y - b.y);
      if (i !== but && !b.away && d < near && touches(i, x, y)) [near, best] = [d, i];
    }
    return best;
  };
  map.coins.forEach((coin, k) => {
    if (gone.has(k)) return;
    const who = taker(coin.x, coin.y);
    if (who < 0) return;
    gone.add(k);
    s.taken.push(k);
    bodies[who]!.coins++;
    things(ctx, s).got.push([k, who]);
  });
  s.loose = s.loose.filter((coin) => {
    const age = s.tick - coin.at;
    if (age < FLIGHT) return true;
    const who = taker(coin.x, coin.y, age < FLIGHT + OWN ? coin.by : -1);
    if (who < 0) return true;
    bodies[who]!.coins++;
    things(ctx, s).got.push([coin.id, who]);
    return false;
  });
  map.prizes.forEach((prize, k) => {
    if (s.prizes.includes(k) || flyerOf(bodies) >= 0) return;
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i]!;
      if (b.away || Math.abs(prize.x - b.x) > 0.8 || Math.abs(prize.y - (b.y + 0.45)) > 0.9) continue;
      if (prize.bonus === 'jetpack') {
        if (!takeOff(map, bodies, i)) return;
      } else {
        b.bonus = prize.bonus;
        b.until = FOR_GOOD.includes(prize.bonus) ? 0 : s.tick + BONUS_TICKS;
      }
      s.prizes.push(k);
      things(ctx, s).prizes.push([k, i]);
      return;
    }
  });
}

function comeBack(ctx: Ctx, s: Chained, map: Map2): void {
  s.bodies.forEach((b, i) => throwCoins(ctx, s, i, lose(b.coins, FALL_SHARE), b.x, b.y + 4));
  lineUp(map, s.bodies, s.haven);
  things(ctx, s).fell = true;
}

/** The world up to now, and what the phones need of it. */
export function beat(ctx: Ctx): boolean {
  const { s, map, sticks, asked, heard } = ctx.live;
  if (!s || !map || s.phase === 'done') return false;
  const now = ctx.now();
  const due = Math.floor((now - s.startsAt) / 1000 / DT);
  if (due <= s.tick) return false;
  if (due - s.tick > MOST) {
    // Held up: the clock is set back rather than the world run at a stroke.
    s.startsAt = now - s.tick * DT * 1000;
    say(ctx, s);
    return false;
  }
  const gone = new Set(s.taken);
  let over = false;
  while (s.tick < due && !over) {
    asked.forEach((list, i) => {
      while (list.length > 0 && list[0]!.tick <= s.tick) {
        const { tick: _tick, ...stick } = list.shift()!;
        sticks[i] = stick;
      }
    });
    for (const e of step(map, s, sticks)) {
      if (e.what === 'rest') s.haven = Math.max(s.haven, e.at);
      if (e.what === 'spike') {
        const b = s.bodies[e.who]!;
        throwCoins(ctx, s, e.who, lose(b.coins, SPIKE_SHARE), b.x, b.y);
      }
      if (e.what === 'lost') comeBack(ctx, s, map);
    }
    pickUp(ctx, s, map, gone);
    over = arrived(map, s);
  }
  if (ctx.live.things) ctx.broadcast({ t: 'chain-things', s: ctx.nextSeq(), d: ctx.live.things });
  ctx.live.things = null;
  ctx.broadcast({
    t: 'chain-bodies', s: ctx.nextSeq(),
    d: { roundId: s.roundId, tick: s.tick, bodies: s.bodies.map(short), sticks: sticks.map((k, i) => [k.x, k.up ? 1 : k.down ? -1 : 0, ...heard[i]!]) },
  });
  return over;
}

const round = (v: number): number => Math.round(v * 1e4) / 1e4;
const short = (b: Chained['bodies'][number]): Chained['bodies'][number] => ({ ...b, x: round(b.x), y: round(b.y), vx: round(b.vx), vy: round(b.vy), reel: round(b.reel) });

/** What the room calls some 15 times a second. */
export async function onBeat(ctx: Ctx): Promise<void> {
  if (beat(ctx) && ctx.live.s) await finish(ctx, ctx.live.s);
}

/** Every few seconds: write the round down, see who is there; and start again after a sleep. */
export async function tick(ctx: Ctx): Promise<void> {
  let { s } = ctx.live;
  if (!s) {
    s = await ctx.load();
    if (!s || s.phase === 'done') return;
    s.startsAt = Math.max(s.startsAt, ctx.now() - s.tick * DT * 1000);
    wake(ctx, s);
    say(ctx, s);
  }
  if (s.phase === 'done' || ctx.now() < nextDeadline(s)) return;
  const here = await ctx.connected();
  s.bodies.forEach((b, i) => {
    b.away = !here.includes(s.ids[i]!);
  });
  if (s.bodies.every((b) => b.away) || ctx.now() - s.movedAt > CHAIN_IDLE_MS) return finish(ctx, s);
  s.saveAt = ctx.now() + CHAIN_SAVE_MS;
  await ctx.save(s);
}

/** A phone gone no longer weighs on the others; one that is back plays on. */
export async function onPresence(ctx: Ctx): Promise<void> {
  const { s } = ctx.live;
  if (!s || s.phase === 'done') return;
  const here = await ctx.connected();
  s.bodies.forEach((b, i) => {
    b.away = !here.includes(s.ids[i]!);
    if (b.away) ctx.live.sticks[i] = STILL;
  });
}

async function finish(ctx: Ctx, s: Chained): Promise<void> {
  if (s.phase === 'done') return;
  s.phase = 'done';
  ctx.run(false);
  await ctx.save(s);
  say(ctx, s);
}
