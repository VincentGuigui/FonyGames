import type { GameCard } from '../../core/types';
import { PLAYERS } from '../../../../shared/players';
import art from './art/card.png?url&no-inline';

/**
 * Waterworld's hub card. Contract: docs/design/illustrations.md
 *
 * **This file is a leaf.** It may import only `core/types`, `shared/players`
 * and its own `art/` — the hub imports every card, so one import of this
 * game's runtime would put the whole game in the hub's chunk.
 */
export const CARD: GameCard = {
  slug: 'waterworld',
  title: 'Waterworld',
  pitch: 'Swim out, drown, become the next island',
  concept: 'One sea for the whole world: where you drown, an island rises for everyone.',
  rules: ['Drag to swim. Breathe on land.', 'Pearls and chests go to the first there.', 'Every Monday, the sea takes it all back.'],
  art: { src: art, alt: 'A fox swimming between tiny islands made of drowned players, towards a treasure chest, a lighthouse in the distance' },
  fr: {
    pitch: 'Nagez au large, noyez-vous, devenez la prochaine île',
    concept: 'Une seule mer pour le monde entier : là où vous vous noyez, une île naît pour tous.',
    rules: ['Glissez pour nager. Respirez à terre.', 'Perles et coffres vont au premier arrivé.', 'Chaque lundi, la mer reprend tout.'],
    art: { alt: 'Un renard qui nage entre de petites îles faites de joueurs noyés, vers un coffre au trésor, un phare au loin' },
  },
  accent: '#22D3EE',
  players: PLAYERS.waterworld,
  duration: '90 s',
  inputs: ['touch'],
  tags: ['party', 'arcade'],
  modes: [
    { id: 'hunt', name: 'Treasure hunt', blurb: 'Bring back the most treasure.' },
    { id: 'far', name: 'Far out', blurb: 'Drown the furthest from the start.' },
  ],
  status: 'live',
};
