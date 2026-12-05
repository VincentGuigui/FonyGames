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
  concept: 'Race your pod down a twisting tunnel, seen from just behind it: turn your phone to ride round the wall, string the rings, dodge the fins and fly through the eye.',
  rules: [
    'Turn your phone like a wheel: your pod rides whichever wall is down. Or pick Drag and slide a finger.',
    'Every ring you fly through is +5 % speed, up to +50 %; a fin or a wall costs it. Ride behind a rival for a slipstream.',
    'Double tap after 15 rings to fly through the centre for 3 s, walls cleared. Tap after 20 rings for a 2× boost for 3 s.',
  ],
  art: { src: art, alt: 'A small grey and red fighter ship seen from behind, diving into a swirling pink and cyan tunnel lit by speed rings, two rival pods ahead on the walls' },
  fr: {
    pitch: 'Surfez les parois du vortex. Le premier au cœur gagne',
    concept: 'Lancez votre pod dans un tunnel tourbillonnant, vu juste derrière lui : tournez le téléphone pour longer la paroi, enchaînez les anneaux, évitez les ailerons et traversez l’œil.',
    rules: [
      'Tournez le téléphone comme un volant : votre pod roule sur la paroi du bas. Ou choisissez Glisser et faites glisser un doigt.',
      'Chaque anneau traversé donne +5 % de vitesse, jusqu’à +50 % ; un aileron ou un mur le fait perdre. Roulez derrière un rival pour l’aspiration.',
      'Double tap après 15 anneaux pour traverser le centre pendant 3 s, murs évités. Tap après 20 anneaux pour un boost ×2 pendant 3 s.',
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
