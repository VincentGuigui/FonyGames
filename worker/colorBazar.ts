import { BAZAR_COUNTDOWN_MS, BAZAR_MAX_PLAYERS, BAZAR_MIN_PLAYERS, type BazarState, type PlayerId, type ServerMessage } from '../shared/protocol';
import { enoughToStart } from '../shared/players';
import { BAZAR_ROUND_MS, buildDeal, coloursOf, squareId } from '../shared/colorBazar';

/**
 * Color Bazar's referee. Spec: docs/specs/games/color-bazar.md §6–§8
 *
 * It draws the seed and the clock, and gives each square tapped to the player
 * whose colour it is — whichever phone it was on.
 */

export type ColorBazar = BazarState;

export type Ctx = {
  now(): number;
  nextSeq(): number;
  broadcast(msg: ServerMessage): void;
  load(): Promise<ColorBazar | null>;
  save(s: ColorBazar): Promise<void>;
  setAlarm(at: number): Promise<void>;
  random(): number;
};

/** A tap may arrive this long after its square went, or before it was due. */
const SLACK_MS = 400;

export function nextDeadline(s: ColorBazar): number {
  // Taps made in the last instant still have to arrive.
  return s.phase === 'done' ? Infinity : s.endsAt + SLACK_MS;
}

function broadcast(ctx: Ctx, s: ColorBazar): void {
  ctx.broadcast({ t: 'color-bazar', s: ctx.nextSeq(), d: s });
}

export async function startColorBazar(ctx: Ctx, roundId: number, connected: PlayerId[], solo = false): Promise<boolean> {
  if (!enoughToStart(connected.length, [BAZAR_MIN_PLAYERS, BAZAR_MAX_PLAYERS], solo)) return false;
  const seed = Math.floor(ctx.random() * 2 ** 31);
  const startsAt = ctx.now() + BAZAR_COUNTDOWN_MS;
  const s: ColorBazar = {
    roundId,
    phase: 'playing',
    seed,
    startsAt,
    endsAt: startsAt + BAZAR_ROUND_MS,
    seats: [...connected],
    colours: coloursOf(seed, connected.length),
    taken: connected.map(() => []),
    scores: Object.fromEntries(connected.map((id) => [id, 0])),
    solo: solo || connected.length < 2,
    winner: null,
  };
  await ctx.save(s);
  broadcast(ctx, s);
  await ctx.setAlarm(nextDeadline(s));
  return true;
}

export async function onTap(ctx: Ctx, phone: PlayerId, roundId: number, index: unknown, side: unknown): Promise<void> {
  const s = await ctx.load();
  if (!s || s.roundId !== roundId || s.phase !== 'playing') return;
  const seat = s.seats.indexOf(phone);
  const taken = s.taken[seat];
  if (!taken || typeof index !== 'number' || !Number.isInteger(index) || (side !== 0 && side !== 1)) return;
  const pair = buildDeal(s.seed, s.seats.length)[seat]?.[index];
  const t = ctx.now() - s.startsAt;
  if (!pair || t < pair.at - SLACK_MS || t > pair.until + SLACK_MS) return;
  const square = squareId(index, side);
  if (taken.includes(square)) return;
  taken.push(square);
  const owner = s.seats[s.colours.indexOf(pair.colours[side])];
  if (owner !== undefined) s.scores[owner] = (s.scores[owner] ?? 0) + 1;
  await ctx.save(s);
  broadcast(ctx, s);
}

export async function tick(ctx: Ctx): Promise<boolean> {
  const s = await ctx.load();
  if (!s || s.phase === 'done' || ctx.now() < nextDeadline(s)) return false;
  const best = Math.max(...Object.values(s.scores));
  const top = s.seats.filter((id) => s.scores[id] === best);
  s.winner = !s.solo && top.length === 1 ? (top[0] as PlayerId) : null;
  s.phase = 'done';
  await ctx.save(s);
  broadcast(ctx, s);
  return true;
}
