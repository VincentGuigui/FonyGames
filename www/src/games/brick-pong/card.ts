import type { GameCard } from '../../core/types';
import { PLAYERS } from '../../../../shared/players';
import art from './art/card.svg?url&no-inline';

/**
 * Brick Pong's hub card. Contract: docs/design/illustrations.md
 *
 * **This file is a leaf.** It may import only `core/types`, `shared/players`
 * and its own `art/` — the hub imports every card, so one import of this
 * game's runtime would put the whole game in the hub's chunk.
 */
export const CARD: GameCard = {
  slug: 'brick-pong',
  title: 'Brick Pong',
  pitch: 'Pong meets brick breaker, phone to phone',
  concept: 'Your two phones make one table, with one wall of bricks between you.',
  rules: ['Break through the bricks to reach your opponent’s side.', 'Hit a 🎁 brick for a bonus.', 'Lose your last ball and you lose a life.'],
  art: { src: art, alt: 'Two phones held sideways top to top, a paddle at each end and two walls of bricks back to back in the middle, balls flying across' },
  fr: {
    pitch: 'Le pong rencontre le casse-briques, téléphone contre téléphone',
    concept: 'Vos deux téléphones forment une seule table, avec un seul mur de briques entre vous.',
    rules: ['Percez les briques pour atteindre le camp adverse.', 'Touchez une brique 🎁 pour un bonus.', 'Perdez votre dernière balle, perdez une vie.'],
    art: { alt: 'Deux téléphones à l’horizontale haut contre haut, une raquette à chaque bout et deux murs de briques dos à dos au milieu, des balles qui traversent' },
  },
  accent: '#60A5FA',
  players: PLAYERS['brick-pong'],
  duration: '2–5 min',
  inputs: ['touch', 'orientation'],
  tags: ['party', 'arcade'],
  modes: [{ id: 'classic', name: '10 lives', blurb: 'Last one with lives wins' }],
  /** Sideways, and locked there: turning the phone steers the paddle, not the page (§4, §5). */
  screen: { orientation: 'landscape', fullscreen: true },
  status: 'live',
};
