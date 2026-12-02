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
  concept: 'Two phones held sideways, top to top, make one table: break the bricks between you, send the balls across, and keep them out of your end.',
  rules: [
    'Hold your phone sideways, its top against your opponent’s. Move your paddle with a finger, or by turning the phone.',
    'Every 7 bricks your balls break draws a bonus — or shrinks your opponent’s bar. The 🎁 bricks pay out on a hit.',
    'A ball past your paddle costs a life. 10 each; the last one with lives wins.',
  ],
  art: { src: art, alt: 'Two phones held sideways top to top, a paddle at each end and two walls of bricks back to back in the middle, balls flying across' },
  fr: {
    pitch: 'Le pong rencontre le casse-briques, téléphone contre téléphone',
    concept: 'Deux téléphones tenus à l’horizontale, haut contre haut, forment une seule table : cassez les briques entre vous, renvoyez les balles et gardez-les hors de votre camp.',
    rules: [
      'Tenez votre téléphone à l’horizontale, son haut contre celui de votre adversaire. Déplacez la raquette du doigt, ou en tournant le téléphone.',
      'Toutes les 7 briques cassées par vos balles, un bonus — ou une barre réduite pour l’adversaire. Les briques 🎁 paient à chaque touche.',
      'Une balle qui passe votre raquette coûte une vie. 10 chacun ; le dernier en vie gagne.',
    ],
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
