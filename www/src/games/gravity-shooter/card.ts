import type { GameCard } from '../../core/types';
import { PLAYERS } from '../../../../shared/players';
import art from './art/card.svg?url&no-inline';

/**
 * Gravity Shooter's hub card. Contract: docs/design/illustrations.md
 *
 * **This file is a leaf.** It may import only `core/types`, `shared/players` and its
 * own `art/`. The hub imports every card, so one import of this game's runtime would
 * put the whole game in the hub's chunk — `www/src/games/cards.test.mjs` enforces it.
 *
 * The pitch is copied verbatim from docs/specs/README.md; changing it here without
 * changing the spec is a bug.
 */
export const CARD: GameCard = {
  slug: 'gravity-shooter',
  title: 'Gravity Shooter',
  pitch: 'Leverage the planets’ gravity to destroy the enemy',
  concept: 'Aim at your opponent’s ship and destroy it.',
  rules: [
    'Use gravity to bend your missile’s path to your advantage.',
    'The longer the flight, the harder the hit.',
  ],
  art: { src: art, alt: 'A missile curving hard around a planet toward a distant starship' },
  fr: {
    pitch: 'Exploitez la gravité des planètes pour détruire l’ennemi',
    concept: 'Visez et détruisez le vaisseau de votre adversaire.',
    rules: [
      'Tirez parti de la gravité pour améliorer la trajectoire de votre missile.',
      'Plus le vol est long, plus l’impact est fort.',
    ],
    art: { alt: 'Un missile courbant fortement autour d’une planète vers un vaisseau lointain' },
  },
  accent: '#818CF8',
  players: PLAYERS['gravity-shooter'],
  duration: '1–3 min',
  inputs: ['touch'],
  tags: ['duel', 'arcade', 'strategy'],
  modes: [
    { id: 'together', name: 'Both at once', blurb: 'Fire at will. Missiles that meet blow each other up.' },
    { id: 'turns', name: 'Turn by turn', blurb: 'One shot each, one after the other.' },
  ],
  status: 'live',
};
