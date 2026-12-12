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
  concept: 'Hop from planet to planet, to infinity and beyond.',
  rules: ['One tap to take off.', 'Planets pull you in.', 'Watch out for barren moons and black holes.'],
  art: { src: art, alt: 'A column of glowing planets climbing into a starry sky, a bright ball leaving one orbit on a dotted line towards the next' },
  fr: {
    pitch: 'Touchez pour lâcher. Attrapez la planète suivante. Grimpez',
    concept: 'Sautez de planète en planète, vers l’infini et au-delà.',
    rules: ['Un tap pour décoller.', 'Les planètes vous attirent.', 'Attention aux lunes arides et aux trous noirs.'],
    art: { alt: 'Une colonne de planètes lumineuses qui monte dans un ciel étoilé, une bille qui quitte une orbite en pointillés vers la suivante' },
  },
  accent: '#7C5CFF',
  players: PLAYERS['orbit-hop'],
  duration: '3 min',
  inputs: ['touch'],
  tags: ['party', 'arcade'],
  modes: [
    { id: 'classic', name: 'Normal', blurb: 'Highest planet in three minutes' },
    { id: 'infinite', name: 'Infinite', blurb: 'One endless map, always the same, no clock' },
  ],
  status: 'live',
};
