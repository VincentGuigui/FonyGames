import type { GameCard } from '../../core/types';
import { PLAYERS } from '../../../../shared/players';
import art from './art/card.png?url&no-inline';

/**
 * Maze Duo's hub card. Contract: docs/design/illustrations.md
 *
 * **This file is a leaf.** It may import only `core/types`, `shared/players`
 * and its own `art/` — the hub imports every card, so one import of this
 * game's runtime would put the whole game in the hub's chunk.
 */
export const CARD: GameCard = {
  slug: 'maze-duo',
  title: 'Maze Duo',
  pitch: 'One is lost in the dark. The other holds the light',
  concept: 'In pairs: one walks a dark maze, the other sees it from above and lights the way. Most coins out wins.',
  rules: ['Talk! What one meets shows on the other’s map.', 'Traps and monsters cost coins, or send you back.', 'Tap a monster together to beat it.'],
  art: { src: art, alt: 'A fox at a dark crossing of a maze, a light coming down over one corridor and two eyes shining in the other' },
  fr: {
    pitch: 'L’un est perdu dans le noir. L’autre tient la lumière',
    concept: 'En duo : l’un marche dans un labyrinthe sombre, l’autre le voit d’en haut et l’éclaire. Le plus de pièces sorties gagne.',
    rules: ['Parlez-vous ! Ce que l’un croise s’affiche sur la carte.', 'Pièges et monstres coûtent des pièces, ou renvoient.', 'Tapez un monstre à deux pour le vaincre.'],
    art: { alt: 'Un renard à un croisement sombre d’un labyrinthe, une lumière qui descend sur un couloir et deux yeux qui brillent dans l’autre' },
  },
  accent: '#8B7CF6',
  players: PLAYERS['maze-duo'],
  duration: '2–4 min',
  inputs: ['touch', 'orientation'],
  screen: { orientation: 'free', fullscreen: true },
  tags: ['party', 'intense'],
  modes: [],
  status: 'live',
};
