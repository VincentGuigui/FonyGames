import {
  MERGE_COUNTDOWN_MS,
  MERGE_BOT_ID,
  MERGE_CRESCENDO_LEVELS,
  MERGE_HIGHLANDER_ROUNDS,
  MERGE_MALUS_COOLDOWN_MS,
  MERGE_MALUS_FROM,
  MERGE_MALUS_KEPT,
  MERGE_MALUS_KINDS,
  MERGE_MALUS_STOCK,
  MERGE_MAX_PLAYERS,
  MERGE_MIN_PLAYERS,
  MERGE_RACE_CAP_MS,
  MERGE_REPORT_GRACE_MS,
  MERGE_ROUND_GRACE_MS,
  type MergeEntry,
  type MergeMalus,
  type MergeMode,
  type MergeRushState,
  type MergeSeries,
  type MergeStock,
  type PlayerId,
  type ServerMessage,
} from '../shared/protocol';
import { enoughToStart } from '../shared/players';
import {
  bestLevel,
  compareEntries,
  crescendoPuzzle,
  hasWon,
  highlanderPuzzle,
  isBoard,
  malusTargets,
  mass,
  maxMass,
  maxMoves,
  maxScore,
  normaliseMergeOptions,
  roundMsFor,
  startBoard,
  tilesLeft,
} from '../shared/merge';

/**
 * Double Fusion. Spec: docs/specs/games/double-fusion.md
 *
 * The moves happen on the phones. This file owns the seed, the starting board,
 * the clock and the winner, and the bound on what a phone claims about its own
 * board (spec §8). A race and Highlander are won outright by the first phone
 * whose accepted board meets the goal, and Crescendo by the first to finish every
 * level; otherwise a round ends on its clock.
 */

export type MergeRush = {
  roundId: number;
  startsAt: number;
  /** The last moment a report is waited for. */
  endsAt: number;
  seed: number;
  mode: MergeMode;
  target: number;
  roundMs: number;
  start: number[];
  boards: Record<PlayerId, MergeEntry>;
  /** Players who left: no longer waited for, but their last board stands. */
  gone: PlayerId[];
  solo: boolean;
  winner: PlayerId | null;
  phase: 'playing' | 'done';
  /** Aggressive race (spec §3.1). */
  aggressive: boolean;
  baby: boolean;
  /** Admin solo test: a local bot is the rival, and maluses may go to it. */
  bot: boolean;
  /** Highlander is a series: which, the round being played (`startsAt`, `start`
   *  and `endsAt` are that round's), how many there are (0 = endless), how the
   *  last one ended, and when the series opened (the cap counts from it). */
  series: MergeSeries;
  round: number;
  rounds: number;
  last: { round: number; winner: PlayerId | null } | null;
  openedAt: number;
  maluses: MergeMalus[];
  malusSeq: number;
  stockSeq: number;
  /** Per player: big merges counted so far, maluses unlocked and not yet sent,
   *  when they may send the next, and the mass `add` maluses have dropped on
   *  their board — which the bound allows. */
  fusions: Record<PlayerId, number>;
  stock: Record<PlayerId, MergeStock[]>;
  readyAt: Record<PlayerId, number>;
  dropped: Record<PlayerId, number>;
  lastTarget: PlayerId | null;
};

export type Ctx = {
  now(): number;
  nextSeq(): number;
  broadcast(msg: ServerMessage): void;
  load(): Promise<MergeRush | null>;
  save(s: MergeRush): Promise<void>;
  setAlarm(at: number): Promise<void>;
  random(): number;
};

export function nextDeadline(s: MergeRush): number {
  return s.phase === 'playing' ? s.endsAt : Infinity;
}

/** How long a round can honestly run, ms after its start. */
function playable(s: Pick<MergeRush, 'roundMs'>): number {
  return s.roundMs > 0 ? s.roundMs : MERGE_RACE_CAP_MS;
}

export async function startMergeRush(
  ctx: Ctx,
  roundId: number,
  connected: PlayerId[],
  rawOptions: unknown,
  solo = false,
): Promise<boolean> {
  if (!enoughToStart(connected.length, [MERGE_MIN_PLAYERS, MERGE_MAX_PLAYERS], solo)) return false;

  const { mode, target, aggressive, baby, series } = normaliseMergeOptions(rawOptions);
  const seed = Math.floor(ctx.random() * 0x1_0000_0000) >>> 0;
  const startsAt = ctx.now() + MERGE_COUNTDOWN_MS;
  const roundMs = roundMsFor(mode);
  const begin =
    mode === 'highlander' ? highlanderPuzzle(seed, 1) : mode === 'crescendo' ? crescendoPuzzle(seed, 1).board : startBoard(seed);
  const boards: Record<PlayerId, MergeEntry> = {};
  // Seeded with the starting board, so a thumbnail exists before its owner moves.
  for (const id of connected) boards[id] = { board: [...begin], score: 0, moves: 0, over: false };

  const s: MergeRush = {
    roundId,
    startsAt,
    endsAt: startsAt + playable({ roundMs }) + (mode === 'highlander' ? MERGE_ROUND_GRACE_MS : MERGE_REPORT_GRACE_MS),
    seed,
    mode,
    target,
    roundMs,
    start: [...begin],
    boards,
    gone: [],
    solo: solo || connected.length <= 1,
    winner: null,
    phase: 'playing',
    aggressive,
    baby,
    bot: solo && aggressive,
    series,
    round: 1,
    rounds: mode === 'highlander' && series === 'ten' ? MERGE_HIGHLANDER_ROUNDS : 0,
    last: null,
    openedAt: startsAt,
    maluses: [],
    malusSeq: 0,
    stockSeq: 0,
    fusions: {},
    stock: {},
    readyAt: {},
    dropped: {},
    lastTarget: null,
  };

  await ctx.save(s);
  broadcast(ctx, s);
  await ctx.setAlarm(nextDeadline(s));
  return true;
}

function whole(n: unknown): number {
  return typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
}

/**
 * One phone's board. Score and moves are **clipped** to what the rules allow and
 * never go down; a board that cannot exist is ignored and the last one kept.
 * Once a phone says it is over, it stays over. In Highlander nothing ever
 * spawns, so a board is only believed if it holds exactly the mass it started with.
 */
export async function onMergeBoard(
  ctx: Ctx,
  playerId: PlayerId,
  roundId: number,
  board: unknown,
  score: unknown,
  moves: unknown,
  over: unknown,
  level?: unknown,
  fusions?: unknown,
  round?: unknown,
): Promise<void> {
  const s = await ctx.load();
  if (!s || s.roundId !== roundId || s.phase !== 'playing') return;
  const e = s.boards[playerId];
  if (!e || e.over) return;
  // A Highlander report is about one round; a late one from the last round is no news.
  if (s.mode === 'highlander' && (whole(round) || 1) !== s.round) return;

  const elapsed = Math.min(Math.max(0, ctx.now() - s.startsAt), playable(s));
  if (s.mode === 'crescendo') {
    await onCrescendo(ctx, s, playerId, e, board, moves, level, elapsed);
    return;
  }
  const startMass = mass(s.start);
  const m = Math.max(e.moves, Math.min(whole(moves), maxMoves(elapsed)));
  const fixed = s.mode === 'highlander';

  // Against the bot there is nobody to cheat — and its maluses land on the phone,
  // which the referee does not see — so only the shape of the board is checked.
  const allowed = s.bot ? Infinity : maxMass(startMass, m) + ((s.dropped ?? {})[playerId] ?? 0);
  if (isBoard(board) && (fixed ? mass(board) === startMass : mass(board) <= allowed)) e.board = board;
  e.moves = m;
  e.score = Math.max(e.score, Math.min(whole(score), maxScore(startMass, fixed ? 0 : m)));
  // In a series a puzzle ends by the referee's clock or a solve, never by a phone saying it is done.
  e.over = s.mode !== 'highlander' && over === true;
  if (s.aggressive && (!s.solo || s.bot)) unlock(ctx, s, playerId, whole(fusions));

  if (hasWon(s.mode, s.target, e.board)) {
    if (s.mode === 'highlander') {
      e.wins = (e.wins ?? 0) + 1;
      e.winMs = (e.winMs ?? 0) + Math.max(0, ctx.now() - s.startsAt);
      await endRound(ctx, s, playerId);
      return;
    }
    await finish(ctx, s, playerId);
    return;
  }
  if (everyoneDone(s)) {
    await finish(ctx, s);
    return;
  }
  await ctx.save(s);
  broadcast(ctx, s);
}

/**
 * A Crescendo report is about one level: the one this player is on. Its board
 * is believed only if it holds exactly that level's mass — nothing spawns — and
 * a board down to one tile finishes the level. Levels count one at a time, so
 * a phone cannot skip ahead, and the fifteenth wins the round outright.
 */
async function onCrescendo(
  ctx: Ctx,
  s: MergeRush,
  playerId: PlayerId,
  e: MergeEntry,
  board: unknown,
  moves: unknown,
  level: unknown,
  elapsed: number,
): Promise<void> {
  const done = e.level ?? 0;
  const on = whole(level);
  if (on !== done + 1 || on > MERGE_CRESCENDO_LEVELS) return;
  if (!isBoard(board) || mass(board) !== mass(crescendoPuzzle(s.seed, on).board)) return;

  e.moves = Math.max(e.moves, Math.min(whole(moves), maxMoves(elapsed)));
  e.board = board;
  if (tilesLeft(board) === 1) {
    e.level = on;
    e.score = on;
    e.levelMs = Math.max(0, ctx.now() - s.startsAt);
    if (on === MERGE_CRESCENDO_LEVELS) {
      e.over = true;
      await finish(ctx, s, playerId);
      return;
    }
    // What the strip shows until their next report: the level they are now on.
    e.board = [...crescendoPuzzle(s.seed, on + 1).board];
  }
  await ctx.save(s);
  broadcast(ctx, s);
}

/**
 * New big merges unlock maluses (spec §3.1), each of a kind drawn here — only
 * if the board they came with holds such a tile. A player holds at most
 * `MERGE_MALUS_STOCK`; one unlocked past that is lost.
 */
function unlock(ctx: Ctx, s: MergeRush, player: PlayerId, fusions: number): void {
  const before = s.fusions[player] ?? 0;
  if (fusions <= before) return;
  s.fusions[player] = fusions;
  const e = s.boards[player];
  if (!e || bestLevel(e.board) < MERGE_MALUS_FROM || ctx.now() < s.startsAt) return;
  const stock = (s.stock[player] ??= []);
  for (let n = fusions - before; n > 0 && stock.length < MERGE_MALUS_STOCK; n--) {
    s.stockSeq += 1;
    stock.push({ id: s.stockSeq, kind: MERGE_MALUS_KINDS[Math.floor(ctx.random() * MERGE_MALUS_KINDS.length)] ?? 'add' });
  }
}

function playing(s: MergeRush): PlayerId[] {
  const real = Object.keys(s.boards).filter((id) => !s.gone.includes(id) && !s.boards[id]?.over);
  return s.bot ? [...real, MERGE_BOT_ID] : real;
}

/**
 * A player sends one of their unlocked maluses to a rival. Refused if they do
 * not hold it, if their last one went less than `MERGE_MALUS_COOLDOWN_MS` ago,
 * or if the rival may not take it (`malusTargets`). A player who is stuck can
 * still send what they hold.
 */
export async function onMergeMalus(ctx: Ctx, from: PlayerId, roundId: number, id: unknown, to: unknown): Promise<void> {
  const s = await ctx.load();
  if (!s || s.roundId !== roundId || s.phase !== 'playing' || !s.aggressive || (s.solo && !s.bot)) return;
  if (s.gone.includes(from) || !(from in s.boards)) return;
  const stock = s.stock[from] ?? [];
  const at = stock.findIndex((m) => m.id === id);
  if (at < 0 || typeof to !== 'string') return;
  const now = ctx.now();
  if (now < (s.readyAt[from] ?? 0)) return;
  if (!malusTargets(playing(s), from, s.lastTarget).includes(to)) return;

  const kind = (stock[at] as MergeStock).kind;
  stock.splice(at, 1);
  const exp = kind === 'add' ? 1 + Math.floor(ctx.random() * 3) : 0;
  if (kind === 'add') s.dropped[to] = (s.dropped[to] ?? 0) + 2 ** exp;
  s.readyAt[from] = now + MERGE_MALUS_COOLDOWN_MS;
  s.lastTarget = to;
  s.malusSeq += 1;
  s.maluses = [...s.maluses, { id: s.malusSeq, kind, from, to, r: ctx.random(), exp }].slice(-MERGE_MALUS_KEPT);
  await ctx.save(s);
  broadcast(ctx, s);
}

function everyoneDone(s: MergeRush): boolean {
  return Object.entries(s.boards).every(([id, e]) => e.over || s.gone.includes(id));
}

export async function tick(ctx: Ctx): Promise<boolean> {
  const s = await ctx.load();
  if (!s || s.phase !== 'playing') return false;
  if (ctx.now() < s.endsAt) return false;
  // A Highlander puzzle nobody solved in time ends the round with no winner.
  if (s.mode === 'highlander') await endRound(ctx, s, null);
  else await finish(ctx, s);
  return true;
}

/**
 * A Highlander round is over: solved by `winner`, or by nobody before its clock.
 * Ten rounds end the series, and so does the first puzzle that goes unsolved in
 * an endless one, and the 30 min cap on either; otherwise the next puzzle is
 * dealt to everyone, with its own countdown.
 */
async function endRound(ctx: Ctx, s: MergeRush, winner: PlayerId | null): Promise<void> {
  s.last = { round: s.round, winner };
  const now = ctx.now();
  const done = (s.rounds > 0 && s.round >= s.rounds) || (s.rounds === 0 && winner === null) || now >= s.openedAt + MERGE_RACE_CAP_MS;
  if (done) {
    await finish(ctx, s);
    return;
  }
  s.round += 1;
  s.startsAt = now + MERGE_COUNTDOWN_MS;
  s.endsAt = s.startsAt + s.roundMs + MERGE_ROUND_GRACE_MS;
  s.start = [...highlanderPuzzle(s.seed, s.round)];
  for (const e of Object.values(s.boards)) {
    e.board = [...s.start];
    e.moves = 0;
    e.score = 0;
  }
  await ctx.save(s);
  broadcast(ctx, s);
  await ctx.setAlarm(nextDeadline(s));
}

/** Their board and score stay and can still win; they stop holding the round open. */
export async function onPlayerGone(ctx: Ctx, playerId: PlayerId): Promise<void> {
  const s = await ctx.load();
  if (!s || s.phase !== 'playing') return;
  if (!(playerId in s.boards) || s.gone.includes(playerId)) return;
  s.gone.push(playerId);
  if (everyoneDone(s)) {
    await finish(ctx, s);
    return;
  }
  await ctx.save(s);
  broadcast(ctx, s);
}

/**
 * There is always a winner, solo included: the phone that met the goal first,
 * or else whoever is ahead by the mode's own measure (`compareEntries`), with a
 * dead heat going to whoever joined first.
 */
async function finish(ctx: Ctx, s: MergeRush, outright: PlayerId | null = null): Promise<void> {
  let winner: PlayerId | null = outright;
  if (winner === null) {
    const ahead = compareEntries(s.mode);
    let best: MergeEntry | null = null;
    for (const [id, e] of Object.entries(s.boards)) {
      if (best === null || ahead(e, best) < 0) {
        winner = id;
        best = e;
      }
    }
  }
  s.phase = 'done';
  s.winner = winner;
  await ctx.save(s);
  broadcast(ctx, s);
}

export function toState(s: MergeRush): MergeRushState {
  const boards: Record<PlayerId, MergeEntry> = {};
  for (const [id, e] of Object.entries(s.boards)) boards[id] = { ...e, board: [...e.board] };
  return {
    roundId: s.roundId,
    phase: s.phase,
    startsAt: s.startsAt,
    endsAt: s.endsAt,
    seed: s.seed,
    mode: s.mode,
    target: s.target,
    roundMs: s.roundMs,
    start: [...s.start],
    boards,
    solo: s.solo,
    winner: s.winner,
    // A round saved before aggressive races existed has neither.
    aggressive: s.aggressive === true,
    baby: s.baby === true,
    bot: s.bot === true,
    series: s.series ?? 'ten',
    round: s.round ?? 1,
    rounds: s.rounds ?? 0,
    last: s.last ?? null,
    maluses: (s.maluses ?? []).map((m) => ({ ...m })),
    stock: Object.fromEntries(Object.entries(s.stock ?? {}).map(([id, list]) => [id, list.map((m) => ({ ...m }))])),
    readyAt: { ...(s.readyAt ?? {}) },
    lastTarget: s.lastTarget ?? null,
  };
}

function broadcast(ctx: Ctx, s: MergeRush): void {
  ctx.broadcast({ t: 'double-fusion', s: ctx.nextSeq(), d: toState(s) });
}
