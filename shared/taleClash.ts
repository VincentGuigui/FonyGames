import { TALE_ATTACKS_BUDGET_MS, TALE_ATTACK_MIN_MS, TALE_ATTACK_MS, TALE_REVEAL_PAUSE_MS, type PlayerId } from './protocol';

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

/** One player's hero beating another's. */
export type Attack = { winner: PlayerId; loser: PlayerId; hero: Hero; victim: Hero };

export type TurnScore = { gained: Record<PlayerId, number>; attacks: Attack[] };

/** Points for one turn, from the picks of the players who picked, and every attack in the order the reveal plays them. */
export function scoreTurn(picks: Record<PlayerId, Hero>): TurnScore {
  const ids = Object.keys(picks);
  const gained: Record<PlayerId, number> = Object.fromEntries(ids.map((id) => [id, 0]));
  const attacks: Attack[] = [];
  for (const winner of ids) {
    for (const loser of ids) {
      const hero = picks[winner] as Hero;
      const victim = picks[loser] as Hero;
      if (winner === loser || !beats(hero, victim)) continue;
      gained[winner] = (gained[winner] ?? 0) + 1;
      attacks.push({ winner, loser, hero, victim });
    }
  }
  // Round the star clockwise, so the reveal reads in order.
  const order = (a: Attack): number => HEROES.indexOf(a.hero) * HEROES.length + HEROES.indexOf(a.victim);
  attacks.sort((x, y) => order(x) - order(y));
  return { gained, attacks };
}

/**
 * A duel's four beats, as shares of its time: the names appear and the two
 * fighters grow, the winner slides to the loser, strikes and scores, then
 * slides back.
 */
export const DUEL_BEATS = { intro: 1 / 3, slide: 1 / 3, strike: 1 / 6, back: 1 / 6 } as const;

/** How long each attack of a reveal holds the screen. */
export function attackMs(attacks: number): number {
  if (attacks === 0) return 0;
  return Math.round(Math.max(TALE_ATTACK_MIN_MS, Math.min(TALE_ATTACK_MS, TALE_ATTACKS_BUDGET_MS / attacks)));
}

/** How long a whole reveal lasts. */
export function revealLength(attacks: number): number {
  return attacks * attackMs(attacks) + TALE_REVEAL_PAUSE_MS + (attacks === 0 ? TALE_ATTACK_MS : 0);
}

/** The players with the most points; several on a tie. */
export function leaders(points: Record<PlayerId, number>, among: readonly PlayerId[]): PlayerId[] {
  if (among.length === 0) return [];
  const best = Math.max(...among.map((id) => points[id] ?? 0));
  return among.filter((id) => (points[id] ?? 0) === best);
}
