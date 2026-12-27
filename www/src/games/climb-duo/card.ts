import type { GameCard } from '../../core/types';
import { PLAYERS } from '../../../../shared/players';
import art from './art/card.png?url&no-inline';

/**
 * Climb Duo's hub card. Contract: docs/design/illustrations.md
 *
 * **This file is a leaf.** It may import only `core/types`, `shared/players`
 * and its own `art/` — the hub imports every card, so one import of this
 * game's runtime would put the whole game in the hub's chunk.
 */
export const CARD: GameCard = {
  slug: 'climb-duo',
  title: 'Climb Duo',
  pitch: 'One drops the blocks. The other climbs them',
  concept: 'In pairs: one builds with falling blocks, the other climbs them. First duo at the flag wins.',
  rules: ['Climbers step up one block at a time.', 'Two blocks on the head squash them, and cost a row.', 'Halfway up, swap! Several lines at once hit the others.'],
  art: { src: art, alt: 'A fox halfway up a staircase of coloured blocks, a piece coming down beside it and a flag at the top' },
  fr: {
    pitch: 'L’un pose les blocs. L’autre les escalade',
    concept: 'En duo : l’un construit avec des blocs qui tombent, l’autre les escalade. Le premier duo au drapeau gagne.',
    rules: ['On ne grimpe qu’un bloc à la fois.', 'Deux blocs sur la tête : écrasé, et une ligne en moins.', 'À mi-hauteur, on échange ! Plusieurs lignes : attaque.'],
    art: { alt: 'Un renard à mi-hauteur d’un escalier de blocs colorés, une pièce qui descend à côté de lui et un drapeau au sommet' },
  },
  accent: '#5B8DEF',
  players: PLAYERS['climb-duo'],
  duration: '1–3 min',
  inputs: ['touch'],
  screen: { orientation: 'portrait', fullscreen: true },
  tags: ['party', 'arcade'],
  modes: [],
  status: 'live',
};
