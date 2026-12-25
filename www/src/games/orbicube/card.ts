import type { GameCard } from '../../core/types';
import { PLAYERS } from '../../../../shared/players';
import art from './art/card.svg?url&no-inline';

/**
 * Orbicube's hub card. Contract: docs/design/illustrations.md
 *
 * **This file is a leaf.** It may import only `core/types`, `shared/players`
 * and its own `art/` — the hub imports every card, so one import of this
 * game's runtime would put the whole game in the hub's chunk.
 */
export const CARD: GameCard = {
  slug: 'orbicube',
  title: 'Orbicube',
  pitch: 'Turn the rings. Bring every colour back together',
  concept: 'Turn the rings to put the beads back into groups of one colour.',
  rules: ['Drag a ring: its beads turn with it.', 'Each puzzle is a little more mixed than the last.', 'Solve as many as you can before time runs out.'],
  art: { src: art, alt: 'Nine crossing rings strung with coloured beads, one ring dark and turning under a finger' },
  fr: {
    pitch: 'Tournez les cercles, rassemblez les couleurs',
    concept: 'Tournez les cercles pour regrouper les billes par couleur.',
    rules: ['Faites glisser un cercle : ses billes tournent avec lui.', 'Chaque puzzle est un peu plus mélangé que le précédent.', 'Résolvez-en le plus possible avant la fin du temps.'],
    art: { alt: 'Neuf cercles entrecroisés garnis de billes de couleur, l’un d’eux, foncé, tourne sous un doigt' },
  },
  accent: '#F59E0B',
  players: PLAYERS.orbicube,
  duration: '2 min',
  inputs: ['touch'],
  tags: ['strategy', 'party'],
  modes: [
    { id: 'race', name: 'Race', blurb: 'Same puzzles for everyone. Solve the most.' },
    { id: 'coop', name: 'Co-op', blurb: 'One puzzle for all. Each turns only their own rings.' },
  ],
  status: 'live',
};
