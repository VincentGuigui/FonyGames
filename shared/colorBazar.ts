/**
 * Color Bazar's deal. Spec: docs/specs/games/color-bazar.md §2
 *
 * Pure, shared by the phones and the referee: which colour each player has, and
 * which two squares each phone shows when, all from the round's seed.
 */

export const BAZAR_ROUND_MS = 60_000;
/** How many colours are dealt at least; the ones nobody owns are decoys. */
export const MIN_COLOURS = 4;
/** How long a pair shows, at the start of the round and at its end. */
export const SHOW_FIRST_MS = 2200;
export const SHOW_LAST_MS = 1400;
/** How long a phone stays dark between pairs. */
export const DARK_MIN_MS = 500;
export const DARK_MAX_MS = 1700;

/** Most distinct first, as a small table uses only the first few. Their shapes are `art/shapes.svg`'s, in this order. */
export const COLOURS = [
  { hex: '#EF4444', name: { en: 'Red', fr: 'Rouge' } },
  { hex: '#2563EB', name: { en: 'Blue', fr: 'Bleu' } },
  { hex: '#FACC15', name: { en: 'Yellow', fr: 'Jaune' } },
  { hex: '#16A34A', name: { en: 'Green', fr: 'Vert' } },
  { hex: '#F8FAFC', name: { en: 'White', fr: 'Blanc' } },
  { hex: '#A21CAF', name: { en: 'Purple', fr: 'Violet' } },
  { hex: '#F97316', name: { en: 'Orange', fr: 'Orange' } },
  { hex: '#22D3EE', name: { en: 'Cyan', fr: 'Cyan' } },
] as const;

/** Two colours (indexes into `COLOURS`) on one phone, from `at` to `until`, in round time. */
export type Pair = { at: number; until: number; colours: [number, number] };

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: readonly T[], r: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j] as T, a[i] as T];
  }
  return a;
}

const inPlay = (players: number): number[] => COLOURS.slice(0, Math.max(MIN_COLOURS, players)).map((_, i) => i);

/** Each seat's colour, seat 0 first. */
export const coloursOf = (seed: number, players: number): number[] => shuffled(inPlay(players), rng(seed)).slice(0, players);

/** Every phone's pairs, seat 0's first, each in time order. */
export function buildDeal(seed: number, players: number): Pair[][] {
  const r = rng(seed ^ 0x5bd1e995);
  const deal = Array.from({ length: players }, () => {
    const pairs: Pair[] = [];
    let at = 200 + r() * 1300;
    for (;;) {
      const until = at + SHOW_FIRST_MS + (SHOW_LAST_MS - SHOW_FIRST_MS) * (at / BAZAR_ROUND_MS);
      if (until > BAZAR_ROUND_MS) return pairs;
      pairs.push({ at: Math.round(at), until: Math.round(until), colours: [0, 0] });
      at = until + DARK_MIN_MS + r() * (DARK_MAX_MS - DARK_MIN_MS);
    }
  });
  // One bag for the whole table, in the order the squares show, so every colour comes up as often.
  let bag: number[] = [];
  const draw = (not: number): number => {
    if (bag.length === 0) bag = shuffled(inPlay(players), r);
    const i = bag.findIndex((c) => c !== not);
    return bag.splice(i, 1)[0] as number;
  };
  for (const pair of deal.flat().sort((a, b) => a.at - b.at)) {
    const first = draw(-1);
    pair.colours = [first, draw(first)];
  }
  return deal;
}

/** The pair showing at round time `t`, as its index, or -1 in the dark. */
export const showing = (pairs: readonly Pair[], t: number): number => pairs.findIndex((p) => t >= p.at && t < p.until);

/** How a taken square is written down: one number per pair and side. */
export const squareId = (index: number, side: number): number => index * 2 + side;
