import { TALE_ATTACKS_BUDGET_MS, TALE_ATTACK_MIN_MS, TALE_ATTACK_MS, TALE_MODES, TALE_REVEAL_PAUSE_MS, type PlayerId, type TaleMode } from './protocol';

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

/** How long each attack of a reveal holds the screen. */
export function attackMs(attacks: number): number {
  if (attacks === 0) return 0;
  return Math.round(Math.max(TALE_ATTACK_MIN_MS, Math.min(TALE_ATTACK_MS, TALE_ATTACKS_BUDGET_MS / attacks)));
}

/** How long a whole reveal lasts. */
export function revealLength(attacks: number): number {
  return attacks * attackMs(attacks) + TALE_REVEAL_PAUSE_MS + (attacks === 0 ? TALE_ATTACK_MS : 0);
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
