import { fillAvatars } from '../../core/avatarArt';
import { COLS, FLAG, HALF, ROWS, blockAt, cellsOf, type Board, type Cell, type Climber, type Piece } from '../../../../shared/climbDuo';
import flagUrl from './art/flag.svg?url&no-inline';

/** Climb Duo's boards, on a canvas. Spec: docs/specs/games/climb-duo.md §4, §11 */

export const COLOURS = ['#35C4DC', '#F4D24A', '#B27BE8', '#5BC27A', '#F0637A', '#5B8DEF', '#F2A33A'] as const;

const flag = new Image();
flag.src = flagUrl;

/** A block, with a mark of its own per kind: colour is never alone in telling them apart. */
export function block(g: CanvasRenderingContext2D, x: number, y: number, c: number, kind: number): void {
  const e = Math.max(0.5, c * 0.04);
  g.fillStyle = COLOURS[kind] ?? '#888';
  g.beginPath();
  g.roundRect(x + e, y + e, c - 2 * e, c - 2 * e, c * 0.15);
  g.fill();
  g.fillStyle = 'rgb(255 255 255 / 40%)';
  g.fillRect(x + c * 0.16, y + c * 0.1, c * 0.68, c * 0.08);
  if (c < 12) return;
  g.fillStyle = 'rgb(0 0 0 / 24%)';
  const dot = (dx: number, dy: number): void => g.fillRect(x + c * (0.5 + dx) - c * 0.07, y + c * (0.54 + dy) - c * 0.07, c * 0.14, c * 0.14);
  const marks: readonly (readonly [number, number])[][] = [
    [[-0.2, 0], [0, 0], [0.2, 0]],
    [[-0.13, -0.13], [0.13, -0.13], [-0.13, 0.13], [0.13, 0.13]],
    [[0, 0]],
    [[-0.13, 0.13], [0.13, -0.13]],
    [[-0.13, -0.13], [0.13, 0.13]],
    [[0, -0.18], [0, 0], [0, 0.18]],
    [[-0.17, 0.12], [0.17, 0.12], [0, -0.14]],
  ];
  for (const [dx, dy] of marks[kind] ?? []) dot(dx, dy);
}

export type Pop = { rows: number[]; at: number; colour: string };
export type Scene = {
  board: Board;
  kind: number;
  piece: Piece | null;
  /** Where the piece would land; `bad` when it would squash. */
  shadow: { cells: Cell[]; bad: boolean } | null;
  climber: Climber;
  /** Where the climber is drawn, on the way to where they are. */
  seen: Climber;
  avatar: string;
  down: boolean;
  /** Rows about to go. */
  hits: number[];
  pops: Pop[];
  t: number;
  reduced: boolean;
};

export function drawBoard(g: CanvasRenderingContext2D, w: number, h: number, s: Scene): void {
  const c = w / COLS;
  const top = (y: number): number => h - (y + 1) * c;
  g.clearRect(0, 0, w, h);
  g.fillStyle = '#1E2440';
  g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgb(255 255 255 / 6%)';
  g.lineWidth = 1;
  g.beginPath();
  for (let x = 1; x < COLS; x++) {
    g.moveTo(x * c, 0);
    g.lineTo(x * c, h);
  }
  for (let y = 0; y < ROWS; y++) {
    g.moveTo(0, top(y));
    g.lineTo(w, top(y));
  }
  g.stroke();

  s.board.forEach((row, y) => {
    for (let x = 0; x < COLS; x++) if (row[x] !== '0') block(g, x * c, top(y), c, Number(row[x]) - 1);
  });

  // Where the swap is, then where the flag is.
  const dash = (y: number, colour: string): void => {
    g.setLineDash([c * 0.3, c * 0.22]);
    g.strokeStyle = colour;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(0, h - y * c);
    g.lineTo(w, h - y * c);
    g.stroke();
    g.setLineDash([]);
  };
  dash(FLAG, '#fff');
  dash(HALF, 'rgb(255 255 255 / 35%)');
  if (flag.complete && flag.naturalWidth > 0) g.drawImage(flag, w - c * 1.35, h - FLAG * c - c * 1.4, c * 1.2, c * 1.4);

  const pulse = s.reduced ? 0.45 : 0.3 + 0.3 * Math.abs(Math.sin(s.t / 110));
  for (const y of s.hits) {
    g.fillStyle = `rgb(255 60 70 / ${pulse})`;
    g.fillRect(0, top(y), w, c);
  }

  if (s.shadow) {
    g.lineWidth = Math.max(1.5, c * 0.08);
    g.strokeStyle = s.shadow.bad ? '#FF4654' : 'rgb(255 255 255 / 55%)';
    g.fillStyle = s.shadow.bad ? 'rgb(255 70 84 / 28%)' : 'rgb(255 255 255 / 10%)';
    for (const [x, y] of s.shadow.cells) {
      g.fillRect(x * c + 2, top(y) + 2, c - 4, c - 4);
      g.strokeRect(x * c + 2, top(y) + 2, c - 4, c - 4);
      if (!s.shadow.bad) continue;
      g.beginPath();
      g.moveTo(x * c + c * 0.28, top(y) + c * 0.28);
      g.lineTo(x * c + c * 0.72, top(y) + c * 0.72);
      g.moveTo(x * c + c * 0.72, top(y) + c * 0.28);
      g.lineTo(x * c + c * 0.28, top(y) + c * 0.72);
      g.stroke();
    }
  }
  if (s.piece) for (const [x, y] of cellsOf(s.kind, s.piece)) block(g, x * c, top(y), c, s.kind);

  g.save();
  g.translate((s.seen.x + 0.5) * c, h - s.seen.y * c);
  if (s.down) {
    g.globalAlpha = s.reduced ? 0.6 : 0.45 + 0.35 * Math.abs(Math.sin(s.t / 90));
    g.scale(1.25, 0.35);
  }
  g.font = `${c * 0.86}px system-ui, "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.fillStyle = '#fff';
  g.shadowColor = '#fff';
  g.shadowBlur = c * 0.35;
  fillAvatars(g, s.avatar, 0, -c * 0.13);
  g.restore();

  for (const p of s.pops) {
    const k = (s.t - p.at) / 380;
    g.globalAlpha = Math.max(0, 1 - k);
    g.fillStyle = p.colour;
    for (const y of p.rows) {
      const in2 = s.reduced ? 0 : (w / 2) * k;
      g.fillRect(in2, top(y) + (c * k) / 2, w - 2 * in2, c * (1 - k));
    }
    g.globalAlpha = 1;
  }
}

/** The next piece, alone in its box. */
export function drawNext(g: CanvasRenderingContext2D, w: number, h: number, kind: number): void {
  g.clearRect(0, 0, w, h);
  const cells = cellsOf(kind, { x: 0, y: 0, r: 0 });
  const xs = cells.map(([x]) => x);
  const ys = cells.map(([, y]) => y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const c = Math.min(w / 4.4, h / 2.6);
  for (const [x, y] of cells) block(g, w / 2 + (x - (x0 + x1 + 1) / 2) * c, h / 2 - (y + 1 - (y0 + y1 + 1) / 2) * c, c, kind);
}

/** Another duo's board, small. */
export function drawRival(g: CanvasRenderingContext2D, w: number, h: number, board: Board, climber: Climber, avatar: string, hits: readonly number[]): void {
  const c = w / COLS;
  g.clearRect(0, 0, w, h);
  for (let y = 0; y < FLAG; y++) for (let x = 0; x < COLS; x++) {
    if (!blockAt(board, x, y)) continue;
    g.fillStyle = hits.includes(y) ? '#FF4654' : COLOURS[Number(board[y]![x]) - 1]!;
    g.fillRect(x * c, h - (y + 1) * c, c - 0.5, c - 0.5);
  }
  g.font = `${c * 2.4}px system-ui, "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.fillStyle = '#fff';
  fillAvatars(g, avatar, Math.max(c * 1.3, Math.min(w - c * 1.3, (climber.x + 0.5) * c)), h - climber.y * c - c * 0.2);
}
