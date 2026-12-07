import type { GameCard } from '../../core/types';
import { PLAYERS } from '../../../../shared/players';
import art from './art/card.svg?url&no-inline';

/**
 * Popcorn's hub card. Contract: docs/design/illustrations.md
 *
 * **This file is a leaf.** It may import only `core/types`, `shared/players`
 * and its own `art/` — the hub imports every card, so one import of this
 * game's runtime would put the whole game in the hub's chunk.
 */
export const CARD: GameCard = {
  slug: 'popcorn',
  title: 'Popcorn',
  pitch: 'A hundred kernels pop. Catch them in mid-air',
  concept: 'Catch the popcorn before it leaves the screen.',
  rules: ['Tap a popcorn while it flies.', 'Everyone gets the same pops: be quicker.', 'Most popcorn wins.'],
  art: { src: art, alt: 'Golden corn kernels heaped at the bottom, popped popcorn flying up out of them on curved trails' },
  fr: {
    pitch: 'Cent grains éclatent. Attrapez-les en plein vol',
    concept: 'Attrapez le pop-corn avant qu’il quitte l’écran.',
    rules: ['Touchez un pop-corn pendant qu’il vole.', 'Tout le monde a les mêmes : soyez plus rapide.', 'Le plus de pop-corn gagne.'],
    art: { alt: 'Des grains de maïs dorés en tas en bas, des pop-corn qui s’en échappent en courbes' },
  },
  accent: '#F5B82E',
  players: PLAYERS.popcorn,
  duration: '~45 s',
  inputs: ['touch'],
  tags: ['party', 'arcade'],
  modes: [],
  status: 'live',
};
