import { avatarSettled, fillAvatars } from '../../core/avatarArt';
import { art } from '../../core/art/sprites';
import { BODY, HALF, LEDGE_HALF, LEDGE_THICK, TOWER_W, floorOf, footOf, type Floor, type Pose, type Stone } from '../../../../shared/fossils';
import stepUrl from './art/step.svg?url&no-inline';
import springUrl from './art/spring.svg?url&no-inline';
import trapUrl from './art/trap.svg?url&no-inline';
import coilUrl from './art/coil.png?url&no-inline';
import { COIL_FOOT, COIL_FRAMES, COIL_MIN, COIL_W, coilFrame, coilTall } from './coil';

/** Jump on Me on canvas: the tower seen from the side. Spec: docs/specs/games/jump-on-me.md §4 */

const POSE_ART: Record<Pose, ReturnType<typeof art>> = { step: art(stepUrl), spring: art(springUrl), trap: art(trapUrl) };
const coil = new Image();
coil.src = coilUrl;
export const POSE_URL: Record<Pose, string> = { step: stepUrl, spring: springUrl, trap: trapUrl };

export type Head = { x: number; y: number; avatar: string; name: string; /** When they last landed, on the clock of `t`. */ hit: number };
export type Scene = {
  floors: readonly Floor[];
  /** The height at the bottom of the screen. */
  cam: number;
  /** `set` goes from 0, alive, to 1, all stone. */
  me: (Head & { vy: number; set: number }) | null;
  others: Head[];
  best: number;
  t: number;
  floorWord: string;
};

const TAU = Math.PI * 2;
/** The bricks' hue, floor after floor. */
const WALLS = [['#8A6238', '#6B4925'], ['#6F7A4A', '#535C35'], ['#4E7377', '#385558'], ['#5D5A85', '#444166'], ['#7C4F70', '#5D3953'], ['#8C4B41', '#69362E']] as const;

/** Avatars as pictures, drawn once: as text they shake when they grow or move by less than a pixel, and stone ones are slow to grey. */
const PIC = 192;
const PIC_FONT = 148;
const PIC_MIDDLE = 104;
const pictures = new Map<string, HTMLCanvasElement>();
function picture(avatar: string, stone: boolean): HTMLCanvasElement {
  const key = `${stone ? 'stone' : 'live'} ${avatar}`;
  const had = pictures.get(key);
  if (had) return had;
  const c = document.createElement('canvas');
  c.width = c.height = PIC;
  const g = c.getContext('2d');
  if (g) {
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `${PIC_FONT}px system-ui, sans-serif`;
    g.fillStyle = '#000';
    fillAvatars(g, avatar, PIC / 2, PIC_MIDDLE);
    if (stone) {
      g.globalCompositeOperation = 'source-atop';
      g.fillStyle = 'rgb(172 160 142 / 62%)';
      g.fillRect(0, 0, PIC, PIC);
    }
  }
  if (avatarSettled(avatar)) pictures.set(key, c);
  return c;
}

function disc(g: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string): void {
  g.fillStyle = fill;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
}

function label(g: CanvasRenderingContext2D, words: string, x: number, y: number, size: number): void {
  g.font = `700 ${size}px system-ui, sans-serif`;
  g.lineWidth = size * 0.28;
  g.lineJoin = 'round';
  g.strokeStyle = '#2A1E12';
  g.strokeText(words, x, y);
  g.fillStyle = '#fff';
  g.fillText(words, x, y);
}

export function draw(g: CanvasRenderingContext2D, w: number, h: number, s: Scene): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const u = w / TOWER_W;
  const sx = (x: number): number => x * u;
  const sy = (y: number): number => h - (y - s.cam) * u;
  const high = h / u;
  const shown = (y: number): boolean => y > s.cam - 2 && y < s.cam + high + 2;
  g.textAlign = 'center';
  g.textBaseline = 'middle';

  // The wall, one colour a floor, in bricks that do not move with the climber.
  for (let n = floorOf(s.cam); n <= floorOf(s.cam + high); n++) {
    const [face, joint] = WALLS[n % WALLS.length]!;
    const [top, foot] = [Math.max(0, sy(footOf(n + 1))), Math.min(h, sy(footOf(n)))];
    g.fillStyle = face;
    g.fillRect(0, top, w, foot - top);
    g.strokeStyle = joint;
    g.lineWidth = u * 0.07;
    g.beginPath();
    for (let row = Math.floor(Math.max(footOf(n), s.cam) / 1.5); row * 1.5 < Math.min(footOf(n + 1), s.cam + high); row++) {
      const y = sy(row * 1.5);
      g.moveTo(0, y);
      g.lineTo(w, y);
      for (let x = row % 2 === 0 ? 1.25 : 2.5; x < TOWER_W; x += 2.5) {
        g.moveTo(sx(x), y);
        g.lineTo(sx(x), y - 1.5 * u);
      }
    }
    g.stroke();
  }
  if (s.cam < 0) {
    g.fillStyle = '#3F6B3A';
    g.fillRect(0, sy(0), w, h);
  }
  for (let n = floorOf(s.cam); n <= floorOf(s.cam + high + 1); n++) {
    const y = sy(footOf(n));
    g.fillStyle = '#F0D9A8';
    g.fillRect(0, y, w, u * 0.4);
    g.fillStyle = '#A97B3E';
    g.fillRect(0, y + u * 0.3, w, u * 0.12);
    label(g, `${s.floorWord} ${n}`, w / 2, y + u * 0.95, u * 0.6);
  }
  if (s.best > s.cam + 1 && shown(s.best)) {
    g.strokeStyle = '#FFE27A';
    g.lineWidth = 2;
    g.setLineDash([6, 8]);
    g.beginPath();
    g.moveTo(0, sy(s.best));
    g.lineTo(w, sy(s.best));
    g.stroke();
    g.setLineDash([]);
  }

  for (const f of s.floors) {
    for (const [x, y] of f.ledges) if (shown(y)) {
      // Outlined all round, unlike a floor's foot: one cannot come up through it.
      g.fillStyle = '#F0D9A8';
      g.fillRect(sx(x - LEDGE_HALF), sy(y), LEDGE_HALF * 2 * u, u * LEDGE_THICK);
      g.fillStyle = '#A97B3E';
      g.fillRect(sx(x - LEDGE_HALF), sy(y) + u * 0.32, LEDGE_HALF * 2 * u, u * (LEDGE_THICK - 0.32));
      g.strokeStyle = '#2A1E12';
      g.lineWidth = u * 0.09;
      g.strokeRect(sx(x - LEDGE_HALF), sy(y), LEDGE_HALF * 2 * u, u * LEDGE_THICK);
    }
    for (const q of f.stones) if (shown(q.y)) fossil(g, q, sx(q.x), sy(q.y), u, dpr);
  }

  for (const o of s.others) if (shown(o.y)) {
    g.globalAlpha = 0.6;
    const top = head(g, o, sx(o.x), sy(o.y), u, s.t, roomOver(s.floors, o));
    g.globalAlpha = 1;
    label(g, o.name, sx(o.x), top - u * 0.3, Math.max(9, u * 0.36));
  }
  if (s.me) {
    const { me } = s;
    // Stretched going up, squashed coming down: the head alone, and about its middle, or a landing would throw it up.
    const k = Math.max(-0.12, Math.min(0.16, me.vy * 0.008)) * (1 - me.set);
    g.globalAlpha = 1 - me.set;
    head(g, me, sx(me.x), sy(me.y), u, s.t, roomOver(s.floors, me), k);
    g.globalAlpha = 1;
  }
}

/** How far up the nearest ledge over a climber is. */
function roomOver(floors: readonly Floor[], p: { x: number; y: number }): number {
  let room = Infinity;
  for (const f of floors) for (const [x, y] of f.ledges) {
    const up = y - LEDGE_THICK - p.y;
    if (up > 0 && Math.abs(x - p.x) < LEDGE_HALF + BODY * 0.7) room = Math.min(room, up);
  }
  return room;
}

function fossil(g: CanvasRenderingContext2D, q: Stone, x: number, y: number, u: number, dpr: number): void {
  const w = HALF[q.pose] * 2 * u;
  const s = POSE_ART[q.pose].at(w, dpr);
  const tall = s ? (w * s.h) / s.w : u;
  if (s) g.drawImage(s.source, x - w / 2, y - u * 0.05, w, tall);
  if (q.avatar) {
    const size = u * 1.05;
    g.drawImage(picture(q.avatar, true), x - size / 2, y + u * 0.35, size, size);
  } else disc(g, x, y + u * 0.85, u * 0.36, '#9C917F');
  if (q.name) label(g, q.name, x, y + tall + u * 0.25, Math.max(8, u * 0.32));
}

/** A climber on their spring, its foot at (x, y), with `room` units above it. Returns the height their head tops out at. */
function head(g: CanvasRenderingContext2D, p: Head, x: number, y: number, u: number, t: number, room: number, stretch = 0): number {
  const k = (u * 0.6) / COIL_W;
  const size = BODY * 2.8 * u;
  // Under a ledge the spring gives, rather than the head going through.
  const tall = Math.max(COIL_MIN * k, Math.min(coilTall(t - p.hit) * k, room * u - size * (1 + stretch / 2)));
  const f = COIL_FRAMES[coilFrame(tall / k)]!;
  if (coil.naturalWidth > 0) g.drawImage(coil, f[0] - COIL_W / 2, f[1], COIL_W, COIL_FOOT - f[1], x - (COIL_W * k) / 2, y - tall, COIL_W * k, tall);
  const w = (size * PIC) / PIC_FONT;
  const [across, up] = [w * (1 - stretch), w * (1 + stretch)];
  g.drawImage(picture(p.avatar, false), x - across / 2, y - tall - size * 0.42 - (up * PIC_MIDDLE) / PIC, across, up);
  return y - tall - size;
}
