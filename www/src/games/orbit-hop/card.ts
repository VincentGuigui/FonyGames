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
  pitch: 'Travel from planet to planet, as high as you can',
  concept: 'Hop from planet to planet, to infinity and beyond.',
  rules: ['One tap to take off.', 'Planets pull you in.', 'Watch out for barren moons and black holes.'],
  art: { src: art, alt: 'A column of glowing planets climbing into a starry sky, a bright ball leaving one orbit on a dotted line towards the next' },
  fr: {
    pitch: 'Voyagez de planète en planète, le plus haut possible',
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
    { id: 'classic', name: 'Normal', blurb: '3 minutes to get as high as you can.' },
    { id: 'infinite', name: 'Infinite', blurb: 'An endless map. Beat the world record.' },
  ],
  status: 'live',
};
