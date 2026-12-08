import { TALE_MODES, type PlayerId, type TaleMode } from './protocol';

/**
 * Tale Clash's rules. Spec: docs/specs/games/tale-clash.md §2
 *
 * Five heroes round a pentacle, clockwise; each beats the next two and loses to
 * the two before it. A turn scores a point per player beaten.
 */

export const HEROES = ['fairy', 'dragon', 'wizard', 'troll', 'knight'] as const;
export type Hero = (typeof HEROES)[number];

export const isHero = (h: unknown): h is Hero => typeof h === 'string' && (HEROES as readonly string[]).includes(h);

/** Does `a` beat `b`? */
export function beats(a: Hero, b: Hero): boolean {
  const gap = (HEROES.indexOf(b) - HEROES.indexOf(a) + HEROES.length) % HEROES.length;
  return gap === 1 || gap === 2;
}

/** A matchup that happened this turn: `winner` beat `loser`, between `count` pairs of players. */
export type Matchup = { winner: Hero; loser: Hero; count: number };

export type TurnScore = { gained: Record<PlayerId, number>; matchups: Matchup[] };

/** Points for one turn, from the picks of the players who picked. */
export function scoreTurn(picks: Record<PlayerId, Hero>): TurnScore {
  const ids = Object.keys(picks);
  const gained: Record<PlayerId, number> = Object.fromEntries(ids.map((id) => [id, 0]));
  const pairs = new Map<string, number>();
  for (const a of ids) {
    for (const b of ids) {
      const ha = picks[a] as Hero;
      const hb = picks[b] as Hero;
      if (a === b || !beats(ha, hb)) continue;
      gained[a] = (gained[a] ?? 0) + 1;
      const key = `${ha}>${hb}`;
      pairs.set(key, (pairs.get(key) ?? 0) + 1);
    }
  }
  // In clockwise order of the winner, so the reveal reads round the star.
  const matchups = [...pairs.entries()]
    .map(([key, count]) => {
      const [winner, loser] = key.split('>') as [Hero, Hero];
      return { winner, loser, count };
    })
    .sort((x, y) => HEROES.indexOf(x.winner) - HEROES.indexOf(y.winner) || HEROES.indexOf(x.loser) - HEROES.indexOf(y.loser));
  return { gained, matchups };
}

/** Survival: who is out after a turn — those who beat the fewest, unless everyone beat as many. */
export function outAfter(gained: Record<PlayerId, number>, players: readonly PlayerId[]): PlayerId[] {
  const scores = players.map((id) => gained[id] ?? 0);
  if (scores.length === 0) return [];
  const low = Math.min(...scores);
  if (scores.every((s) => s === low)) return [];
  return players.filter((id) => (gained[id] ?? 0) === low);
}

/** The players with the most points; several on a tie. */
export function leaders(points: Record<PlayerId, number>, among: readonly PlayerId[]): PlayerId[] {
  if (among.length === 0) return [];
  const best = Math.max(...among.map((id) => points[id] ?? 0));
  return among.filter((id) => (points[id] ?? 0) === best);
}

export type TaleOptions = { mode: TaleMode };

/** The lobby's choice, from the wire: anything unknown is the classic game. */
export function normaliseTaleOptions(raw: unknown): TaleOptions {
  const mode = (raw as { mode?: unknown } | null | undefined)?.mode;
  return { mode: (TALE_MODES as readonly unknown[]).includes(mode) ? (mode as TaleMode) : 'classic' };
}
