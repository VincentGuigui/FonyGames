/**
 * Orbicube's figure and rules. Spec: docs/specs/games/orbicube.md §2
 *
 * Pure, shared by the phones and the referee: where the beads sit, what a turn
 * does, and every puzzle of a round from its seed.
 */

export const ORBI_ROUND_MS = 300_000;
/** The first puzzle is this many turns from solved, each next one a turn more. */
export const FIRST_MIX = 2;
/** Puzzles in a row with as many turns. */
const PER_LEVEL = 2;
/** The turns puzzle `index` is mixed by. */
export const turnsIn = (index: number): number => FIRST_MIX + Math.floor(index / PER_LEVEL);
export const FAMILIES = 3;
export const RINGS = 9;

export const ORBI_MODES = ['race', 'coop'] as const;
export type OrbiMode = (typeof ORBI_MODES)[number];
export const normaliseOrbiMode = (raw: unknown): OrbiMode =>
  raw !== null && typeof raw === 'object' && (raw as { mode?: unknown }).mode === 'coop' ? 'coop' : 'race';

/** Whether the round runs until the host ends it. */
export const normaliseOrbiEndless = (raw: unknown): boolean => raw !== null && typeof raw === 'object' && (raw as { endless?: unknown }).endless === true;

/** Ring radii, inner first, and the side of the triangle the centres sit on: the widest spacing of the beads. */
const RADII = [86, 113, 140] as const;
const SIDE = 105;
/** Half the figure's width, in the same units. */
export const HALF = SIDE / 2 + RADII[2];

export type Ring = { family: number; x: number; y: number; r: number; beads: number[]; angles: number[] };
export type Spot = { x: number; y: number; group: number };

function build(): { spots: Spot[]; rings: Ring[] } {
  const h = SIDE / Math.sqrt(3);
  const centres = [-90, 30, 150].map((a) => ({ x: h * Math.cos((a * Math.PI) / 180), y: h * Math.sin((a * Math.PI) / 180) }));
  const rings: Ring[] = centres.flatMap((c, family) => RADII.map((r) => ({ family, x: c.x, y: c.y, r, beads: [], angles: [] })));
  const spots: Spot[] = [];
  for (let f = 0; f < FAMILIES; f++) {
    const g = (f + 1) % FAMILIES;
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        const a = rings[f * 3 + i] as Ring;
        const b = rings[g * 3 + j] as Ring;
        const along = (a.r ** 2 - b.r ** 2 + SIDE ** 2) / (2 * SIDE);
        const off = Math.sqrt(a.r ** 2 - along ** 2);
        const ux = (b.x - a.x) / SIDE;
        const uy = (b.y - a.y) / SIDE;
        for (const side of [0, 1]) {
          const s = side === 0 ? off : -off;
          a.beads.push(spots.length);
          b.beads.push(spots.length);
          spots.push({ x: a.x + along * ux - s * uy, y: a.y + along * uy + s * ux, group: f * 2 + side });
        }
      }
    }
  }
  for (const ring of rings) {
    const at = (i: number): number => Math.atan2((spots[i] as Spot).y - ring.y, (spots[i] as Spot).x - ring.x);
    ring.beads.sort((a, b) => at(a) - at(b));
    ring.angles = ring.beads.map(at);
  }
  return { spots, rings };
}

/** The 54 places and the nine rings, each ring's places clockwise on screen. */
export const { spots: SPOTS, rings: FIGURE } = build();

/** A colour (0–5) per place; group g is colour g's own. */
export type Cells = string;
export const SOLVED: Cells = SPOTS.map((s) => s.group).join('');

/** `quarters` clockwise: each bead of the ring moves three places a quarter. */
export function turn(cells: Cells, ring: number, quarters: number): Cells {
  const beads = (FIGURE[ring] as Ring).beads;
  const out = [...cells];
  beads.forEach((from, i) => {
    out[beads[(((i + 3 * quarters) % 12) + 12) % 12] as number] = cells[from] as string;
  });
  return out.join('');
}

/** Whether each group holds only its own colour. */
export function groupsDone(cells: Cells): boolean[] {
  const done = Array.from({ length: 6 }, () => true);
  SPOTS.forEach(({ group }, i) => {
    if (cells[i] !== `${group}`) done[group] = false;
  });
  return done;
}
export const isSolved = (cells: Cells): boolean => groupsDone(cells).every(Boolean);

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The turns that mix puzzle `index`. Never twice running in one family: those merge or cancel out. */
export function mixOf(seed: number, index: number): { ring: number; quarters: number }[] {
  const r = rng(seed ^ Math.imul(index + 1, 0x9e3779b1));
  let family = Math.floor(r() * FAMILIES);
  return Array.from({ length: turnsIn(index) }, () => {
    family = (family + 1 + Math.floor(r() * 2)) % FAMILIES;
    return { ring: family * 3 + Math.floor(r() * 3), quarters: 1 + Math.floor(r() * 3) };
  });
}

export const puzzle = (seed: number, index: number): Cells => mixOf(seed, index).reduce((c, t) => turn(c, t.ring, t.quarters), SOLVED);

export type Turn = { ring: number; quarters: number };

export type Board = {
  /** Puzzles solved so far, which is also the index of the one in play. */
  solved: number;
  cells: Cells;
  /** Turns made on the puzzle in play, since it was last started over. */
  turns: number;
  /** Those since it last stood as it came, a letter each (`turnsOf`): there is no limit to how many. */
  made: string;
  /** Turns spent on the puzzles solved. */
  spent: number;
};

const letterOf = (t: Turn): string => String.fromCharCode(65 + t.ring * 3 + t.quarters - 1);
const turnsOf = (made: string): Turn[] => [...made].map((c) => ({ ring: Math.floor((c.charCodeAt(0) - 65) / 3), quarters: ((c.charCodeAt(0) - 65) % 3) + 1 }));

/** The turn that takes back the last one made, or null at the puzzle's start. */
export function undoOf(b: Board): Turn | null {
  const last = turnsOf(b.made.slice(-1))[0];
  return last ? { ring: last.ring, quarters: 4 - last.quarters } : null;
}

/** `made` with one more turn, those of the same ring running together. */
function withTurn(made: readonly Turn[], t: Turn): Turn[] {
  const last = made[made.length - 1];
  if (last?.ring !== t.ring) return [...made, t];
  const quarters = (last.quarters + t.quarters) % 4;
  return quarters === 0 ? made.slice(0, -1) : [...made.slice(0, -1), { ring: t.ring, quarters }];
}

export const firstBoard = (seed: number): Board => ({ solved: 0, cells: puzzle(seed, 0), turns: 0, made: '', spent: 0 });

/** A turn, the last one taken back, or the puzzle started over. */
export type Act = Turn | 'undo' | 'reset';

/** The board after an act, on to the next puzzle if that solves it. A turn taken back still counts; starting over clears the count. */
export function play(seed: number, b: Board, t: Act): Board {
  if (t === 'reset') return { ...b, cells: puzzle(seed, b.solved), turns: 0, made: '' };
  if (t === 'undo') {
    const back = undoOf(b);
    return back ? { ...b, cells: turn(b.cells, back.ring, back.quarters), made: b.made.slice(0, -1) } : b;
  }
  const cells = turn(b.cells, t.ring, t.quarters);
  const turns = b.turns + 1;
  if (!isSolved(cells)) return { ...b, cells, turns, made: b.made + letterOf(t) };
  return { solved: b.solved + 1, cells: puzzle(seed, b.solved + 1), turns: 0, made: '', spent: b.spent + turns };
}

const TURNS: readonly Turn[] = FIGURE.flatMap((_, ring) => [1, 2, 3].map((quarters) => ({ ring, quarters })));

/** How far the hint looks from each end; together, puzzles up to six turns away are solved outright. */
const FROM_SOLVED = 3;
const FROM_HERE = 3;
let nearSolved: Map<Cells, number> | null = null;

/** Every layout within `FROM_SOLVED` turns of solved, and how many. Built once, when first needed. */
function layoutsNearSolved(): Map<Cells, number> {
  if (nearSolved) return nearSolved;
  const known = new Map([[SOLVED, 0]]);
  let edge = [...known.keys()];
  for (let d = 1; d <= FROM_SOLVED; d++) {
    const next: Cells[] = [];
    for (const from of edge) {
      for (const t of TURNS) {
        const to = turn(from, t.ring, t.quarters);
        if (known.has(to)) continue;
        known.set(to, d);
        next.push(to);
      }
    }
    edge = next;
  }
  nearSolved = known;
  return known;
}

/**
 * The next turn to make: the first of the shortest way to solved when one is in
 * reach, else taking back what was done, latest first.
 */
export function nextTurn(seed: number, b: Board): Turn {
  const known = layoutsNearSolved();
  const start = b.cells;
  let best = known.get(start);
  let answer: Turn | null = null;
  if (best !== undefined) {
    const goal = best - 1;
    return TURNS.find((t) => known.get(turn(start, t.ring, t.quarters)) === goal) as Turn;
  }
  const seen = new Set([start]);
  let edge: { cells: Cells; first: Turn | null }[] = [{ cells: start, first: null }];
  for (let d = 1; d <= FROM_HERE && answer === null; d++) {
    const next: typeof edge = [];
    for (const { cells, first } of edge) {
      for (const t of TURNS) {
        const to = turn(cells, t.ring, t.quarters);
        if (seen.has(to)) continue;
        seen.add(to);
        const left = known.get(to);
        if (left !== undefined && (best === undefined || left < best)) {
          best = left;
          answer = first ?? t;
        }
        next.push({ cells: to, first: first ?? t });
      }
    }
    edge = next;
  }
  if (answer) return answer;
  const done = turnsOf(b.made).reduce(withTurn, mixOf(seed, b.solved) as Turn[]);
  const last = done[done.length - 1] as Turn;
  return { ring: last.ring, quarters: 4 - last.quarters };
}

/** `coop`: may this player turn this family? Theirs, or one with nobody present to turn it. */
export function mayTurn(seats: readonly string[], present: readonly string[], id: string, family: number): boolean {
  const seat = seats.indexOf(id);
  if (seat < 0) return false;
  return seat % FAMILIES === family || !seats.some((s, i) => i % FAMILIES === family && present.includes(s));
}
