import type { GameCard } from '../../core/types';
import { PLAYERS } from '../../../../shared/players';
import art from './art/card.png?url&no-inline';

/**
 * Chained Coop's hub card. Contract: docs/design/illustrations.md
 *
 * **This file is a leaf.** It may import only `core/types`, `shared/players`
 * and its own `art/` — the hub imports every card, so one import of this
 * game's runtime would put the whole game in the hub's chunk.
 */
export const CARD: GameCard = {
  slug: 'chained-coop',
  title: 'Chained Coop',
  pitch: 'Chained together. Get rich, or get dragged',
  concept: 'All tied by one elastic cable: reach the flag together, and the richest pulls the others.',
  rules: ['Thumb left or right to run, up to jump or climb.', 'Coins make you heavy: drag them, or hold them.', 'Too heavy? Empty your pockets, one tap at a time.'],
  art: { src: art, alt: 'Pixel-art platforms over a pit: a fox with many coins drags a frog along by a cable, while a panda hangs off the edge' },
  fr: {
    pitch: 'Tous enchaînés. Soyez riche, ou faites-vous traîner',
    concept: 'Tous reliés par un câble élastique : atteignez le drapeau ensemble, le plus riche tire les autres.',
    rules: ['Pouce à gauche ou à droite pour courir, en haut pour sauter.', 'Les pièces alourdissent : tirez les autres, ou retenez-les.', 'Trop lourd ? Videz vos poches, une pièce par appui.'],
    art: { alt: 'Des plateformes en pixels au-dessus d’un gouffre : un renard plein de pièces traîne une grenouille au bout d’un câble, un panda pend dans le vide' },
  },
  accent: '#F0502E',
  players: PLAYERS['chained-coop'],
  duration: '~2 min',
  inputs: ['touch'],
  /* The way runs across: held sideways, one sees where one is going. */
  screen: { orientation: 'landscape', fullscreen: true },
  tags: ['party', 'arcade'],
  modes: [],
  status: 'live',
};
