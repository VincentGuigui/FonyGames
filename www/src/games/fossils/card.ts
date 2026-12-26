import type { GameCard } from '../../core/types';
import { PLAYERS } from '../../../../shared/players';
import art from './art/card.svg?url&no-inline';

/**
 * Fossils' hub card. Contract: docs/design/illustrations.md
 *
 * **This file is a leaf.** It may import only `core/types`, `shared/players`
 * and its own `art/` — the hub imports every card, so one import of this
 * game's runtime would put the whole game in the hub's chunk.
 */
export const CARD: GameCard = {
  slug: 'fossils',
  title: 'Fossils',
  pitch: 'Climb, fall, turn to stone. Others will step on you',
  concept: 'One tower for the whole world: turn to stone, and everyone climbs on you.',
  rules: ['Slide to steer: you jump by yourself.', 'Tap a pose to turn to stone right there.', 'Every Monday, the tower crumbles.'],
  art: { src: art, alt: 'A climber leaping up a tower of players turned to stone: one with arms out, one a springboard, one all spikes' },
  fr: {
    pitch: 'Grimpez, tombez, pétrifiez-vous. On vous marchera dessus',
    concept: 'Une seule tour pour le monde entier : pétrifiez-vous, et tous grimpent sur vous.',
    rules: ['Glissez pour vous diriger : le saut est automatique.', 'Touchez une pose pour vous pétrifier sur place.', 'Chaque lundi, la tour s’écroule.'],
    art: { alt: 'Un grimpeur qui bondit le long d’une tour de joueurs pétrifiés : l’un bras tendus, l’un en ressort, l’un tout en piques' },
  },
  accent: '#D6A35C',
  players: PLAYERS.fossils,
  duration: '60 s',
  inputs: ['touch'],
  tags: ['party', 'arcade'],
  modes: [],
  status: 'live',
};
