import {
  TALE_COUNTDOWN_MS,
  TALE_MAX_PLAYERS,
  TALE_MIN_PLAYERS,
  TALE_PICK_MS,
  TALE_SUDDEN_DEATHS,
  TALE_SURVIVAL_CAP,
  TALE_TURNS,
  type PlayerId,
  type ServerMessage,
  type TaleState,
} from '../shared/protocol';
import { enoughToStart } from '../shared/players';
import { HEROES, attackMs, isHero, leaders, normaliseTaleOptions, outAfter, revealLength, scoreTurn, type Hero } from '../shared/taleClash';

/**
 * Tale Clash's referee. Spec: docs/specs/games/tale-clash.md §2, §6–§8
 *
 * It holds every pick until the turn closes — the wire only ever says who has
 * picked — then scores the turn, shows it, and moves on.
 */

export type TaleClash = TaleState & {
  /** This turn's picks: never on the wire before the reveal. */
  picks: Record<PlayerId, Hero>;
  /** Solo test: the stand-in players, who pick at random. */
  bots: PlayerId[];
};

export type Ctx = {
  now(): number;
  nextSeq(): number;
  broadcast(msg: ServerMessage): void;
  load(): Promise<TaleClash | null>;
  save(s: TaleClash): Promise<void>;
  setAlarm(at: number): Promise<void>;
  random(): number;
};

export const BOTS = ['bot-1', 'bot-2'];

export function nextDeadline(s: TaleClash): number {
  return s.phase === 'done' ? Infinity : s.deadline;
}

export function toState(s: TaleClash): TaleState {
  const { picks: _picks, bots: _bots, ...wire } = s;
  return wire;
}

function broadcast(ctx: Ctx, s: TaleClash): void {
  ctx.broadcast({ t: 'tale-clash', s: ctx.nextSeq(), d: toState(s) });
}

export async function startTaleClash(ctx: Ctx, roundId: number, connected: PlayerId[], rawOptions: unknown, solo = false): Promise<boolean> {
  if (!enoughToStart(connected.length, [TALE_MIN_PLAYERS, TALE_MAX_PLAYERS], solo)) return false;
  const bots = connected.length < 2 ? BOTS : [];
  const seats = [...connected.slice(0, TALE_MAX_PLAYERS), ...bots];
  // Survival needs three: with two, the loser of the first turn is simply out.
  const mode = seats.length >= 3 ? normaliseTaleOptions(rawOptions).mode : 'classic';
  const opensAt = ctx.now() + TALE_COUNTDOWN_MS;
  const s: TaleClash = {
    roundId,
    mode,
    phase: 'picking',
    turn: 1,
    turns: mode === 'survival' ? TALE_SURVIVAL_CAP : TALE_TURNS,
    opensAt,
    deadline: opensAt + TALE_PICK_MS,
    seats,
    contenders: [...seats],
    picked: [],
    points: Object.fromEntries(seats.map((id) => [id, 0])),
    last: null,
    suddenDeath: 0,
    solo: solo || bots.length > 0,
    winner: null,
    winners: [],
    picks: {},
    bots,
  };
  await ctx.save(s);
  broadcast(ctx, s);
  await ctx.setAlarm(nextDeadline(s));
  return true;
}

export async function onPick(ctx: Ctx, playerId: PlayerId, roundId: number, turn: unknown, hero: unknown): Promise<void> {
  const s = await ctx.load();
  if (!s || s.roundId !== roundId || s.phase !== 'picking' || turn !== s.turn) return;
  if (!s.contenders.includes(playerId) || s.bots.includes(playerId) || !isHero(hero)) return;
  const now = ctx.now();
  if (now < s.opensAt || now > s.deadline) return;
  s.picks[playerId] = hero;
  if (!s.picked.includes(playerId)) s.picked.push(playerId);
  // Everyone in: no need to wait for the clock.
  if (s.contenders.every((id) => s.bots.includes(id) || id in s.picks)) reveal(ctx, s);
  await ctx.save(s);
  broadcast(ctx, s);
  await ctx.setAlarm(nextDeadline(s));
}

/** Close the turn: score it and show it. */
function reveal(ctx: Ctx, s: TaleClash): void {
  for (const id of s.bots) if (s.contenders.includes(id)) s.picks[id] = HEROES[Math.floor(ctx.random() * HEROES.length)] as Hero;
  const picks: Record<PlayerId, Hero> = {};
  for (const id of s.contenders) if (s.picks[id]) picks[id] = s.picks[id] as Hero;
  const { gained, attacks } = scoreTurn(picks);
  for (const [id, n] of Object.entries(gained)) s.points[id] = (s.points[id] ?? 0) + n;
  const out = s.mode === 'survival' ? outAfter(gained, s.contenders) : [];
  const at = ctx.now();
  s.last = { turn: s.turn, picks, gained, attacks, at, attackMs: attackMs(attacks.length), out };
  s.phase = 'reveal';
  s.deadline = at + revealLength(attacks.length);
}

function nextTurn(ctx: Ctx, s: TaleClash, contenders: PlayerId[]): void {
  s.turn++;
  s.contenders = contenders;
  s.picks = {};
  s.picked = [];
  s.phase = 'picking';
  s.opensAt = ctx.now();
  s.deadline = s.opensAt + TALE_PICK_MS;
}

function finish(s: TaleClash, winners: PlayerId[]): void {
  s.phase = 'done';
  s.winners = s.solo ? [] : winners;
  s.winner = !s.solo && winners.length === 1 ? (winners[0] as PlayerId) : null;
}

/** After the reveal: the next turn, a sudden death, or the end. */
function afterReveal(ctx: Ctx, s: TaleClash): void {
  if (s.mode === 'survival') {
    const alive = s.contenders.filter((id) => !s.last?.out.includes(id));
    if (alive.length <= 1 || s.turn >= s.turns) finish(s, alive);
    else nextTurn(ctx, s, alive);
    return;
  }
  const regular = s.suddenDeath === 0;
  if (regular && s.turn < s.turns) {
    nextTurn(ctx, s, s.contenders);
    return;
  }
  const top = leaders(s.points, regular ? s.seats : s.contenders);
  if (top.length > 1 && s.suddenDeath < TALE_SUDDEN_DEATHS) {
    s.suddenDeath++;
    nextTurn(ctx, s, top);
  } else finish(s, top);
}

export async function tick(ctx: Ctx): Promise<boolean> {
  const s = await ctx.load();
  if (!s || s.phase === 'done' || ctx.now() < s.deadline) return false;
  if (s.phase === 'picking') reveal(ctx, s);
  else afterReveal(ctx, s);
  await ctx.save(s);
  broadcast(ctx, s);
  await ctx.setAlarm(nextDeadline(s));
  return true;
}

/** A player who leaves stops playing; down to one, they win. */
export async function onPlayerGone(ctx: Ctx, playerId: PlayerId): Promise<void> {
  const s = await ctx.load();
  if (!s || s.phase === 'done' || !s.contenders.includes(playerId)) return;
  s.contenders = s.contenders.filter((id) => id !== playerId);
  s.seats = s.seats.filter((id) => id !== playerId);
  delete s.picks[playerId];
  s.picked = s.picked.filter((id) => id !== playerId);
  if (s.contenders.length <= 1) finish(s, s.contenders);
  else if (s.phase === 'picking' && s.contenders.every((id) => s.bots.includes(id) || id in s.picks)) reveal(ctx, s);
  await ctx.save(s);
  broadcast(ctx, s);
  await ctx.setAlarm(nextDeadline(s));
}
