import type { GameCard } from '../../core/types';
import { PLAYERS } from '../../../../shared/players';
import art from './art/card.svg?url&no-inline';

/**
 * Core Breaker's hub card. Contract: docs/design/illustrations.md
 *
 * **This file is a leaf.** It may import only `core/types`, `shared/players`
 * and its own `art/` — the hub imports every card, so one import of this
 * game's runtime would put the whole game in the hub's chunk.
 */
export const CARD: GameCard = {
  slug: 'core-breaker',
  title: 'Core Breaker',
  pitch: 'Smash through the spinning rings, crack the core',
  concept: 'Break a way through the spinning rings and hit the core.',
  rules: ['Tap or hold where you want to fire.', 'Gold bricks give you a bonus.', 'Grey bricks never break.'],
  art: { src: art, alt: 'A glowing core inside rings of bricks, three launchers round the edge firing balls in' },
  fr: {
    pitch: 'Traversez les anneaux qui tournent, brisez le noyau',
    concept: 'Frayez-vous un chemin entre les anneaux qui tournent et touchez le noyau.',
    rules: ['Touchez ou maintenez là où vous voulez tirer.', 'Les briques dorées donnent un bonus.', 'Les briques grises ne cassent jamais.'],
    art: { alt: 'Un noyau lumineux au cœur d’anneaux de briques, trois lanceurs autour qui tirent des balles' },
  },
  accent: '#FF6B00',
  players: PLAYERS['core-breaker'],
  duration: '3 min',
  inputs: ['touch'],
  tags: ['party', 'arcade'],
  modes: [
    { id: 'classic', name: 'Classic', blurb: 'Your balls reload. Gold bricks give bonuses.' },
    { id: 'avalanche', name: 'Avalanche', blurb: '50 balls each, bouncing until they hit the core. No bonuses.' },
  ],
  status: 'live',
};
