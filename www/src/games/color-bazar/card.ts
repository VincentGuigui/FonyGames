import type { GameCard } from '../../core/types';
import { PLAYERS } from '../../../../shared/players';
import art from './art/card.svg?url&no-inline';

/**
 * Color Bazar's hub card. Contract: docs/design/illustrations.md
 *
 * **This file is a leaf.** It may import only `core/types`, `shared/players`
 * and its own `art/` — the hub imports every card, so one import of this
 * game's runtime would put the whole game in the hub's chunk.
 */
export const CARD: GameCard = {
  slug: 'color-bazar',
  title: 'Color Bazar',
  pitch: 'Phones on the table. Grab your colour, on any of them',
  concept: 'Tap your colour as soon as it shows, on any phone on the table.',
  rules: ['Lay every phone flat, in the middle of the table.', 'Tap someone else’s colour and they get the point.', 'Some colours may belong to nobody.'],
  art: { src: art, alt: 'Three phones flat on a table, two coloured squares on each, hands reaching in from every side' },
  fr: {
    pitch: 'Téléphones sur la table. Attrapez votre couleur partout',
    concept: 'Touchez votre couleur dès qu’elle apparaît, sur n’importe quel téléphone.',
    rules: ['Posez tous les téléphones à plat, au milieu de la table.', 'La couleur d’un autre lui donne le point.', 'Certaines couleurs peuvent n’être à personne.'],
    art: { alt: 'Trois téléphones à plat sur une table, deux carrés de couleur sur chacun, des mains qui arrivent de tous les côtés' },
  },
  accent: '#F43F5E',
  players: PLAYERS['color-bazar'],
  duration: '1 min',
  inputs: ['touch'],
  tags: ['party', 'arcade'],
  modes: [],
  status: 'live',
};
