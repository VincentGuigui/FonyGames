import {
  PONG_BRICKS_PER_BONUS,
  PONG_CAP_MS,
  PONG_COUNTDOWN_MS,
  PONG_EFFECT_MS,
  PONG_LIVES,
  PONG_MAX_BRICKS_REPORT,
  PONG_MAX_PLAYERS,
  PONG_MIN_PLAYERS,
  PONG_SPECIAL_MIN_GAP_MS,
  type PlayerId,
  type PongPlayer,
  type PongState,
  type ServerMessage,
} from '../shared/protocol';
import { enoughToStart } from '../shared/players';
import { cleanBall, drawKind, targetOf } from '../shared/brickPong';

/**
 * Brick Pong's referee. Spec: docs/specs/games/brick-pong.md §6–§8
 *
 * The phones run the balls; this keeps the lives and the brick counts, draws
 * every bonus, relays a ball from one phone to the other, and ends the game.
 */

export type BrickPong = PongState;

export type Ctx = {
  now(): number;
  nextSeq(): number;
  broadcast(msg: ServerMessage): void;
  load(): Promise<BrickPong | null>;
  save(s: BrickPong): Promise<void>;
  setAlarm(at: number): Promise<void>;
  random(): number;
};

export function nextDeadline(s: BrickPong): number {
  return s.phase === 'done' ? Infinity : s.endsAt;
}

export function toState(s: BrickPong): PongState {
  return s;
}

function broadcast(ctx: Ctx, s: BrickPong): void {
  ctx.broadcast({ t: 'brick-pong', s: ctx.nextSeq(), d: toState(s) });
}

const fresh = (): PongPlayer => ({ lives: PONG_LIVES, bricks: 0, wideUntil: 0, narrowUntil: 0, wallUntil: 0, specialAt: 0 });

export async function startBrickPong(ctx: Ctx, roundId: number, connected: PlayerId[], solo = false): Promise<boolean> {
  if (!enoughToStart(connected.length, [PONG_MIN_PLAYERS, PONG_MAX_PLAYERS], solo)) return false;
  const seats = connected.slice(0, PONG_MAX_PLAYERS);
  const now = ctx.now();
  const s: BrickPong = {
    roundId,
    phase: 'playing',
    startsAt: now + PONG_COUNTDOWN_MS,
    endsAt: now + PONG_COUNTDOWN_MS + PONG_CAP_MS,
    seats,
    players: Object.fromEntries(seats.map((id) => [id, fresh()])),
    draws: [],
    solo: solo || seats.length < 2,
    winner: null,
  };
  await ctx.save(s);
  broadcast(ctx, s);
  await ctx.setAlarm(nextDeadline(s));
  return true;
}

const live = (s: BrickPong | null, roundId: number): s is BrickPong => s !== null && s.roundId === roundId && s.phase === 'playing';
const otherOf = (s: BrickPong, id: PlayerId): PlayerId | null => s.seats.find((x) => x !== id) ?? null;

/** A draw for `earner`, applied to whoever it lands on. */
function draw(ctx: Ctx, s: BrickPong, earner: PlayerId): void {
  const kind = drawKind(ctx.random());
  const to = targetOf(kind, earner, otherOf(s, earner));
  const now = ctx.now();
  const p = s.players[to] as PongPlayer;
  const me = s.players[earner] as PongPlayer;
  // The wall lasts 5 s or until its owner's next draw.
  me.wallUntil = 0;
  if (kind === 'wide') p.wideUntil = now + PONG_EFFECT_MS;
  if (kind === 'narrow') p.narrowUntil = now + PONG_EFFECT_MS;
  if (kind === 'wall') p.wallUntil = now + PONG_EFFECT_MS;
  s.draws.push({ n: s.draws.length + 1, kind, from: earner, to, at: now });
}

/** A ball left a phone's top: hand it to the other phone. */
export async function onPass(ctx: Ctx, playerId: PlayerId, roundId: number, rawBall: unknown): Promise<void> {
  const s = await ctx.load();
  if (!live(s, roundId) || !s.seats.includes(playerId)) return;
  const to = otherOf(s, playerId);
  const ball = cleanBall(rawBall, s.seats);
  if (!to || !ball) return;
  ctx.broadcast({ t: 'brick-pong-ball', s: ctx.nextSeq(), d: { roundId, to, ball } });
}

export async function onBricks(ctx: Ctx, playerId: PlayerId, roundId: number, owner: unknown, rawN: unknown): Promise<void> {
  const s = await ctx.load();
  if (!live(s, roundId) || !s.seats.includes(playerId)) return;
  if (typeof owner !== 'string' || !s.players[owner]) return;
  if (typeof rawN !== 'number' || !Number.isInteger(rawN) || rawN < 1 || rawN > PONG_MAX_BRICKS_REPORT) return;
  const p = s.players[owner] as PongPlayer;
  p.bricks += rawN;
  while (p.bricks >= PONG_BRICKS_PER_BONUS) {
    p.bricks -= PONG_BRICKS_PER_BONUS;
    draw(ctx, s, owner);
  }
  await ctx.save(s);
  broadcast(ctx, s);
}

export async function onSpecial(ctx: Ctx, playerId: PlayerId, roundId: number, owner: unknown): Promise<void> {
  const s = await ctx.load();
  if (!live(s, roundId) || !s.seats.includes(playerId)) return;
  if (typeof owner !== 'string' || !s.players[owner]) return;
  const p = s.players[owner] as PongPlayer;
  const now = ctx.now();
  if (now - p.specialAt < PONG_SPECIAL_MIN_GAP_MS) return;
  p.specialAt = now;
  draw(ctx, s, owner);
  await ctx.save(s);
  broadcast(ctx, s);
}

export async function onMiss(ctx: Ctx, playerId: PlayerId, roundId: number): Promise<void> {
  const s = await ctx.load();
  if (!live(s, roundId)) return;
  const p = s.players[playerId];
  if (!p || ctx.now() < s.startsAt) return;
  // Behind a wall, nothing gets past.
  if (p.wallUntil > ctx.now()) return;
  p.lives = Math.max(0, p.lives - 1);
  if (p.lives === 0) {
    s.winner = s.solo ? null : otherOf(s, playerId);
    s.phase = 'done';
  }
  await ctx.save(s);
  broadcast(ctx, s);
}

export async function tick(ctx: Ctx): Promise<boolean> {
  const s = await ctx.load();
  if (!s || s.phase === 'done' || ctx.now() < s.endsAt) return false;
  // At the cap: more lives wins; level is a draw.
  const [a, b] = s.seats;
  const la = a ? (s.players[a]?.lives ?? 0) : 0;
  const lb = b ? (s.players[b]?.lives ?? 0) : 0;
  s.winner = s.solo || la === lb ? null : la > lb ? (a as PlayerId) : (b as PlayerId);
  s.phase = 'done';
  await ctx.save(s);
  broadcast(ctx, s);
  return true;
}

export async function onPlayerGone(ctx: Ctx, playerId: PlayerId): Promise<void> {
  const s = await ctx.load();
  if (!s || s.phase === 'done' || !s.seats.includes(playerId)) return;
  s.winner = s.solo ? null : otherOf(s, playerId);
  s.phase = 'done';
  await ctx.save(s);
  broadcast(ctx, s);
}
