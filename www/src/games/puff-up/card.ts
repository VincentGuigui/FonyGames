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
  concept: 'Hold to inflate, let go to bank — before it bursts.',
  rules: ['Hold to blow it up, let go to bank its size.', 'It buzzes faster as it nears bursting.', 'Burst, it scores nothing; gold pays triple.'],
  art: { src: art, alt: 'A big glossy balloon swelling over a finger pressed on a screen, a smaller one bursting into confetti beside it, a gold one waiting' },
  fr: {
    pitch: 'Gonflez-le. Sans le faire éclater',
    concept: 'Maintenez pour gonfler, lâchez pour encaisser, avant qu’il éclate.',
    rules: ['Maintenez pour gonfler, lâchez pour encaisser sa taille.', 'Il vibre de plus en plus vite avant d’éclater.', 'Éclaté, il ne rapporte rien ; l’or rapporte triple.'],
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
