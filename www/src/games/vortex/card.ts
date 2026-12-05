import type { GameCard } from '../../core/types';
import { PLAYERS } from '../../../../shared/players';
import art from './art/card.svg?url&no-inline';

/**
 * Vortex's hub card. Contract: docs/design/illustrations.md
 *
 * **This file is a leaf.** It may import only `core/types`, `shared/players`
 * and its own `art/` — the hub imports every card, so one import of this
 * game's runtime would put the whole game in the hub's chunk.
 */
export const CARD: GameCard = {
  slug: 'vortex',
  title: 'Vortex',
  pitch: 'Ride the vortex walls. First to the core wins',
  concept: 'Rings make you faster and unlock bonuses.',
  rules: [
    'Slide along the wall to line up the rings.',
    'Dodge fins and walls: they slow you down.',
    'Reach the finish line first.',
  ],
  art: { src: art, alt: 'A small grey and red fighter ship seen from behind, diving into a swirling pink and cyan tunnel lit by speed rings, two rival pods ahead on the walls' },
  fr: {
    pitch: 'Surfez les parois du vortex. Le premier au cœur gagne',
    concept: 'Les anneaux vous font accélérer et débloquent des bonus.',
    rules: [
      'Glissez le long de la paroi pour viser les anneaux.',
      'Évitez ailerons et murs : ils vous ralentissent.',
      'Franchissez la ligne d’arrivée en premier.',
    ],
    art: { alt: 'Un petit chasseur gris et rouge vu de derrière, plongeant dans un tunnel rose et cyan tourbillonnant éclairé d’anneaux, deux pods rivaux devant sur les parois' },
  },
  accent: '#D946EF',
  players: PLAYERS.vortex,
  duration: '1–2 min',
  inputs: ['orientation', 'touch'],
  tags: ['party', 'arcade'],
  modes: [
    { id: 'race', name: 'Race', blurb: 'First to the core wins' },
    { id: 'collapse', name: 'Collapse', blurb: 'The tunnel caves in behind you. Beat the wall to the line' },
  ],
  /** Steering turns the phone in the plane the OS rotates the page in: it must not (spec §2.1). */
  screen: { orientation: 'portrait', fullscreen: true },
  status: 'live',
};
