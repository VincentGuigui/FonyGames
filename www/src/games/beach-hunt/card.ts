import type { GameCard } from '../../core/types';
import { PLAYERS } from '../../../../shared/players';
import art from './art/card.svg?url&no-inline';

/**
 * Beach Hunt's hub card. Contract: docs/design/illustrations.md
 *
 * **This file is a leaf.** It may import only `core/types`, `shared/players`
 * and its own `art/` — the hub imports every card, so one import of this
 * game's runtime would put the whole game in the hub's chunk.
 */
export const CARD: GameCard = {
  slug: 'beach-hunt',
  title: 'Beach Hunt',
  pitch: 'Detect, dig, pry it open. The beach pays the fastest',
  concept: 'Dig up the treasures and bag them before the others.',
  rules: ['Sweep the detector to find metal.', 'Swipe to dig; drag a find to your bag.', 'The wrong tool breaks things.'],
  art: { src: art, alt: 'A beach seen from above, a metal detector over a half-dug hole with a chest showing, a beach ball and a gold coin nearby' },
  fr: {
    pitch: 'Détectez, creusez, forcez. La plage paie les plus rapides',
    concept: 'Déterrez les trésors et mettez-les dans le sac avant les autres.',
    rules: ['Passez le détecteur pour trouver le métal.', 'Glissez pour creuser ; tirez une trouvaille vers le sac.', 'Le mauvais outil casse tout.'],
    art: { alt: 'Une plage vue du dessus, un détecteur de métaux au-dessus d’un trou où dépasse un coffre, un ballon et une pièce d’or à côté' },
  },
  accent: '#F2B544',
  players: PLAYERS['beach-hunt'],
  duration: '2 min',
  inputs: ['touch'],
  tags: ['party', 'arcade'],
  modes: [],
  status: 'live',
};
