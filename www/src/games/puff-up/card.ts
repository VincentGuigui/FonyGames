import type { GameCard } from '../../core/types';
import { PLAYERS } from '../../../../shared/players';
import art from './art/card.svg?url&no-inline';

/**
 * Puff Up's hub card. Contract: docs/design/illustrations.md
 *
 * **This file is a leaf.** It may import only `core/types`, `shared/players`
 * and its own `art/` — the hub imports every card, so one import of this
 * game's runtime would put the whole game in the hub's chunk.
 */
export const CARD: GameCard = {
  slug: 'puff-up',
  title: 'Puff Up',
  pitch: "Pump it up. Don't let it pop",
  concept: 'Press to inflate, tie it off to bank the points before it bursts.',
  rules: ['The more it swells, the more points it is worth.', 'Stay alert, and stop inflating before it bursts.'],
  art: { src: art, alt: 'A big glossy balloon swelling over a finger pressed on a screen, a smaller one bursting into confetti beside it, a gold one waiting' },
  fr: {
    pitch: 'Gonflez-le. Sans le faire éclater',
    concept: 'Appuyez pour gonfler, validez pour encaisser les points avant qu’il n’éclate.',
    rules: ['Plus il gonfle, plus il vous rapporte de points.', 'Soyez vigilant et arrêtez de gonfler avant qu’il n’éclate.'],
    art: { alt: 'Un gros ballon brillant qui gonfle sous un doigt posé sur l’écran, un plus petit qui éclate en confettis à côté, un doré qui attend' },
  },
  accent: '#FF5C8A',
  players: PLAYERS['puff-up'],
  duration: '1 min',
  inputs: ['touch'],
  tags: ['party', 'arcade'],
  modes: [],
  status: 'live',
};
