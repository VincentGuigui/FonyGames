import type { Perk } from '../../../../shared/orbitHop';

/** How each bonus and malus looks and is announced. Spec: docs/specs/games/orbit-hop.md §2.3 */
export const PERK_LOOK: Record<Perk, { emoji: string; name: { en: string; fr: string }; hint: { en: string; fr: string } }> = {
  grapple: { emoji: '🪝', name: { en: 'Grapple', fr: 'Grappin' }, hint: { en: 'Tap a planet to reel yourself in', fr: 'Touchez une planète pour vous y tracter' } },
  autopilot: { emoji: '🤖', name: { en: 'Autopilot', fr: 'Pilote auto' }, hint: { en: 'The next hops fly themselves', fr: 'Les prochains sauts se font tout seuls' } },
  rocket: { emoji: '🚀', name: { en: 'Rocket', fr: 'Fusée' }, hint: { en: 'Straight up!', fr: 'Tout droit vers le haut !' } },
  portal: { emoji: '🌀', name: { en: 'Portal', fr: 'Portail' }, hint: { en: 'Far ahead in a flash', fr: 'Loin devant en un éclair' } },
  fall: { emoji: '⬇️', name: { en: 'Fall', fr: 'Chute' }, hint: { en: 'Back down a few planets', fr: 'Quelques planètes plus bas' } },
  spin: { emoji: '🌪️', name: { en: 'Spin', fr: 'Tournis' }, hint: { en: 'Your orbit spins faster', fr: 'Votre orbite tourne plus vite' } },
  heavy: { emoji: '🧲', name: { en: 'Heavy', fr: 'Gravité forte' }, hint: { en: 'Gravity pulls harder', fr: 'La gravité tire plus fort' } },
  moon: { emoji: '🌚', name: { en: 'Moons', fr: 'Lunes' }, hint: { en: 'An extra moon on every planet', fr: 'Une lune de plus sur chaque planète' } },
  asteroid: { emoji: '☄️', name: { en: 'Asteroid', fr: 'Astéroïde' }, hint: { en: 'Leave this planet before it hits!', fr: 'Quittez cette planète avant l’impact !' } },
  lift: { emoji: '💫', name: { en: 'Gravity+', fr: 'Gravité+' }, hint: { en: 'The other planets pull you on', fr: 'Les autres planètes vous attirent' } },
};
