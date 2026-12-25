import { ORBI_COUNTDOWN_MS, ORBI_COOP_MIN_PLAYERS, ORBI_MAX_PLAYERS, ORBI_MIN_PLAYERS, type OrbiState, type PlayerId, type ServerMessage } from '../shared/protocol';
import { enoughToStart } from '../shared/players';
import { FIGURE, ORBI_ROUND_MS, firstBoard, mayTurn, normaliseOrbiEndless, normaliseOrbiMode, play, undoOf, type Act, type Board, type Turn } from '../shared/orbicube';

/**
 * Orbicube's referee. Spec: docs/specs/games/orbicube.md §6–§8
 *
 * It holds every board and replays each turn on it, in the order they arrive:
 * one board per player in `race`, one for the room in `coop`.
 */

export type Orbicube = OrbiState;

export type Ctx = {
  now(): number;
  nextSeq(): number;
  broadcast(msg: ServerMessage): void;
  load(): Promise<Orbicube | null>;
  save(s: Orbicube): Promise<void>;
  setAlarm(at: number): Promise<void>;
  random(): number;
  connected(): Promise<PlayerId[]>;
};

/** Turns made in the last instant still have to arrive. */
const SLACK_MS = 400;

export const nextDeadline = (s: Orbicube): number => (s.phase === 'done' || s.endsAt === null ? Infinity : s.endsAt + SLACK_MS);

function broadcast(ctx: Ctx, s: Orbicube): void {
  ctx.broadcast({ t: 'orbicube', s: ctx.nextSeq(), d: s });
}

export async function startOrbicube(ctx: Ctx, roundId: number, connected: PlayerId[], solo = false, options?: unknown): Promise<boolean> {
  const mode = normaliseOrbiMode(options);
  if (!enoughToStart(connected.length, [mode === 'coop' ? ORBI_COOP_MIN_PLAYERS : ORBI_MIN_PLAYERS, ORBI_MAX_PLAYERS], solo)) return false;
  const before = await ctx.load();
  const seed = Math.floor(ctx.random() * 2 ** 31);
  const startsAt = ctx.now() + ORBI_COUNTDOWN_MS;
  const s: Orbicube = {
    roundId,
    phase: 'playing',
    mode,
    seed,
    startsAt,
    endsAt: normaliseOrbiEndless(options) ? null : startsAt + ORBI_ROUND_MS,
    seats: [...connected],
    boards: (mode === 'coop' ? [0] : connected).map(() => firstBoard(seed)),
    acks: connected.map(() => 0),
    last: null,
    best: before?.best ?? 0,
    solo: solo || connected.length < 2,
    winner: null,
  };
  await ctx.save(s);
  broadcast(ctx, s);
  await ctx.setAlarm(nextDeadline(s));
  return true;
}

/** One act on a board. `n` numbers what one phone sends, so a turn sent again counts once. */
async function onMove(ctx: Ctx, id: PlayerId, roundId: number, n: unknown, on: unknown, act: Act): Promise<void> {
  const s = await ctx.load();
  const now = ctx.now();
  if (!s || s.roundId !== roundId || s.phase !== 'playing' || now < s.startsAt || now > nextDeadline(s)) return;
  const seat = s.seats.indexOf(id);
  const ack = s.acks[seat];
  if (ack === undefined || typeof n !== 'number' || !Number.isInteger(n) || n <= ack) return;
  s.acks[seat] = n;
  const at = s.mode === 'coop' ? 0 : seat;
  const board = s.boards[at] as Board;
  // Refused or for a puzzle already solved: still answered, so the phone drops it.
  const turned: Turn | null = act === 'reset' ? null : act === 'undo' ? undoOf(board) : act;
  const allowed =
    board.solved === on &&
    (turned !== null || act === 'reset') &&
    (turned === null || s.mode === 'race' || mayTurn(s.seats, await ctx.connected(), id, (FIGURE[turned.ring] as { family: number }).family));
  if (allowed) {
    s.boards[at] = play(s.seed, board, act);
    s.last = { id, n, ...(turned ?? { ring: -1, quarters: 0 }) };
  }
  await ctx.save(s);
  broadcast(ctx, s);
}

export async function onTurn(ctx: Ctx, id: PlayerId, roundId: number, n: unknown, on: unknown, ring: unknown, quarters: unknown): Promise<void> {
  if (typeof ring !== 'number' || !FIGURE[ring] || (quarters !== 1 && quarters !== 2 && quarters !== 3)) return;
  await onMove(ctx, id, roundId, n, on, { ring, quarters });
}

export const onReset = (ctx: Ctx, id: PlayerId, roundId: number, n: unknown, on: unknown): Promise<void> => onMove(ctx, id, roundId, n, on, 'reset');

export const onUndo = (ctx: Ctx, id: PlayerId, roundId: number, n: unknown, on: unknown): Promise<void> => onMove(ctx, id, roundId, n, on, 'undo');

export async function tick(ctx: Ctx): Promise<boolean> {
  const s = await ctx.load();
  if (!s || s.phase === 'done' || ctx.now() < nextDeadline(s)) return false;
  await finish(ctx, s);
  return true;
}

/** The host ends a round without a time limit; a timed one ends on its clock alone. */
export async function onEnd(ctx: Ctx, roundId: number): Promise<void> {
  const s = await ctx.load();
  if (s?.roundId === roundId && s.phase === 'playing' && s.endsAt === null) await finish(ctx, s);
}

async function finish(ctx: Ctx, s: Orbicube): Promise<void> {
  s.phase = 'done';
  if (s.mode === 'coop') s.best = Math.max(s.best, (s.boards[0] as Board).solved);
  else if (!s.solo) {
    const [first, second] = s.boards.map((b, seat) => ({ ...b, seat })).sort((a, b) => b.solved - a.solved || a.spent - b.spent);
    const tied = first && second && first.solved === second.solved && first.spent === second.spent;
    s.winner = first && first.solved > 0 && !tied ? (s.seats[first.seat] ?? null) : null;
  }
  await ctx.save(s);
  broadcast(ctx, s);
}
