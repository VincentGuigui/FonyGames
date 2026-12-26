import { art } from '../../core/art/sprites';
import { BODY, HALF, LEDGE_HALF, TOWER_W, floorOf, footOf, type Floor, type Pose, type Stone } from '../../../../shared/fossils';
import stepUrl from './art/step.svg?url&no-inline';
import springUrl from './art/spring.svg?url&no-inline';
import trapUrl from './art/trap.svg?url&no-inline';
import coilUrl from './art/coil.svg?url&no-inline';

/** Jump on Me on canvas: the tower seen from the side. Spec: docs/specs/games/jump-on-me.md §4 */

const POSE_ART: Record<Pose, ReturnType<typeof art>> = { step: art(stepUrl), spring: art(springUrl), trap: art(trapUrl) };
const coilArt = art(coilUrl);
export const POSE_URL: Record<Pose, string> = { step: stepUrl, spring: springUrl, trap: trapUrl };

export type Head = { x: number; y: number; avatar: string; name: string; /** When they last landed, on the clock of `t`. */ hit: number };
export type Scene = {
  floors: Iterable<Floor>;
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

/** An avatar turned to stone, drawn once: greyed emoji are slow to filter each frame. */
const statues = new Map<string, HTMLCanvasElement>();
function statue(avatar: string): HTMLCanvasElement {
  const had = statues.get(avatar);
  if (had) return had;
  const c = document.createElement('canvas');
  c.width = c.height = 96;
  const g = c.getContext('2d');
  if (g) {
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '74px system-ui, sans-serif';
    g.fillStyle = '#000';
    g.fillText(avatar, 48, 52);
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = 'rgb(172 160 142 / 62%)';
    g.fillRect(0, 0, 96, 96);
  }
  statues.set(avatar, c);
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
      g.fillStyle = '#4A3218';
      g.fillRect(sx(x - LEDGE_HALF), sy(y), LEDGE_HALF * 2 * u, u * 0.55);
      g.fillStyle = '#F0D9A8';
      g.fillRect(sx(x - LEDGE_HALF), sy(y), LEDGE_HALF * 2 * u, u * 0.3);
    }
    for (const q of f.stones) if (shown(q.y)) fossil(g, q, sx(q.x), sy(q.y), u, dpr);
  }

  for (const o of s.others) if (shown(o.y)) {
    g.globalAlpha = 0.6;
    head(g, o, sx(o.x), sy(o.y), u, s.t, dpr);
    g.globalAlpha = 1;
    label(g, o.name, sx(o.x), sy(o.y) - u * 2.5, Math.max(9, u * 0.36));
  }
  if (s.me) {
    const { me } = s;
    // Stretched going up, squashed coming down.
    const k = Math.max(-0.12, Math.min(0.16, me.vy * 0.008)) * (1 - me.set);
    g.save();
    g.translate(sx(me.x), sy(me.y));
    g.scale(1 - k, 1 + k);
    g.globalAlpha = 1 - me.set;
    head(g, me, 0, 0, u, s.t, dpr);
    g.restore();
  }
}

function fossil(g: CanvasRenderingContext2D, q: Stone, x: number, y: number, u: number, dpr: number): void {
  const w = HALF[q.pose] * 2 * u;
  const s = POSE_ART[q.pose].at(w, dpr);
  const tall = s ? (w * s.h) / s.w : u;
  if (s) g.drawImage(s.source, x - w / 2, y - u * 0.05, w, tall);
  if (q.avatar) {
    const size = u * 1.05;
    g.drawImage(statue(q.avatar), x - size / 2, y + u * 0.35, size, size);
  } else disc(g, x, y + u * 0.85, u * 0.36, '#9C917F');
  if (q.name) label(g, q.name, x, y + tall + u * 0.25, Math.max(8, u * 0.32));
}

/** How long a climber's spring takes to open again, in ms. */
const REBOUND_MS = 220;

/** A climber on their spring, its foot at (x, y): flattened by the landing, then thrown open. */
function head(g: CanvasRenderingContext2D, p: Head, x: number, y: number, u: number, t: number, dpr: number): void {
  const since = Math.min(1, Math.max(0, (t - p.hit) / REBOUND_MS));
  const open = 0.25 + 0.75 * Math.sin((since * Math.PI) / 2) + 0.35 * Math.sin(since * Math.PI) * since;
  const w = u * 0.95;
  const s = coilArt.at(w, dpr);
  const tall = (s ? (w * s.h) / s.w : u * 0.8) * open;
  if (s) g.drawImage(s.source, x - w / 2, y - tall, w, tall);
  const size = BODY * 2.8 * u;
  g.font = `${size}px system-ui, sans-serif`;
  g.fillStyle = '#000';
  g.fillText(p.avatar, x, y - tall - size * 0.42);
}
