import {
  CLIMB_COUNTDOWN_MS,
  CLIMB_GONE_MS,
  CLIMB_MAX_PLAYERS,
  CLIMB_MIN_PLAYERS,
  CLIMB_ROUND_MS,
  CLIMB_SAVE_MS,
  type ClimbSide,
  type ClimbState,
  type ClimbWhy,
  type PlayerId,
  type ServerMessage,
} from '../shared/protocol';
import { enoughToStart } from '../shared/players';
import {
  ATTACK_FROM,
  COLS,
  DOWN_MS,
  FLAG,
  HALF,
  ROWS,
  SWAP_MS,
  WARN_MS,
  blockAt,
  cellsOf,
  duosOf,
  emptyBoard,
  fits,
  heightOf,
  kindAt,
  merged,
  normaliseTurn,
  settle,
  spawn,
  surface,
  sweep,
  walk,
  without,
  type Piece,
} from '../shared/climbDuo';

/**
 * Climb Duo's referee. Spec: docs/specs/games/climb-duo.md §6–§8
 *
 * The round is played in memory and written down every few seconds: between two
 * writes it is read from `live`, never from storage.
 */

export type Climb = ClimbState & {
  solo: boolean;
  saveAt: number;
  /** Per duo: since when one of its players is missing. */
  goneAt: (number | null)[];
};
export type Live = { s: Climb | null };

export type Ctx = {
  now(): number;
  random(): number;
  nextSeq(): number;
  broadcast(msg: ServerMessage): void;
  send(id: PlayerId, msg: ServerMessage): void;
  load(): Promise<Climb | null>;
  save(s: Climb): Promise<void>;
  setAlarm(at: number): Promise<void>;
  connected(): Promise<PlayerId[]>;
  live: Live;
};

const live = (d: ClimbSide): boolean => !d.out;
const swapping = (d: ClimbSide, now: number): boolean => now < d.swapUntil;
export const builderOf = (d: ClimbSide): PlayerId => d.ids[d.swapped && d.ids.length > 1 ? 1 : 0]!;
export const climberOf = (d: ClimbSide): PlayerId => d.ids[d.swapped || d.ids.length < 2 ? 0 : 1]!;

export function nextDeadline(s: Climb): number {
  if (s.phase === 'done') return Infinity;
  const at = [s.saveAt, s.endsAt];
  s.duos.forEach((d, i) => {
    if (!live(d)) return;
    if (d.downUntil > 0) at.push(d.downUntil);
    for (const h of d.hits) at.push(h.at);
    const gone = s.goneAt[i];
    if (gone != null) at.push(gone + CLIMB_GONE_MS);
  });
  return Math.min(...at);
}

export function toState(s: Climb): ClimbState {
  const { solo: _solo, saveAt: _saveAt, goneAt: _goneAt, ...wire } = s;
  return wire;
}
const say = (ctx: Ctx, s: Climb): void => ctx.broadcast({ t: 'climb', s: ctx.nextSeq(), d: toState(s) });
const tell = (ctx: Ctx, s: Climb, i: number, why: ClimbWhy[]): void =>
  ctx.broadcast({ t: 'climb-board', s: ctx.nextSeq(), d: { roundId: s.roundId, duo: i, side: s.duos[i]!, why } });

export async function startClimb(ctx: Ctx, roundId: number, ids: PlayerId[], solo: boolean, options: unknown): Promise<boolean> {
  if (!enoughToStart(ids.length, [CLIMB_MIN_PLAYERS, CLIMB_MAX_PLAYERS], solo) || (ids.length % 2 === 1 && !solo)) return false;
  const seed = 1 + Math.floor(ctx.random() * 0x7ffffffe);
  const startsAt = ctx.now() + CLIMB_COUNTDOWN_MS;
  const duos = duosOf(ids, normaliseTurn(options)).map((pair): ClimbSide => ({
    ids: pair, swapped: false, board: emptyBoard(), piece: spawn(seed, 0), rev: 0,
    climber: { x: COLS - 1, y: 0 }, k: 0, best: 0, downUntil: 0, swapUntil: 0, hits: [], out: false,
  }));
  const s: Climb = {
    roundId, phase: 'playing', seed, startsAt, endsAt: startsAt + CLIMB_ROUND_MS, duos, winners: [],
    solo, saveAt: startsAt + CLIMB_SAVE_MS, goneAt: duos.map(() => null),
  };
  ctx.live.s = s;
  await ctx.save(s);
  say(ctx, s);
  await ctx.setAlarm(nextDeadline(s));
  return true;
}

/** The duo of this player, if they may act in that role now. */
function acting(ctx: Ctx, id: PlayerId, roundId: number, role: (d: ClimbSide) => PlayerId): [Climb, number, ClimbSide] | null {
  const { s } = ctx.live;
  const now = ctx.now();
  if (!s || s.roundId !== roundId || s.phase !== 'playing' || now < s.startsAt) return null;
  const i = s.duos.findIndex((d) => live(d) && role(d) === id);
  const d = s.duos[i];
  return !d || swapping(d, now) ? null : [s, i, d];
}

const above = (s: Climb, d: ClimbSide): ReturnType<typeof cellsOf> => cellsOf(kindAt(s.seed, d.piece.n), d.piece);

/** The piece up out of the blocks that have moved into it. */
function clear(s: Climb, d: ClimbSide): void {
  while (!fits(d.board, above(s, d)) && d.piece.y < ROWS) d.piece.y++;
  if (!fits(d.board, above(s, d))) d.piece = spawn(s.seed, d.piece.n);
}

/** These rows gone, and everything that stood on them lower. */
function remove(s: Climb, d: ClimbSide, rows: number[]): void {
  Object.assign(d, without(d.board, rows, d.climber));
  d.hits = d.hits.map((h) => ({ ...h, rows: h.rows.filter((y) => !rows.includes(y)).map((y) => y - rows.filter((r) => r < y).length) }));
  d.rev++;
  clear(s, d);
  if (d.downUntil === 0) d.climber = surface(d.board, d.climber);
}

function squash(ctx: Ctx, s: Climb, d: ClimbSide): number {
  const row = d.climber.y;
  d.downUntil = ctx.now() + DOWN_MS;
  d.piece = spawn(s.seed, d.piece.n + 1);
  d.climber = settle(d.board, [], d.climber);
  remove(s, d, row < FLAG ? [row] : []);
  return row;
}

/** What follows from where the climber now stands: the swap, or the flag. */
function risen(ctx: Ctx, s: Climb, d: ClimbSide, why: ClimbWhy[]): boolean {
  const { x, y } = d.climber;
  // On the falling piece is not there yet.
  if (d.downUntil > 0 || (y > 0 && !blockAt(d.board, x, y - 1))) return false;
  d.best = Math.max(d.best, y);
  if (y >= FLAG) return true;
  if (y >= HALF && !d.swapped) {
    d.swapped = true;
    d.swapUntil = ctx.now() + SWAP_MS;
    d.piece = spawn(s.seed, d.piece.n);
    d.rev++;
    why.push({ what: 'swap', rows: [] });
  }
  return false;
}

/** The end of a move: tell what changed, and see whether it was the last. */
async function after(ctx: Ctx, s: Climb, i: number, why: ClimbWhy[], timed: boolean): Promise<void> {
  const d = s.duos[i]!;
  const won = risen(ctx, s, d, why);
  if (why.length > 0) tell(ctx, s, i, why);
  if (won) return finish(ctx, s, [i]);
  if (timed) await ctx.setAlarm(nextDeadline(s));
}

/** Where the climber and the piece are: the climber to all, a move of the piece to those who watch that duo. */
function now(ctx: Ctx, s: Climb, i: number, all: boolean): void {
  const d = s.duos[i]!;
  const msg: ServerMessage = { t: 'climb-now', s: ctx.nextSeq(), d: { roundId: s.roundId, duo: i, piece: d.piece, rev: d.rev, climber: d.climber, k: d.k } };
  if (all) ctx.broadcast(msg);
  else for (const id of new Set(d.ids)) ctx.send(id, msg);
}

const whole = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);

export async function onPiece(ctx: Ctx, id: PlayerId, m: { roundId: number; n: number; rev: number; x: number; y: number; r: number; lock: boolean }): Promise<void> {
  const on = acting(ctx, id, m.roundId, builderOf);
  if (!on) return;
  const [s, i, d] = on;
  if (m.n !== d.piece.n || m.rev !== d.rev) return;
  const kind = kindAt(s.seed, d.piece.n);
  const to: Piece = { n: m.n, x: m.x, y: m.y, r: m.r };
  const rests = whole(m.x) && whole(m.y) && whole(m.r) && m.r >= 0 && m.r < 4 && Math.abs(m.x) < 20 && m.y > -5
    // A turn may lift it by one.
    && m.y <= d.piece.y + 1 && fits(d.board, cellsOf(kind, to));
  if (!rests || (m.lock === true && fits(d.board, cellsOf(kind, { ...to, y: to.y - 1 })))) {
    d.rev++;
    return tell(ctx, s, i, []);
  }
  if (d.downUntil === 0) {
    const met = sweep(d.board, kind, d.piece, to, d.climber);
    if (!met) {
      const row = squash(ctx, s, d);
      return after(ctx, s, i, [{ what: 'squash', rows: [row] }], true);
    }
    const moved = met.x !== d.climber.x || met.y !== d.climber.y;
    d.climber = met;
    d.piece = to;
    if (m.lock !== true) return now(ctx, s, i, moved);
  } else {
    d.piece = to;
    if (m.lock !== true) return now(ctx, s, i, false);
  }

  const { board, full } = merged(d.board, kind, to);
  d.board = board;
  d.piece = spawn(s.seed, m.n + 1);
  d.rev++;
  const why: ClimbWhy[] = [{ what: 'lock', rows: full }];
  if (full.length > 0) remove(s, d, full);
  let hit = false;
  if (full.length >= ATTACK_FROM) {
    s.duos.forEach((o, j) => {
      const rows = Array.from({ length: heightOf(o.board) }, (_, y) => y).filter((y) => !o.hits.some((h) => h.rows.includes(y)));
      if (j === i || !live(o) || rows.length === 0) return;
      while (rows.length > full.length) rows.splice(Math.floor(ctx.random() * rows.length), 1);
      o.hits.push({ rows, at: ctx.now() + WARN_MS, by: i });
      hit = true;
      tell(ctx, s, j, [{ what: 'warn', rows }]);
    });
  }
  await after(ctx, s, i, why, hit);
}

export async function onStep(ctx: Ctx, id: PlayerId, roundId: number, k: unknown, dir: unknown): Promise<void> {
  const on = acting(ctx, id, roundId, climberOf);
  if (!on || !whole(k)) return;
  const [s, i, d] = on;
  if (k <= d.k || k > d.k + 1000) return;
  d.k = k;
  if (d.downUntil === 0 && (dir === 1 || dir === -1)) d.climber = walk(d.board, above(s, d), d.climber, dir);
  now(ctx, s, i, true);
  await after(ctx, s, i, [], false);
}

export async function onFree(ctx: Ctx, id: PlayerId, roundId: number): Promise<void> {
  const on = acting(ctx, id, roundId, builderOf);
  if (!on || on[2].downUntil > 0) return;
  const [s, i, d] = on;
  const row = squash(ctx, s, d);
  await after(ctx, s, i, [{ what: 'free', rows: [row] }], true);
}

/** Whatever is due: climbers back, rows taken, duos given up, the round written down or over. */
export async function tick(ctx: Ctx): Promise<void> {
  let { s } = ctx.live;
  if (!s) {
    s = await ctx.load();
    if (!s || s.phase === 'done') return;
    ctx.live.s = s;
    say(ctx, s);
  }
  const t = ctx.now();
  if (s.phase === 'done' || t < nextDeadline(s)) return;
  for (let i = 0; i < s.duos.length; i++) {
    const d = s.duos[i]!;
    if (!live(d)) continue;
    const why: ClimbWhy[] = [];
    if (d.downUntil > 0 && t >= d.downUntil) {
      d.downUntil = 0;
      d.climber = surface(d.board, d.climber);
      why.push({ what: 'back', rows: [] });
    }
    for (let h = d.hits.find((q) => t >= q.at); h; h = d.hits.find((q) => t >= q.at)) {
      const { rows } = h;
      d.hits = d.hits.filter((q) => q !== h);
      remove(s, d, rows);
      why.push({ what: 'attack', rows });
    }
    const gone = s.goneAt[i];
    if (gone != null && t >= gone + CLIMB_GONE_MS) {
      d.out = true;
      why.push({ what: 'out', rows: [] });
    }
    if (why.length === 0) continue;
    await after(ctx, s, i, why, false);
    if (ctx.live.s?.phase === 'done') return;
  }
  if (!s.duos.some(live) || t >= s.endsAt) {
    const left = s.duos.map((d, i) => ({ i, d })).filter(({ d }) => live(d));
    const top = Math.max(0, ...left.map(({ d }) => d.best));
    return finish(ctx, s, top === 0 ? [] : left.filter(({ d }) => d.best === top).map(({ i }) => i));
  }
  if (t >= s.saveAt) {
    s.saveAt = t + CLIMB_SAVE_MS;
    await ctx.save(s);
  }
}

/** Somebody came or went. */
export async function onPresence(ctx: Ctx): Promise<void> {
  const { s } = ctx.live;
  if (!s || s.phase === 'done') return;
  const here = await ctx.connected();
  let changed = false;
  s.duos.forEach((d, i) => {
    const gone = d.ids.some((id) => !here.includes(id));
    if (gone === (s.goneAt[i] != null)) return;
    s.goneAt[i] = gone ? ctx.now() : null;
    changed = true;
  });
  if (changed) await ctx.setAlarm(nextDeadline(s));
}

async function finish(ctx: Ctx, s: Climb, winners: number[]): Promise<void> {
  if (s.phase === 'done') return;
  s.phase = 'done';
  s.winners = winners;
  await ctx.save(s);
  say(ctx, s);
}
