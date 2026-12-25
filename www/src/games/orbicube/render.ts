import { FIGURE, HALF, SPOTS, groupsDone, type Cells, type Ring, type Turn } from '../../../../shared/orbicube';

/**
 * Orbicube's figure on its canvas, and which ring a finger means.
 * Spec: docs/specs/games/orbicube.md §4–§5
 */

/** Beads by colour, the cube's six; each has its own mark, drawn by `mark`. */
const BEADS = ['#DC2F22', '#FFD92E', '#1D4ED8', '#17803D', '#FFFFFF', '#F57C1F'];
const PAPER = '#FBF7EF';
const INK = '#26221c';
const HINT = '#F59E0B';
const BEAD_R = 11;
/** The figure's middle: its top ring rises further than the lower two fall. */
const LIFT = 15;
/** How far from a ring, in screen pixels, a finger may land and still mean it. */
const REACH_PX = 30;
/** A ring this much further than the nearest may still be the one meant. */
const DOUBT_PX = 12;

export type View = { scale: number; cx: number; cy: number };
export const viewOf = (w: number, h: number): View => {
  const scale = Math.min(w / (2 * (HALF + BEAD_R + 3)), h / (2 * (HALF + BEAD_R)));
  return { scale, cx: w / 2, cy: h / 2 + LIFT * scale };
};

/** A ring's place, 0–12, at an angle round it; whole numbers are beads at rest. */
export function placeAt(ring: Ring, angle: number): number {
  const a = ring.angles;
  for (let i = 0; i < 12; i++) {
    const from = a[i] as number;
    const span = i < 11 ? (a[i + 1] as number) - from : (a[0] as number) + 2 * Math.PI - from;
    const into = (((angle - from) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    if (into < span) return i + into / span;
  }
  return 0;
}

function angleAt(ring: Ring, place: number): number {
  const p = ((place % 12) + 12) % 12;
  const i = Math.floor(p);
  const from = ring.angles[i] as number;
  const to = i < 11 ? (ring.angles[i + 1] as number) : (ring.angles[0] as number) + 2 * Math.PI;
  return from + (to - from) * (p - i);
}

export type Finger = { x: number; y: number };
const inFigure = (v: View, p: Finger): Finger => ({ x: (p.x - v.cx) / v.scale, y: (p.y - v.cy) / v.scale });

/** A quarter, for a finger on the bare part of a ring: about what it takes among the beads. */
const QUARTER_SWEEP = Math.PI / 3;

/**
 * How far a finger going `from` one point `to` another turns a ring, in quarters.
 * Among the beads they stay under the finger; on the bare arc, where two beads
 * are far apart, that would take half the circle, so the angle swept counts.
 */
export function quartersSwept(v: View, ring: Ring, from: Finger, to: Finger): number {
  const [a, b] = [inFigure(v, from), inFigure(v, to)].map((q) => Math.atan2(q.y - ring.y, q.x - ring.x)) as [number, number];
  const short = (d: number, round: number): number => d - round * Math.round(d / round);
  const swept = short(b - a, 2 * Math.PI) / QUARTER_SWEEP;
  const carried = short(placeAt(ring, b) - placeAt(ring, a), 12) / 3;
  return Math.abs(carried) > Math.abs(swept) ? carried : swept;
}

/** The rings a finger may mean, nearest first, one per family. */
export function ringsNear(v: View, p: Finger, mine: (family: number) => boolean): number[] {
  const q = inFigure(v, p);
  const near = FIGURE.map((r, i) => ({ i, family: r.family, off: Math.abs(Math.hypot(q.x - r.x, q.y - r.y) - r.r) * v.scale }))
    .filter((r) => mine(r.family) && r.off <= REACH_PX)
    .sort((a, b) => a.off - b.off);
  const first = near[0];
  if (!first) return [];
  const families = new Set<number>();
  return near.filter((r) => r.off <= first.off + DOUBT_PX && !families.has(r.family) && families.add(r.family)).map((r) => r.i);
}

/** Of those, the one the drag runs along. */
export function ringMeant(v: View, rings: readonly number[], from: Finger, to: Finger): number {
  const q = inFigure(v, from);
  const len = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  const along = (i: number): number => {
    const r = FIGURE[i] as Ring;
    const d = Math.hypot(q.x - r.x, q.y - r.y) || 1;
    const off = (Math.abs(d - r.r) * v.scale) / 80;
    return Math.abs((-(q.y - r.y) / d) * ((to.x - from.x) / len) + ((q.x - r.x) / d) * ((to.y - from.y) / len)) - off;
  };
  return [...rings].sort((a, b) => along(b) - along(a))[0] as number;
}

/** A ring away from rest by `off` quarters. */
export type Shift = { ring: number; off: number };
export type Scene = {
  cells: Cells;
  /** Later ones win over a bead two of them carry. */
  shifts: Shift[];
  /** The ring held, or those a finger may still mean. */
  lit: readonly number[];
  held: boolean;
  mine: (family: number) => boolean;
  /** The turn a hint shows. */
  hint: Turn | null;
  /** Seconds, for what pulses and runs along. */
  time: number;
  /** 0 to 1 through the solved figure's spin, or null. */
  spin: number | null;
  glow: number;
};

/** How much thicker a ring one may turn gets, far from the figure's middle: a grip. */
const GRIP = 5;
const GRIP_HALF = 1.15;
const GRIP_STEPS = 24;

/** The way a ring leans out of the figure, where nothing crosses it. */
const outward = (r: Ring): number => Math.atan2(r.y, r.x);

function grip(g: CanvasRenderingContext2D, r: Ring, width: number): void {
  const out = outward(r);
  const step = (2 * GRIP_HALF) / GRIP_STEPS;
  for (let i = 0; i < GRIP_STEPS; i++) {
    const a = -GRIP_HALF + i * step;
    const near = 1 - Math.abs(a + step / 2) / GRIP_HALF;
    g.beginPath();
    g.arc(r.x, r.y, r.r, out + a - 0.01, out + a + step + 0.01);
    g.lineWidth = width + GRIP * near * near * (3 - 2 * near);
    g.stroke();
  }
}

/** Arrowheads running along the grip, the way the hint turns it. */
function arrows(g: CanvasRenderingContext2D, r: Ring, clockwise: boolean, time: number): void {
  const way = clockwise ? 1 : -1;
  const gap = 0.36;
  g.fillStyle = INK;
  for (let i = -2; i <= 2; i++) {
    const a = outward(r) + way * (i + (time % 1)) * gap - (way * gap) / 2;
    g.save();
    g.translate(r.x + r.r * Math.cos(a), r.y + r.r * Math.sin(a));
    g.rotate(a + (way * Math.PI) / 2);
    g.globalAlpha = Math.max(0, 1 - Math.abs(i + (time % 1) - 0.5) / 2.6);
    g.beginPath();
    g.moveTo(9, 0);
    g.lineTo(-6, -8);
    g.lineTo(-3, 0);
    g.lineTo(-6, 8);
    g.closePath();
    g.fill();
    g.restore();
  }
}

function mark(g: CanvasRenderingContext2D, colour: number, s: number): void {
  g.beginPath();
  if (colour === 0) g.arc(0, 0, s, 0, Math.PI * 2);
  else if (colour === 1) for (let i = 0; i < 10; i++) g.lineTo(Math.sin((i * Math.PI) / 5) * (i % 2 ? s * 0.55 : s * 1.3), -Math.cos((i * Math.PI) / 5) * (i % 2 ? s * 0.55 : s * 1.3));
  else if (colour === 2) g.rect(-s * 0.9, -s * 0.9, s * 1.8, s * 1.8);
  else if (colour === 3) [[0, -1.2], [1.15, 0.85], [-1.15, 0.85]].forEach(([x, y]) => g.lineTo((x as number) * s, (y as number) * s));
  else if (colour === 4) {
    g.rect(-s * 0.35, -s * 1.2, s * 0.7, s * 2.4);
    g.rect(-s * 1.2, -s * 0.35, s * 2.4, s * 0.7);
  } else [[0, -1.3], [1.1, 0], [0, 1.3], [-1.1, 0]].forEach(([x, y]) => g.lineTo((x as number) * s, (y as number) * s));
  g.closePath();
  g.fill();
}

export function draw(g: CanvasRenderingContext2D, w: number, h: number, dpr: number, sc: Scene): void {
  const v = viewOf(w, h);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = PAPER;
  g.fillRect(0, 0, w, h);
  g.translate(v.cx, v.cy);
  g.scale(v.scale, v.scale);
  if (sc.spin !== null) g.rotate(sc.spin * sc.spin * (3 - 2 * sc.spin) * Math.PI * 2);

  FIGURE.forEach((r, i) => {
    const lit = sc.lit.includes(i);
    const hinted = sc.hint?.ring === i && !lit;
    g.beginPath();
    g.arc(r.x, r.y, r.r, 0, Math.PI * 2);
    g.lineWidth = lit ? (sc.held ? 4.5 : 3.5) : hinted ? 5 : sc.mine(r.family) ? 2 : 1.2;
    g.strokeStyle = lit ? (sc.held ? INK : '#6d6557') : hinted ? HINT : sc.mine(r.family) ? '#a59d8f' : '#ddd6c8';
    g.stroke();
    if (sc.mine(r.family) || hinted) grip(g, r, g.lineWidth);
  });
  if (sc.hint && sc.shifts.length === 0) arrows(g, FIGURE[sc.hint.ring] as Ring, sc.hint.quarters !== 3, sc.time);

  const at = SPOTS.map(({ x, y }) => ({ x, y }));
  for (const { ring, off } of sc.shifts) {
    const r = FIGURE[ring] as Ring;
    r.beads.forEach((spot, i) => {
      const a = angleAt(r, i + 3 * off);
      at[spot] = { x: r.x + r.r * Math.cos(a), y: r.y + r.r * Math.sin(a) };
    });
  }
  const colourOf = (i: number): number => Number(sc.cells[i]);
  const done = groupsDone(sc.cells);
  // The groups brought together glow, once their beads are home.
  if (sc.shifts.length === 0) {
    g.globalAlpha = 0.3 + 0.15 * sc.glow;
    at.forEach((p, i) => {
      if (!done[(SPOTS[i] as { group: number }).group]) return;
      g.fillStyle = colourOf(i) === 4 ? '#cfc6b4' : (BEADS[colourOf(i)] as string);
      g.beginPath();
      g.arc(p.x, p.y, BEAD_R + 7, 0, Math.PI * 2);
      g.fill();
    });
    g.globalAlpha = 1;
  }
  g.lineWidth = 1.8;
  at.forEach((p, i) => {
    const c = colourOf(i);
    g.beginPath();
    g.arc(p.x, p.y, BEAD_R, 0, Math.PI * 2);
    g.fillStyle = BEADS[c] as string;
    g.fill();
    g.strokeStyle = INK;
    g.stroke();
    g.save();
    g.translate(p.x, p.y);
    g.fillStyle = c === 2 || c === 3 || c === 0 ? 'rgba(255,255,255,0.75)' : 'rgba(0,0,0,0.5)';
    mark(g, c, 3.6);
    g.restore();
  });
}
