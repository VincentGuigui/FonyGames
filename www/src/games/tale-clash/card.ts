import type { GameCard } from '../../core/types';
import { PLAYERS } from '../../../../shared/players';
import art from './art/card.svg?url&no-inline';

/**
 * Tale Clash's hub card. Contract: docs/design/illustrations.md
 *
 * **This file is a leaf.** It may import only `core/types`, `shared/players`
 * and its own `art/` — the hub imports every card, so one import of this
 * game's runtime would put the whole game in the hub's chunk.
 */
export const CARD: GameCard = {
  slug: 'tale-clash',
  title: 'Tale Clash',
  pitch: 'Fairy beats dragon. Troll beats fairy. Pick your hero',
  concept: 'Each hero beats the next two round the star.',
  rules: ['Pick a hero in secret.', 'Beat as many players as you can.', 'Read what the table played last.'],
  art: { src: art, alt: 'A pentacle with five storybook heroes on its points — fairy, dragon, wizard, troll and knight — and arrows between them' },
  fr: {
    pitch: 'La fée bat le dragon. Le troll bat la fée. Choisissez votre héros',
    concept: 'Chaque héros bat les deux suivants autour de l’étoile.',
    rules: ['Choisissez un héros en secret.', 'Battez le plus de joueurs possible.', 'Lisez ce que la table a joué au tour d’avant.'],
    art: { alt: 'Un pentacle avec cinq héros de conte à ses pointes — fée, dragon, sorcier, troll et chevalier — et des flèches entre eux' },
  },
  accent: '#A78BFA',
  players: PLAYERS['tale-clash'],
  duration: '~2 min',
  inputs: ['touch'],
  tags: ['party'],
  modes: [
    { id: 'classic', name: 'Classic', blurb: 'Most points after seven turns' },
    { id: 'survival', name: 'Survival', blurb: 'Beat no one, you’re out' },
  ],
  status: 'live',
};
