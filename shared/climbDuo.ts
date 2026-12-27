/**
 * Climb Duo's rules: pieces, the board, the climber on it, and what happens when
 * one meets the other. Run alike by the referee and by both phones of a duo.
 * Spec: docs/specs/games/climb-duo.md §2
 *
 * Row 0 is the lowest, and y goes up. Blocks are digits, 0 for none.
 */

export const COLS = 8;
/** The flag: standing on this row wins. No block settles here or above. */
export const FLAG = 16;
export const HALF = 8;
/** Rows a piece can be in, those above the flag included. */
export const ROWS = 20;
export const DOWN_MS = 1000;
export const SWAP_MS = 2500;
export const WARN_MS = 1000;
/** Lines at once from which the other duos lose as many. */
export const ATTACK_FROM = 2;
export const FALL_MS = 700;
/** How long a piece rests before it settles by itself. */
export const REST_MS = 450;

export type Board = string[];
/** Its lower left corner, and quarter turns. `n` is its place in the order. */
export type Piece = { n: number; x: number; y: number; r: number };
export type Climber = { x: number; y: number };
export type Cell = readonly [x: number, y: number];

const EMPTY = '0'.repeat(COLS);
export const emptyBoard = (): Board => Array.from({ length: FLAG }, () => EMPTY);

/** Each piece in its square box, from the bottom, in its first position. */
const SHAPES: readonly { size: number; cells: readonly Cell[] }[] = [
  { size: 4, cells: [[0, 2], [1, 2], [2, 2], [3, 2]] },
  { size: 2, cells: [[0, 0], [1, 0], [0, 1], [1, 1]] },
  { size: 3, cells: [[0, 1], [1, 1], [2, 1], [1, 2]] },
  { size: 3, cells: [[0, 1], [1, 1], [1, 2], [2, 2]] },
  { size: 3, cells: [[1, 1], [2, 1], [0, 2], [1, 2]] },
  { size: 3, cells: [[0, 1], [1, 1], [2, 1], [0, 2]] },
  { size: 3, cells: [[0, 1], [1, 1], [2, 1], [2, 2]] },
];
export const KINDS = SHAPES.length;

/** The piece `n` of the order: every seven, each kind comes once. */
export function kindAt(seed: number, n: number): number {
  let a = (seed ^ Math.imul(Math.floor(n / KINDS) + 1, 0x9e3779b1)) >>> 0;
  const bag = Array.from({ length: KINDS }, (_, i) => i);
  for (let i = KINDS - 1; i > 0; i--) {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    const j = ((t ^ (t >>> 14)) >>> 0) % (i + 1);
    [bag[i], bag[j]] = [bag[j]!, bag[i]!];
  }
  return bag[n % KINDS]!;
}

export function cellsOf(kind: number, p: { x: number; y: number; r: number }): Cell[] {
  const { size, cells } = SHAPES[kind]!;
  return cells.map(([x, y]) => {
    let c: Cell = [x, y];
    for (let k = 0; k < (p.r & 3); k++) c = [c[1], size - 1 - c[0]];
    return [p.x + c[0], p.y + c[1]];
  });
}

export function spawn(seed: number, n: number): Piece {
  const { size, cells } = SHAPES[kindAt(seed, n)]!;
  const top = Math.max(...cells.map(([, y]) => y));
  return { n, x: Math.floor((COLS - size) / 2), y: ROWS - 1 - top, r: 0 };
}

export const blockAt = (b: Board, x: number, y: number): boolean => x < 0 || x >= COLS || y < 0 || (y < b.length && b[y]![x] !== '0');
export const fits = (b: Board, cells: readonly Cell[]): boolean => cells.every(([x, y]) => y < ROWS && !blockAt(b, x, y));

/** A quarter turn, nudged aside or up when there is no room; null when there is none at all. */
export function turned(b: Board, kind: number, p: Piece): Piece | null {
  for (const [dx, dy] of [[0, 0], [-1, 0], [1, 0], [0, 1], [-2, 0], [2, 0]] as const) {
    const q = { ...p, x: p.x + dx, y: p.y + dy, r: (p.r + 1) & 3 };
    if (fits(b, cellsOf(kind, q))) return q;
  }
  return null;
}
export function landing(b: Board, kind: number, p: Piece): Piece {
  const q = { ...p };
  while (fits(b, cellsOf(kind, { ...q, y: q.y - 1 }))) q.y--;
  return q;
}

/* ── The climber ─────────────────────────────────────────────────────────── */

const solid = (b: Board, piece: readonly Cell[], x: number, y: number): boolean => blockAt(b, x, y) || piece.some(([px, py]) => px === x && py === y);

/** Down to whatever is underneath. */
export function settle(b: Board, piece: readonly Cell[], c: Climber): Climber {
  let { y } = c;
  while (y > 0 && !solid(b, piece, c.x, y - 1)) y--;
  return { x: c.x, y };
}

/** One step to a side, up one block at most; the same place when there is no way. */
export function walk(b: Board, piece: readonly Cell[], c: Climber, dir: -1 | 1): Climber {
  const x = c.x + dir;
  if (x < 0 || x >= COLS) return c;
  if (!solid(b, piece, x, c.y)) return settle(b, piece, { x, y: c.y });
  if (!solid(b, piece, x, c.y + 1) && !solid(b, piece, c.x, c.y + 1)) return { x, y: c.y + 1 };
  return c;
}

/** The piece where the climber is: up onto its one block, or squashed (null). */
function meet(b: Board, piece: readonly Cell[], c: Climber): Climber | null {
  if (!piece.some(([x, y]) => x === c.x && y === c.y)) return c;
  const column = piece.filter(([x]) => x === c.x);
  return column.length > 1 || solid(b, piece, c.x, c.y + 1) ? null : { x: c.x, y: c.y + 1 };
}

/** The piece from one place to the next, by way of every row between: where that leaves the climber, or null if squashed. */
export function sweep(b: Board, kind: number, from: Piece, to: Piece, c: Climber): Climber | null {
  let at: Climber = c;
  for (let y = Math.max(from.y, to.y); y >= to.y; y--) {
    const cells = cellsOf(kind, { ...to, y });
    if (!fits(b, cells)) continue;
    const met = meet(b, cells, at);
    if (!met) return null;
    at = settle(b, cells, met);
  }
  return at;
}

/** Out of any block that has come down on them: up to the first free place, then down to rest. */
export function surface(b: Board, c: Climber): Climber {
  let { y } = c;
  while (blockAt(b, c.x, y)) y++;
  return settle(b, [], { x: c.x, y });
}

/** Whether they can neither reach open sky nor move about. */
export function stuck(b: Board, c: Climber): boolean {
  const seen = new Set([`${c.x},${c.y}`]);
  const open = [c];
  const columns = new Set<number>();
  let sky = false;
  for (let at = open.pop(); at; at = open.pop()) {
    const here = at;
    columns.add(here.x);
    sky ||= !b.some((_, y) => y > here.y && blockAt(b, here.x, y));
    for (const dir of [-1, 1] as const) {
      const next = walk(b, [], here, dir);
      const key = `${next.x},${next.y}`;
      if (!seen.has(key)) {
        seen.add(key);
        open.push(next);
      }
    }
  }
  return !sky || columns.size === 1;
}

/* ── Rows ────────────────────────────────────────────────────────────────── */

export const heightOf = (b: Board): number => b.reduce((top, row, y) => (row === EMPTY ? top : y + 1), 0);

/** Without these rows, what was above come down; and the climber with it. */
export function without(b: Board, rows: readonly number[], c: Climber): { board: Board; climber: Climber } {
  const board = b.filter((_, y) => !rows.includes(y));
  while (board.length < FLAG) board.push(EMPTY);
  return { board, climber: { x: c.x, y: c.y - rows.filter((y) => y < c.y).length } };
}

/** The piece made part of the board, cut at the flag; and the rows that fills. */
export function merged(b: Board, kind: number, p: Piece): { board: Board; full: number[] } {
  const board = [...b];
  for (const [x, y] of cellsOf(kind, p)) if (y < FLAG) board[y] = board[y]!.slice(0, x) + String(kind + 1) + board[y]!.slice(x + 1);
  return { board, full: board.flatMap((row, y) => (row.includes('0') ? [] : [y])) };
}

/* ── Duos ────────────────────────────────────────────────────────────────── */

/** Everybody in twos: `turn` goes through every pairing there is. One left over plays alone. */
export function duosOf<T>(ids: readonly T[], turn: number): T[][] {
  if (ids.length < 3) return [[...ids]];
  if (ids.length % 2 === 1) {
    const last = ids.at(-1)!;
    return [...duosOf(ids.slice(0, -1), turn), [last]];
  }
  // The first stays put and the others go round a table.
  const others = ids.slice(1);
  const k = ((Math.floor(turn) % others.length) + others.length) % others.length;
  // From the pairing as they joined: first with second, third with fourth…
  const table = [ids[0]!, ...others.filter((_, i) => i % 2 === 0), ...others.filter((_, i) => i % 2 === 1).reverse()];
  const ring = table.slice(1);
  const round = [table[0]!, ...ring.map((_, i) => ring[(i + k) % ring.length]!)];
  const out: T[][] = [];
  const n = round.length;
  // The seat across: 0 with 1, then the rest from both ends in.
  out.push([round[0]!, round[1]!]);
  for (let i = 2, j = n - 1; i < j; i++, j--) out.push([round[i]!, round[j]!]);
  return out;
}

export function normaliseTurn(raw: unknown): number {
  const turn = (raw as { turn?: unknown } | null)?.turn;
  return typeof turn === 'number' && Number.isInteger(turn) && turn >= 0 && turn < 1000 ? turn : 0;
}
