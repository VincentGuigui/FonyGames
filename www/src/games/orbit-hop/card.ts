import type { GameCard } from '../../core/types';
import { PLAYERS } from '../../../../shared/players';
import art from './art/card.svg?url&no-inline';

/**
 * Orbit Hop's hub card. Contract: docs/design/illustrations.md
 *
 * **This file is a leaf.** It may import only `core/types`, `shared/players`
 * and its own `art/` — the hub imports every card, so one import of this
 * game's runtime would put the whole game in the hub's chunk.
 */
export const CARD: GameCard = {
  slug: 'orbit-hop',
  title: 'Orbit Hop',
  pitch: 'Tap to let go. Catch the next planet. Climb',
  concept: 'Let go at the right moment and let gravity carry you up.',
  rules: ['Tap to let go of your planet.', 'Planets pull you in: get caught higher up.', 'Climb higher than the others.'],
  art: { src: art, alt: 'A column of glowing planets climbing into a starry sky, a bright ball leaving one orbit on a dotted line towards the next' },
  fr: {
    pitch: 'Touchez pour lâcher. Attrapez la planète suivante. Grimpez',
    concept: 'Lâchez au bon moment et laissez la gravité vous porter.',
    rules: ['Touchez pour lâcher votre planète.', 'Les planètes vous attirent : faites-vous capturer plus haut.', 'Grimpez plus haut que les autres.'],
    art: { alt: 'Une colonne de planètes lumineuses qui monte dans un ciel étoilé, une bille qui quitte une orbite en pointillés vers la suivante' },
  },
  accent: '#7C5CFF',
  players: PLAYERS['orbit-hop'],
  duration: '1 min',
  inputs: ['touch'],
  tags: ['party', 'arcade'],
  modes: [],
  status: 'live',
};
