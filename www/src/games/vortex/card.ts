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
  concept: 'Race your pod down a twisting tunnel, seen from just behind it: turn your phone to ride round the wall, string the rings, dodge the fins and jump through the eye.',
  rules: [
    'Turn your phone like a wheel: your pod rides whichever wall is down. Or pick Drag and slide a finger.',
    'Rings fill your Flow and your speed; a fin or a wall empties it. Ride behind a rival for a slipstream.',
    'Swipe up to jump through the eye: it clears a wall and catches the boost orbs in the middle.',
  ],
  art: { src: art, alt: 'A small round pod seen from behind, diving into a swirling pink and cyan tunnel lit by speed rings, two rival pods ahead on the walls' },
  fr: {
    pitch: 'Surfez les parois du vortex. Le premier au cœur gagne',
    concept: 'Lancez votre pod dans un tunnel tourbillonnant, vu juste derrière lui : tournez le téléphone pour longer la paroi, enchaînez les anneaux, évitez les ailerons et sautez par l’œil.',
    rules: [
      'Tournez le téléphone comme un volant : votre pod roule sur la paroi du bas. Ou choisissez Glisser et faites glisser un doigt.',
      'Les anneaux remplissent votre Flow et votre vitesse ; un aileron ou un mur le vide. Roulez derrière un rival pour l’aspiration.',
      'Balayez vers le haut pour sauter par l’œil : on passe un mur et on attrape les orbes au centre.',
    ],
    art: { alt: 'Un petit pod rond vu de derrière, plongeant dans un tunnel rose et cyan tourbillonnant éclairé d’anneaux, deux pods rivaux devant sur les parois' },
  },
  accent: '#D946EF',
  players: PLAYERS.vortex,
  duration: '1–2 min',
  inputs: ['orientation', 'touch'],
  tags: ['party', 'arcade'],
  modes: [
    { id: 'race', name: 'Race', blurb: 'First to the core wins' },
    { id: 'collapse', name: 'Collapse', blurb: 'The tunnel caves in behind you. Last pod flying wins' },
  ],
  /** Steering turns the phone in the plane the OS rotates the page in: it must not (spec §2.1). */
  screen: { orientation: 'portrait', fullscreen: true },
  status: 'live',
};
