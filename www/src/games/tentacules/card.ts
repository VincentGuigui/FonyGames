import type { GameCard } from '../../core/types';
import { PLAYERS } from '../../../../shared/players';
import art from './art/card.svg?url&no-inline';

/**
 * Tentacules' hub card. Contract: docs/design/illustrations.md
 *
 * **This file is a leaf.** It may import only `core/types`, `shared/players`
 * and its own `art/` — the hub imports every card, so one import of this
 * game's runtime would put the whole game in the hub's chunk.
 */
export const CARD: GameCard = {
  slug: 'tentacules',
  title: 'Tentacules',
  pitch: 'Climb a wall of pegs, one tentacle at a time',
  concept: 'Climb higher than everyone on the same wall.',
  rules: [
    'Drag a tentacle onto a higher peg to climb.',
    'Pull the octopus back and let go to leap.',
    'Hang by one tentacle too long and you fall.',
  ],
  art: { src: art, alt: 'A cute coral octopus hanging from two pegs on a reef wall' },
  fr: {
    pitch: 'Escaladez un mur de plots, une tentacule à la fois',
    concept: 'Grimpez plus haut que tout le monde sur le même mur.',
    rules: [
      'Glissez une tentacule sur un plot plus haut pour grimper.',
      'Tirez la pieuvre en arrière et lâchez pour bondir.',
      'Suspendue à une seule tentacule trop longtemps, elle tombe.',
    ],
    art: { alt: 'Une pieuvre corail toute mignonne suspendue à deux plots sur un mur de récif' },
  },
  accent: '#FF7F6E',
  players: PLAYERS.tentacules,
  duration: '1–2 min',
  inputs: ['touch'],
  tags: ['party', 'arcade'],
  modes: [
    { id: 'trial', name: 'Time trial', blurb: 'Climb as high as you can in one minute' },
    { id: 'summit', name: 'Summit', blurb: 'First to the 25 m line wins' },
  ],
  status: 'live',
};
