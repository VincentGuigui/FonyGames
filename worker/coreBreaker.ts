import {
  CORE_COUNTDOWN_MS,
  CORE_MAX_PLAYERS,
  CORE_MIN_PLAYERS,
  CORE_ROUND_MS,
  type CoreState,
  type PlayerId,
  type ServerMessage,
} from '../shared/protocol';
import { enoughToStart } from '../shared/players';
import {
  BALL_LIFE_MS,
  BONUSES,
  coreHits,
  LONG_FOR_MS,
  LONG_LIFE_MS,
  AVALANCHE_BALLS,
  FOREVER_MS,
  MAG,
  DRILL_FOR_MS,
  MAGNET_FOR_MS,
  RAGE_DELAY_MS,
  RAPID_FOR_MS,
  RAPID_GAP_MS,
  RAPID_RELOAD_MS,
  REBUILD_MS,
  RELOAD_MS,
  RINGS,
  SHOT_GAP_MS,
  ammoNow,
  brokenAt,
  breakableLeft,
  bricksIn,
  buildArena,
  normaliseCoreMode,
  type Ammo,
} from '../shared/coreBreaker';

/**
 * Core Breaker's referee. Spec: docs/specs/games/core-breaker.md §6–§8
 *
 * It owns the bricks (first report wins), the core's hits, the bonuses and the
 * clock; it relays every shot so each phone can draw it. The balls themselves
 * are each phone's own.
 */

/** The referee's own book: when each player's balls were fired, to check a core hit could come from one, and the balls each holds. */
export type CoreBreaker = CoreState & { flights: Record<PlayerId, { at: number; life: number }[]>; lastShot: Record<PlayerId, number>; ammo: Record<PlayerId, Ammo> };

export type Ctx = {
  now(): number;
  nextSeq(): number;
  broadcast(msg: ServerMessage): void;
  load(): Promise<CoreBreaker | null>;
  save(s: CoreBreaker): Promise<void>;
  setAlarm(at: number): Promise<void>;
  random(): number;
};

/** Time the phones are allowed to be off from the referee's clock. */
const SLACK_MS = 400;
/** The referee reloads this much faster than a phone, so a late or bunched shot is never refused. */
const RELOAD_SLACK = 0.7;

const arenaOf = (s: CoreState): ReturnType<typeof buildArena> => buildArena(s.seed, s.mode !== 'avalanche');

export function nextDeadline(s: CoreBreaker): number {
  return s.phase === 'done' ? Infinity : s.endsAt;
}

export function toState(s: CoreBreaker): CoreState {
  const { flights: _f, lastShot: _l, ammo: _a, ...state } = s;
  return state;
}

function broadcast(ctx: Ctx, s: CoreBreaker): void {
  ctx.broadcast({ t: 'core-breaker', s: ctx.nextSeq(), d: toState(s) });
}

const playing = (ctx: Ctx, s: CoreBreaker | null, roundId: number): s is CoreBreaker =>
  !!s && s.roundId === roundId && s.phase === 'playing' && ctx.now() >= s.startsAt && ctx.now() < s.endsAt;

export async function startCoreBreaker(ctx: Ctx, roundId: number, connected: PlayerId[], solo = false, options?: unknown): Promise<boolean> {
  if (!enoughToStart(connected.length, [CORE_MIN_PLAYERS, CORE_MAX_PLAYERS], solo)) return false;
  const startsAt = ctx.now() + CORE_COUNTDOWN_MS;
  const each = <T>(v: () => T): Record<PlayerId, T> => Object.fromEntries(connected.map((id) => [id, v()]));
  const mode = normaliseCoreMode(options);
  const s: CoreBreaker = {
    roundId,
    mode,
    phase: 'playing',
    seed: Math.floor(ctx.random() * 2 ** 31),
    startsAt,
    endsAt: startsAt + CORE_ROUND_MS,
    seats: [...connected],
    gone: Array.from({ length: RINGS }, (_, k) => Array.from({ length: bricksIn(k) }, () => 0)),
    hits: each(() => 0),
    left: each(() => (mode === 'avalanche' ? AVALANCHE_BALLS : 0)),
    bonus: each(() => ({ triple: false, fire: false, bomb: false, longUntil: 0, rapidUntil: 0, magnetUntil: 0, drillUntil: 0 })),
    draw: null,
    solo: solo || connected.length < 2,
    winner: null,
    brokeAt: null,
    target: coreHits(connected.length),
    rageAt: null,
    flights: each(() => []),
    lastShot: each(() => 0),
    ammo: each(() => ({ n: MAG, at: startsAt })),
  };
  await ctx.save(s);
  broadcast(ctx, s);
  await ctx.setAlarm(nextDeadline(s));
  return true;
}

export async function onShot(ctx: Ctx, id: PlayerId, roundId: number, aim: unknown): Promise<void> {
  const s = await ctx.load();
  if (!playing(ctx, s, roundId) || typeof aim !== 'number' || !Number.isFinite(aim)) return;
  const bonus = s.bonus[id];
  const flights = s.flights[id];
  if (!bonus || !flights) return;
  const now = ctx.now();
  const rapid = now < bonus.rapidUntil + SLACK_MS;
  const alive = flights.filter((f) => now < f.at + f.life + SLACK_MS);
  // Half the gap: a phone's clock and the network may bunch two honest shots up.
  if (now - (s.lastShot[id] ?? 0) < (rapid ? RAPID_GAP_MS : SHOT_GAP_MS) / 2) return;
  const avalanche = s.mode === 'avalanche';
  if (avalanche) {
    if ((s.left[id] ?? 0) <= 0) return;
    s.left[id] = (s.left[id] ?? 0) - 1;
  } else if (breakableLeft(arenaOf(s), brokenAt(s.gone, now - s.startsAt))) {
    // Once nothing breakable is left, balls are unlimited.
    const have = ammoNow(s.ammo[id] ?? { n: MAG, at: now }, now, (rapid ? RAPID_RELOAD_MS : RELOAD_MS) * RELOAD_SLACK);
    if (have < 1 - RELOAD_SLACK / 4) return;
    s.ammo[id] = { n: Math.max(0, have - 1), at: now };
  }
  const life = avalanche ? FOREVER_MS : now < bonus.longUntil + SLACK_MS ? LONG_LIFE_MS : BALL_LIFE_MS;
  const triple = bonus.triple;
  const fire = bonus.fire;
  const bomb = bonus.bomb;
  const magnet = now < bonus.magnetUntil + SLACK_MS;
  const drill = now < bonus.drillUntil + SLACK_MS;
  bonus.triple = false;
  bonus.fire = false;
  bonus.bomb = false;
  for (let i = 0; i < (triple ? 3 : 1); i++) alive.push({ at: now, life });
  s.flights[id] = alive;
  s.lastShot[id] = now;
  await ctx.save(s);
  ctx.broadcast({ t: 'core-shot', s: ctx.nextSeq(), d: { roundId, id, aim, at: now - s.startsAt, triple, fire, life, magnet, drill, bomb } });
  if (triple || fire || bomb || avalanche) broadcast(ctx, s);
}

export async function onBrick(ctx: Ctx, id: PlayerId, roundId: number, ring: unknown, slot: unknown): Promise<void> {
  const s = await ctx.load();
  if (!playing(ctx, s, roundId) || !s.bonus[id]) return;
  if (typeof ring !== 'number' || !Number.isInteger(ring) || ring < 0 || ring >= RINGS) return;
  if (typeof slot !== 'number' || !Number.isInteger(slot) || slot < 0 || slot >= bricksIn(ring)) return;
  const kind = arenaOf(s)[ring]?.kinds[slot];
  const t = ctx.now() - s.startsAt;
  const gone = s.gone[ring];
  if (!kind || kind === 'steel' || !gone || (gone[slot] ?? 0) > t) return;
  gone[slot] = t + FOREVER_MS;
  // The last breakable brick of a ring brings the whole ring back a little later.
  const kinds = arenaOf(s)[ring]!.kinds;
  if (kinds.every((k, i) => k === 'steel' || (gone[i] ?? 0) > t)) kinds.forEach((k, i) => k !== 'steel' && (gone[i] = t + REBUILD_MS));
  if (kind === 'gold') {
    const bonus = BONUSES[Math.min(BONUSES.length - 1, Math.floor(ctx.random() * BONUSES.length))]!;
    const mine = s.bonus[id]!;
    const now = ctx.now();
    if (bonus === 'triple') mine.triple = true;
    else if (bonus === 'fire') mine.fire = true;
    else if (bonus === 'bomb') mine.bomb = true;
    else if (bonus === 'long') mine.longUntil = now + LONG_FOR_MS;
    else if (bonus === 'rapid') mine.rapidUntil = now + RAPID_FOR_MS;
    else if (bonus === 'magnet') mine.magnetUntil = now + MAGNET_FOR_MS;
    else mine.drillUntil = now + DRILL_FOR_MS;
    s.draw = { n: (s.draw?.n ?? 0) + 1, id, bonus };
  }
  await ctx.save(s);
  broadcast(ctx, s);
}

export async function onHit(ctx: Ctx, id: PlayerId, roundId: number): Promise<void> {
  const s = await ctx.load();
  if (!playing(ctx, s, roundId)) return;
  const flights = s.flights[id];
  if (!flights || s.hits[id] === undefined) return;
  const now = ctx.now();
  // A hit spends one of the player's live balls: no ball, no hit.
  const i = flights.findIndex((f) => now < f.at + f.life + SLACK_MS);
  if (i < 0) return;
  flights.splice(0, i + 1);
  s.hits[id] += 1;
  const total = Object.values(s.hits).reduce((a, b) => a + b, 0);
  // Half its hits gone: the core fights back.
  if (s.rageAt === null && total >= Math.ceil(s.target / 2)) s.rageAt = now - s.startsAt + RAGE_DELAY_MS;
  if (total >= s.target) {
    s.brokeAt = now;
    s.winner = s.solo ? null : id;
    s.phase = 'done';
  }
  await ctx.save(s);
  broadcast(ctx, s);
  if (s.phase === 'done') await ctx.setAlarm(nextDeadline(s));
}

export async function tick(ctx: Ctx): Promise<boolean> {
  const s = await ctx.load();
  if (!s || s.phase === 'done' || ctx.now() < s.endsAt) return false;
  let best = -1;
  let winner: PlayerId | null = null;
  for (const [id, n] of Object.entries(s.hits)) {
    if (n > best) {
      best = n;
      winner = id;
    } else if (n === best) winner = null;
  }
  s.winner = s.solo ? null : winner;
  s.phase = 'done';
  await ctx.save(s);
  broadcast(ctx, s);
  return true;
}
