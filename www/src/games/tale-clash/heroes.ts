import type { Hero } from '../../../../shared/taleClash';

/** The heroes as the player sees them, and the line each brawl reads. Spec: docs/specs/games/tale-clash.md §2.1 */

type Text = { en: string; fr: string };

export const LOOK: Record<Hero, { emoji: string; name: Text }> = {
  fairy: { emoji: '🧚', name: { en: 'Fairy', fr: 'Fée' } },
  dragon: { emoji: '🐉', name: { en: 'Dragon', fr: 'Dragon' } },
  wizard: { emoji: '🧙', name: { en: 'Wizard', fr: 'Sorcier' } },
  troll: { emoji: '🧌', name: { en: 'Troll', fr: 'Troll' } },
  knight: { emoji: '⚔️', name: { en: 'Knight', fr: 'Chevalier' } },
};

export const LINES: Record<string, Text> = {
  'fairy>dragon': { en: 'The fairy sings the dragon to sleep with a lullaby!', fr: 'La fée endort le dragon d’une berceuse !' },
  'fairy>wizard': { en: 'The fairy undoes the wizard’s spell!', fr: 'La fée défait le sort du sorcier !' },
  'dragon>wizard': { en: 'The dragon torches the spellbook!', fr: 'Le dragon brûle le grimoire !' },
  'dragon>troll': { en: 'The dragon grills the troll!', fr: 'Le dragon fait griller le troll !' },
  'wizard>troll': { en: 'The wizard turns the troll to stone!', fr: 'Le sorcier pétrifie le troll !' },
  'wizard>knight': { en: 'The wizard turns the knight into a toad!', fr: 'Le sorcier change le chevalier en crapaud !' },
  'troll>knight': { en: 'The troll bonks the knight!', fr: 'Le troll assomme le chevalier !' },
  'troll>fairy': { en: 'The troll flattens the fairy!', fr: 'Le troll écrase la fée !' },
  'knight>fairy': { en: 'The knight traps the fairy in his helmet!', fr: 'Le chevalier attrape la fée dans son heaume !' },
  'knight>dragon': { en: 'The knight slays the dragon!', fr: 'Le chevalier terrasse le dragon !' },
};

/** What bursts over the loser when each matchup strikes, by `winner>loser`. */
export const BURST: Record<string, string> = {
  'fairy>dragon': '💤',
  'fairy>wizard': '✨',
  'dragon>wizard': '🔥',
  'dragon>troll': '🍖',
  'wizard>troll': '🪨',
  'wizard>knight': '🐸',
  'troll>knight': '💫',
  'troll>fairy': '💥',
  'knight>fairy': '🪖',
  'knight>dragon': '🗡️',
};
