import { CARD as RANDOM_GAME_CARD } from './random-game/card';
import { CARD as TAP_DUEL_CARD } from './tap-duel/card';
import { CARD as TAP_FIGHTER_CARD } from './tap-fighter/card';
import { CARD as SPILL_CARD } from './spill/card';
import { CARD as GOAT_SIEGE_CARD } from './goat-siege/card';
import { CARD as SLING_PUCK_CARD } from './sling-puck/card';
import { CARD as BUMP_RELAY_CARD } from './pass-the-bomb/card';
import { CARD as CAT_AND_MOUSE_CARD } from './cat-and-mouse/card';
import { CARD as SHAKE_SPRINT_CARD } from './shake-rush/card';
import { CARD as STEADY_HAND_CARD } from './steady-hand/card';
import { CARD as COMPASS_HUNT_CARD } from './ghost-hunt/card';
import { CARD as GRID_ATTACK_CARD } from './grid-attack/card';
import { CARD as SQUASH_MOSQUITOES_CARD } from './squash-mosquitoes/card';
import { CARD as NEON_FALL_CARD } from './neon-fall/card';
import { CARD as TAP_TAP_MUSIC_CARD } from './tap-tap-music/card';
import { CARD as TTTT_CARD } from './tic-tac-tic-tac-toe/card';
import { CARD as HUNDRED_TAPS_CARD } from './hundred-taps/card';
import { CARD as UFO_HUNT_CARD } from './ufo-hunt/card';
import { CARD as ALIENS_LOVE_COWS_CARD } from './aliens-love-cows/card';
import { CARD as TILES_SURFER_CARD } from './tiles-surfer/card';
import { CARD as GRAVITY_SHOOTER_CARD } from './gravity-shooter/card';
import { CARD as ASTEROID_RACE_CARD } from './asteroid-race/card';
import { CARD as COLOR_MATCH_CARD } from './color-match/card';
import { CARD as COLOR_HUNT_CARD } from './color-hunt/card';
import { CARD as MATH_CARD } from './math-o-matic/card';
import { CARD as TILT_RACE_CARD } from './tilt-race/card';
import { CARD as SCREAM_METER_CARD } from './scream-meter/card';
import { CARD as DARK_CARD } from './together-in-the-dark/card';
import { CARD as CROWD_RACE_CARD } from './crowd-race/card';
import { CARD as RHINO_SPIN_CARD } from './rhino-spin/card';
import { CARD as MAXIMUM_JUMP_CARD } from './maximum-jump/card';
import { CARD as BLINK_TAPPER_CARD } from './blink-tapper/card';
import { CARD as MERGE_RUSH_CARD } from './double-fusion/card';
import { CARD as TENTACULES_CARD } from './tentacules/card';
import { CARD as VORTEX_CARD } from './vortex/card';
import { CARD as BRICK_PONG_CARD } from './brick-pong/card';
import { CARD as POPCORN_CARD } from './popcorn/card';
import { CARD as PUFF_CARD } from './puff-up/card';
import { CARD as CORE_CARD } from './core-breaker/card';
import { CARD as COLOR_BAZAR_CARD } from './color-bazar/card';
import { CARD as ORBICUBE_CARD } from './orbicube/card';
import { CARD as WATERWORLD_CARD } from './waterworld/card';
import { CARD as JUMP_ON_ME_CARD } from './jump-on-me/card';
import { CARD as CHAINED_COOP_CARD } from './chained-coop/card';
import { CARD as CLIMB_DUO_CARD } from './climb-duo/card';
import { CARD as MAZE_DUO_CARD } from './maze-duo/card';
import { CARD as TALE_CLASH_CARD } from './tale-clash/card';
import { CARD as BEACH_HUNT_CARD } from './beach-hunt/card';
import { CARD as ORBIT_HOP_CARD } from './orbit-hop/card';
import type { GameCard } from '../core/types';

/**
 * The hub catalogue: one import per game, and nothing else.
 *
 * Every card lives in its own `games/<slug>/card.ts` beside the game — including
 * the ones still `soon`, whose folder holds only a card and its art. So adding or
 * removing a game touches one directory plus one line here
 * (docs/design/illustrations.md §1).
 *
 * The imports are **written out** rather than discovered with `import.meta.glob`.
 * A glob is a Vite-only transform, so it would break any node-run test that
 * imports this file; it is untyped; and it would throw away the curated order
 * below, which docs/specs/hub.md §2 requires.
 */
export const GAMES: GameCard[] = [
  RANDOM_GAME_CARD,
  TAP_DUEL_CARD,
  TAP_FIGHTER_CARD,
  SPILL_CARD,
  BUMP_RELAY_CARD,
  GOAT_SIEGE_CARD,
  SLING_PUCK_CARD,
  CAT_AND_MOUSE_CARD,
  SHAKE_SPRINT_CARD,
  STEADY_HAND_CARD,
  COMPASS_HUNT_CARD,
  GRID_ATTACK_CARD,
  SQUASH_MOSQUITOES_CARD,
  NEON_FALL_CARD,
  TAP_TAP_MUSIC_CARD,
  TTTT_CARD,
  HUNDRED_TAPS_CARD,
  UFO_HUNT_CARD,
  ALIENS_LOVE_COWS_CARD,
  TILES_SURFER_CARD,
  GRAVITY_SHOOTER_CARD,
  ASTEROID_RACE_CARD,
  COLOR_MATCH_CARD,
  COLOR_HUNT_CARD,
  MATH_CARD,
  TILT_RACE_CARD,
  SCREAM_METER_CARD,
  DARK_CARD,
  CROWD_RACE_CARD,
  RHINO_SPIN_CARD,
  MAXIMUM_JUMP_CARD,
  BLINK_TAPPER_CARD,
  MERGE_RUSH_CARD,
  TENTACULES_CARD,
  VORTEX_CARD,
  BRICK_PONG_CARD,
  POPCORN_CARD,
  PUFF_CARD,
  CORE_CARD,
  COLOR_BAZAR_CARD,
  ORBICUBE_CARD,
  WATERWORLD_CARD,
  JUMP_ON_ME_CARD,
  CHAINED_COOP_CARD,
  CLIMB_DUO_CARD,
  MAZE_DUO_CARD,
  TALE_CLASH_CARD,
  BEACH_HUNT_CARD,
  ORBIT_HOP_CARD,
];

/** Display order by status. One entry per value of `GameCard['status']`. */
const ORDER = { live: 0, soon: 1 } as const;

/** Catalogue in display order. */
export function catalogue(): GameCard[] {
  return [...GAMES].sort((a, b) => ORDER[a.status] - ORDER[b.status]);
}
